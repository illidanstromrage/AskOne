const parseJsonValue = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const readPositiveInteger = (value: any, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

const DEFAULT_METADATA_DETAIL_LIMIT = readPositiveInteger(
  process.env.ASKDATA_METADATA_DETAIL_DEFAULT_LIMIT,
  20,
);
const MAX_METADATA_DETAIL_LIMIT = readPositiveInteger(
  process.env.ASKDATA_METADATA_DETAIL_MAX_LIMIT,
  100,
);

const normalizeSearchText = (value: any) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_]+/gu, ' ')
    .trim();

const metadataProperties = (item: any) => parseJsonValue(item?.properties);

const metadataDescription = (...items: any[]) => {
  for (const item of items) {
    const direct = String(item?.description || '').trim();
    if (direct) return direct;
    const properties = metadataProperties(item);
    const fromProperties = String(
      properties.description ||
        properties.comment ||
        properties.tableComment ||
        '',
    ).trim();
    if (fromProperties) return fromProperties;
  }
  return undefined;
};

const metadataDisplayName = (...items: any[]) => {
  for (const item of items) {
    const properties = metadataProperties(item);
    const fromProperties = String(properties.displayName || '').trim();
    if (fromProperties) return fromProperties;
    const direct = String(item?.displayName || '').trim();
    if (direct) return direct;
  }
  return undefined;
};

const expandQuestionForMetadataSearch = (question: string) => {
  const text = normalizeSearchText(question);
  const expansions: string[] = [text];
  const rules: Array<[RegExp, string[]]> = [
    [
      /息差|利差|价差|净息差/,
      ['spread', 'margin', 'spr', 'aggr_fort_spread_incm'],
    ],
    [/收入|收益/, ['income', 'incm', 'revenue', 'intr_incm']],
    [/利息/, ['interest', 'intr']],
    [/客户/, ['customer', 'cust']],
    [/资金账户|账户/, ['account', 'acct', 'cptl_acct']],
    [/银行/, ['bank', 'bnk']],
    [/日期|时间/, ['date', 'biz_date']],
  ];
  rules.forEach(([pattern, words]) => {
    if (pattern.test(question)) expansions.push(...words);
  });
  return Array.from(new Set(expansions.filter(Boolean))).join(' ');
};

const scoreModelForQuestion = (
  model: any,
  manifestModel: any,
  question: string,
  modelColumns: any[] = [],
) => {
  const haystack = normalizeSearchText(
    [
      model.displayName,
      model.referenceName,
      model.sourceTableName,
      JSON.stringify(parseJsonValue(model.properties)),
      manifestModel?.name,
      (manifestModel?.columns || [])
        .map((column: any) =>
          [
            column.name,
            column.displayName,
            column.type,
            column.description,
          ].join(' '),
        )
        .join(' '),
      modelColumns
        .map((column: any) =>
          [
            column.referenceName,
            column.sourceColumnName,
            column.displayName,
            column.type,
            JSON.stringify(parseJsonValue(column.properties)),
          ].join(' '),
        )
        .join(' '),
    ].join(' '),
  );
  const normalizedQuestion = expandQuestionForMetadataSearch(question);
  if (!normalizedQuestion) return 0;
  let score = haystack.includes(normalizedQuestion) ? 10 : 0;
  normalizedQuestion
    .split(/\s+/)
    .filter((token) => token.length >= 2)
    .forEach((token) => {
      if (haystack.includes(token)) score += 1;
    });
  return score;
};

const buildColumnIndex = (columns: any[] = []) => {
  const index = new Map<string, any>();
  columns.forEach((column) => {
    [column.referenceName, column.sourceColumnName, column.name]
      .filter(Boolean)
      .forEach((key) => index.set(String(key), column));
  });
  return index;
};

const compactColumns = (manifestModel: any, modelColumns: any[]) => {
  const repositoryByName = buildColumnIndex(modelColumns);
  const manifestColumns = Array.isArray(manifestModel?.columns)
    ? manifestModel.columns
    : [];
  const sourceColumns = manifestColumns.length ? manifestColumns : modelColumns;

  return sourceColumns.slice(0, 40).map((column: any) => {
    const repositoryColumn =
      repositoryByName.get(String(column.name || '')) ||
      repositoryByName.get(String(column.referenceName || '')) ||
      repositoryByName.get(String(column.sourceColumnName || '')) ||
      column;
    return {
      name:
        column.name ||
        repositoryColumn.referenceName ||
        repositoryColumn.sourceColumnName,
      sourceColumnName: repositoryColumn.sourceColumnName,
      displayName: metadataDisplayName(column, repositoryColumn),
      type: column.type || repositoryColumn.type,
      description: metadataDescription(column, repositoryColumn),
    };
  });
};

const schemaNameOf = (model: any) => {
  const parts = String(model?.sourceTableName || '')
    .split('.')
    .filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join('.') : 'default';
};

const compactCatalogItems = (models: any[]) =>
  models.map((model) => ({
    id: model.id,
    displayName: metadataDisplayName(model),
    referenceName: model.referenceName,
    sourceTableName: model.sourceTableName,
    schema: schemaNameOf(model),
    description: metadataDescription(model),
  }));

const summarizeSchemas = (items: ReturnType<typeof compactCatalogItems>) =>
  Array.from(
    items.reduce((schemas, item) => {
      schemas.set(item.schema, (schemas.get(item.schema) || 0) + 1);
      return schemas;
    }, new Map<string, number>()),
  )
    .map(([name, modelCount]) => ({ name, modelCount }))
    .sort((a, b) => a.name.localeCompare(b.name));

export const groupModelColumnsByModelId = (columns: any[] = []) => {
  const grouped = new Map<number, any[]>();
  columns.forEach((column) => {
    const modelId = Number(column.modelId);
    if (!Number.isFinite(modelId)) return;
    grouped.set(modelId, [...(grouped.get(modelId) || []), column]);
  });
  return grouped;
};

export const compactMetadata = ({
  project,
  manifest,
  models,
  question,
  limit,
  dataAccessPolicy,
  modelColumnsByModelId = new Map(),
}: {
  project: any;
  manifest: any;
  models: any[];
  question?: string;
  limit?: number;
  dataAccessPolicy?: any;
  modelColumnsByModelId?: Map<number, any[]>;
}) => {
  const modelRows = Array.isArray((manifest as any)?.models)
    ? (manifest as any).models
    : [];
  const manifestByName = new Map(
    modelRows.map((model: any) => [model.name || model.referenceName, model]),
  );
  const requestedLimit = Math.max(
    readPositiveInteger(limit, DEFAULT_METADATA_DETAIL_LIMIT),
    1,
  );
  const maxModels = Math.min(requestedLimit, MAX_METADATA_DETAIL_LIMIT);
  const catalogItems = compactCatalogItems(models);
  const ranked = models
    .map((model) => {
      const manifestModel =
        manifestByName.get(model.referenceName) ||
        modelRows.find((item: any) => item.name === model.referenceName);
      const modelColumns = modelColumnsByModelId.get(Number(model.id)) || [];
      return {
        model,
        manifestModel,
        modelColumns,
        score: scoreModelForQuestion(
          model,
          manifestModel,
          question || '',
          modelColumns,
        ),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxModels);

  return {
    compact: true,
    project: {
      id: project.id,
      name: project.displayName,
      type: project.type,
    },
    models: ranked.map(({ model, manifestModel, modelColumns }) => ({
      id: model.id,
      displayName: metadataDisplayName(model, manifestModel),
      referenceName: model.referenceName,
      sourceTableName: model.sourceTableName,
      description: metadataDescription(model, manifestModel),
      columns: compactColumns(manifestModel, modelColumns),
    })),
    catalog: {
      totalModels: models.length,
      returnedDetailedModels: ranked.length,
      requestedDetailedModels: requestedLimit,
      detailedModelLimit: maxModels,
      items: catalogItems,
      schemas: summarizeSchemas(catalogItems),
      detailPage: {
        offset: 0,
        limit: maxModels,
        returned: ranked.length,
        hasMore: models.length > ranked.length,
      },
    },
    totalModels: models.length,
    returnedModels: ranked.length,
    dataAccessPolicy,
  };
};
