import type {
  Manifest,
  ModelMDL,
  RelationMDL,
  ViewMDL,
} from '@/apollo/server/mdl/type';

type StorageLike = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
};

type AskRecommendationContextInput = {
  manifest: Manifest;
  recentQuestions?: string[];
  userId?: string;
};

type AskRecommendationContextResult = {
  manifest: Manifest;
  previousQuestions: string[];
  quickAskScoped: boolean;
};

type AutoTriggerInput = {
  projectId?: number | string | null;
  userId?: string | null;
  status?: string | null;
  hasQuestions: boolean;
  generating: boolean;
  storage?: StorageLike;
};

const CONTEXT_PREFIX = '[AskOne推荐上下文]';
const HABIT_PREFIX = '[AskOne用户习惯]';
const REQUIREMENT_PREFIX = '[AskOne推荐要求]';
const MAX_CONTEXT_ITEMS = 6;
const MAX_RECENT_QUESTIONS = 8;
const MAX_HINT_COLUMNS = 6;

type ColumnHint = {
  name: string;
  label: string;
};

type AskRecommendationColumnHints = {
  metrics: ColumnHint[];
  dimensions: ColumnHint[];
  timeColumns: ColumnHint[];
  columns: ColumnHint[];
};

const compact = (value: unknown) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim();

const unique = (values: string[]) => {
  const seen = new Set<string>();
  return values.filter((value) => {
    const normalized = value.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
};

const modelDisplayName = (model: Partial<ModelMDL>) =>
  compact(model.properties?.displayName || model.name);

const modelLabel = (model: Partial<ModelMDL>) => {
  const displayName = modelDisplayName(model);
  const name = compact(model.name);
  if (!displayName) return name;
  if (!name || displayName === name) return displayName;
  return `${displayName}(${name})`;
};

const columnLabel = (
  column: NonNullable<Partial<ModelMDL>['columns']>[number],
): ColumnHint | null => {
  const name = compact(column.name);
  const displayName = compact(column.properties?.displayName || column.name);
  if (!name && !displayName) return null;
  return {
    name,
    label:
      displayName && name && displayName !== name
        ? `${displayName}(${name})`
        : displayName || name,
  };
};

const matchesAny = (value: string, keywords: string[]) =>
  keywords.some((keyword) => value.includes(keyword));

const metricKeywords = [
  'amount',
  'balance',
  'cost',
  'count',
  'fee',
  'gmv',
  'income',
  'num',
  'price',
  'profit',
  'qty',
  'rate',
  'ratio',
  'revenue',
  'score',
  'total',
  '成交',
  '余额',
  '成本',
  '次数',
  '单价',
  '得分',
  '金额',
  '利润',
  '率',
  '收入',
  '数量',
  '数',
  '总',
  '资产',
];

const timeKeywords = [
  'date',
  'day',
  'month',
  'quarter',
  'time',
  'week',
  'year',
  '日期',
  '季度',
  '年',
  '日',
  '时间',
  '月份',
  '周',
];

const dimensionKeywords = [
  'branch',
  'brand',
  'category',
  'channel',
  'city',
  'customer',
  'department',
  'manager',
  'product',
  'province',
  'region',
  'segment',
  'status',
  'type',
  '部门',
  '地区',
  '分类',
  '客户',
  '经理',
  '类别',
  '渠道',
  '省',
  '市',
  '所属',
  '类型',
  '营业部',
  '状态',
  '产品',
];

const isNumericColumn = (
  column: NonNullable<Partial<ModelMDL>['columns']>[number],
) => {
  const type = compact(column.type).toLowerCase();
  return /int|decimal|double|float|number|numeric|real|bigint/.test(type);
};

export const getAskRecommendationColumnHints = (
  model: Partial<ModelMDL>,
): AskRecommendationColumnHints => {
  const columns = (model.columns || [])
    .map((column) => ({
      column,
      hint: columnLabel(column),
      searchText: `${compact(column.properties?.displayName)} ${compact(
        column.name,
      )} ${compact(column.type)}`.toLowerCase(),
    }))
    .filter((item): item is typeof item & { hint: ColumnHint } =>
      Boolean(item.hint),
    );

  const timeColumns = columns
    .filter(({ searchText }) => matchesAny(searchText, timeKeywords))
    .map(({ hint }) => hint);
  const metrics = columns
    .filter(
      ({ column, searchText }) =>
        isNumericColumn(column) || matchesAny(searchText, metricKeywords),
    )
    .map(({ hint }) => hint);
  const dimensions = columns
    .filter(
      ({ searchText, hint }) =>
        !metrics.some((metric) => metric.name === hint.name) &&
        !timeColumns.some((timeColumn) => timeColumn.name === hint.name) &&
        matchesAny(searchText, dimensionKeywords),
    )
    .map(({ hint }) => hint);
  const fallbackDimensions = columns
    .filter(
      ({ searchText, hint }) =>
        !metrics.some((metric) => metric.name === hint.name) &&
        !timeColumns.some((timeColumn) => timeColumn.name === hint.name) &&
        !dimensions.some((dimension) => dimension.name === hint.name) &&
        !/id|编号|代码|主键/.test(searchText),
    )
    .map(({ hint }) => hint);

  return {
    metrics: metrics.slice(0, MAX_HINT_COLUMNS),
    dimensions: [...dimensions, ...fallbackDimensions].slice(
      0,
      MAX_HINT_COLUMNS,
    ),
    timeColumns: timeColumns.slice(0, MAX_HINT_COLUMNS),
    columns: columns.map(({ hint }) => hint).slice(0, MAX_HINT_COLUMNS),
  };
};

const isQuickAskModel = (model: Partial<ModelMDL>) => {
  const properties = model.properties || {};
  const tags = Array.isArray((properties as any).tags)
    ? ((properties as any).tags as unknown[])
    : [];
  return (
    (properties as any).quickAsk === true ||
    tags.some((tag) => compact(tag).toLowerCase() === 'quickask') ||
    tags.some((tag) => ['通用问数', '快速问数'].includes(compact(tag)))
  );
};

const summarizeModel = (model: Partial<ModelMDL>) => {
  const parts = [modelLabel(model)];
  const description = compact(model.properties?.description);
  if (description) parts.push(`: ${description}`);

  const hints = getAskRecommendationColumnHints(model);
  if (hints.metrics.length) {
    parts.push(
      `; 可问指标: ${hints.metrics.map((item) => item.label).join(', ')}`,
    );
  }
  if (hints.dimensions.length) {
    parts.push(
      `; 可分析维度: ${hints.dimensions.map((item) => item.label).join(', ')}`,
    );
  }
  if (hints.timeColumns.length) {
    parts.push(
      `; 时间口径: ${hints.timeColumns.map((item) => item.label).join(', ')}`,
    );
  }
  if (
    !hints.metrics.length &&
    !hints.dimensions.length &&
    !hints.timeColumns.length &&
    hints.columns.length
  ) {
    parts.push(
      `; 可用字段: ${hints.columns.map((item) => item.label).join(', ')}`,
    );
  }
  return parts.join('');
};

const summarizeViews = (views?: Partial<ViewMDL>[]) =>
  (views || [])
    .slice(0, MAX_CONTEXT_ITEMS)
    .map((view) => {
      const question = compact(view.properties?.question || view.name);
      const summary = compact(view.properties?.summary);
      return [question, summary].filter(Boolean).join(' - ');
    })
    .filter(Boolean);

const summarizeRelationships = (relationships?: Partial<RelationMDL>[]) =>
  (relationships || [])
    .slice(0, MAX_CONTEXT_ITEMS)
    .map((relationship) =>
      (relationship.models || []).filter(Boolean).join(' - '),
    )
    .filter(Boolean);

const buildSemanticAssetLine = (
  manifest: Manifest,
  scopedModels: Partial<ModelMDL>[],
) => {
  const modelParts = scopedModels
    .slice(0, MAX_CONTEXT_ITEMS)
    .map(summarizeModel);
  const viewParts = summarizeViews(manifest.views);
  const relationshipParts = summarizeRelationships(manifest.relationships);
  const sections = [
    modelParts.length ? modelParts.join(' | ') : '',
    viewParts.length ? `视图/知识: ${viewParts.join(' | ')}` : '',
    relationshipParts.length ? `关系: ${relationshipParts.join(' | ')}` : '',
  ].filter(Boolean);
  return sections.length
    ? `${CONTEXT_PREFIX} 语义资产: ${sections.join(' | ')}`
    : '';
};

export const buildAskRecommendationContext = ({
  manifest,
  recentQuestions = [],
  userId,
}: AskRecommendationContextInput): AskRecommendationContextResult => {
  const models = manifest.models || [];
  const quickAskModels = models.filter(isQuickAskModel);
  const scopedModels = quickAskModels;
  const scopedModelNames = new Set(scopedModels.map((model) => model.name));
  const scopedManifest = {
    ...manifest,
    models: quickAskModels,
    relationships: (manifest.relationships || []).filter((relationship) =>
      (relationship.models || []).every((model) => scopedModelNames.has(model)),
    ),
  };

  const contextLines = [
    userId ? `${CONTEXT_PREFIX} 当前用户: ${compact(userId)}` : '',
    quickAskModels.length
      ? `${CONTEXT_PREFIX} 通用问数模型: ${quickAskModels.map(modelLabel).join(', ')}`
      : `${CONTEXT_PREFIX} 当前项目没有标记为“通用问数”的模型；不要基于未标记模型生成 Ask 推荐问题。`,
    buildSemanticAssetLine(scopedManifest, scopedModels),
  ].filter(Boolean);

  const habitLines = unique(recentQuestions.map(compact))
    .slice(0, MAX_RECENT_QUESTIONS)
    .map((question) => `${HABIT_PREFIX} ${question}`);
  const requirementLines = [
    `${REQUIREMENT_PREFIX} 只生成中文业务问题或指标问题，问题要像业务用户会直接追问的口径。`,
    `${REQUIREMENT_PREFIX} 禁止生成“查看某表前10条/样例数据/所有字段/明细列表/select *”这类表预览问题。`,
    `${REQUIREMENT_PREFIX} 优先覆盖核心指标、趋势、同比环比、排名、分布、异常、贡献、覆盖率或转化率；只使用通用问数标签模型中的指标、维度和时间口径。`,
  ];

  return {
    manifest: scopedManifest,
    previousQuestions: [...contextLines, ...requirementLines, ...habitLines],
    quickAskScoped: true,
  };
};

const quoteIdentifier = (value: string) => `"${value.replace(/"/g, '""')}"`;

const sqlAlias = (value: string) => {
  const display = compact(value).replace(/\(.+\)$/, '');
  return quoteIdentifier(display || value);
};

const displayLabel = (value?: string) => compact(value).replace(/\(.+\)$/, '');

export const buildAskBusinessFallbackQuestions = (model: Partial<ModelMDL>) => {
  const displayName =
    modelDisplayName(model) || compact(model.name) || '当前模型';
  const modelName = compact(model.name);
  const hints = getAskRecommendationColumnHints(model);
  const metric = hints.metrics[0];
  const secondaryMetric = hints.metrics[1];
  const dimension = hints.dimensions[0];
  const timeColumn = hints.timeColumns[0];
  const quotedModel = quoteIdentifier(modelName);
  const questions: Array<{ category: string; question: string; sql: string }> =
    [];

  if (modelName && metric && timeColumn) {
    questions.push({
      category: '统计周期',
      question: `按${displayLabel(timeColumn.label)}统计，${displayName}的${displayLabel(metric.label)}趋势和环比变化如何？`,
      sql: `select ${quoteIdentifier(timeColumn.name)} as ${sqlAlias(
        timeColumn.label,
      )}, sum(${quoteIdentifier(metric.name)}) as ${sqlAlias(
        metric.label,
      )} from ${quotedModel} group by ${quoteIdentifier(
        timeColumn.name,
      )} order by ${quoteIdentifier(timeColumn.name)}`,
    });
  }

  if (modelName && metric && dimension) {
    questions.push({
      category: '维度排名',
      question: `按${displayLabel(dimension.label)}拆分，${displayName}的${displayLabel(metric.label)}排名如何？`,
      sql: `select ${quoteIdentifier(dimension.name)} as ${sqlAlias(
        dimension.label,
      )}, sum(${quoteIdentifier(metric.name)}) as ${sqlAlias(
        metric.label,
      )} from ${quotedModel} group by ${quoteIdentifier(
        dimension.name,
      )} order by ${sqlAlias(metric.label)} desc limit 20`,
    });
    questions.push({
      category: '贡献结构',
      question: `${displayName}的${displayLabel(metric.label)}主要由哪些${displayLabel(dimension.label)}贡献？`,
      sql: `select ${quoteIdentifier(dimension.name)} as ${sqlAlias(
        dimension.label,
      )}, sum(${quoteIdentifier(metric.name)}) as ${sqlAlias(
        metric.label,
      )} from ${quotedModel} group by ${quoteIdentifier(
        dimension.name,
      )} order by ${sqlAlias(metric.label)} desc limit 20`,
    });
  }

  if (modelName && metric && dimension && timeColumn) {
    questions.push({
      category: '异常波动',
      question: `按${displayLabel(timeColumn.label)}和${displayLabel(dimension.label)}看，${displayName}的${displayLabel(metric.label)}是否有明显波动？`,
      sql: `select ${quoteIdentifier(timeColumn.name)} as ${sqlAlias(
        timeColumn.label,
      )}, ${quoteIdentifier(dimension.name)} as ${sqlAlias(
        dimension.label,
      )}, sum(${quoteIdentifier(metric.name)}) as ${sqlAlias(
        metric.label,
      )} from ${quotedModel} group by ${quoteIdentifier(
        timeColumn.name,
      )}, ${quoteIdentifier(dimension.name)} order by ${quoteIdentifier(
        timeColumn.name,
      )}, ${sqlAlias(metric.label)} desc limit 100`,
    });
  }

  if (modelName && metric) {
    questions.push({
      category: '核心指标',
      question: `${displayName}的${displayLabel(metric.label)}整体水平是多少？`,
      sql: `select sum(${quoteIdentifier(metric.name)}) as ${sqlAlias(
        metric.label,
      )} from ${quotedModel}`,
    });
  }

  if (modelName && metric && secondaryMetric) {
    questions.push({
      category: '指标对比',
      question: `${displayName}的${displayLabel(metric.label)}和${displayLabel(secondaryMetric.label)}之间有什么差异？`,
      sql: `select sum(${quoteIdentifier(metric.name)}) as ${sqlAlias(
        metric.label,
      )}, sum(${quoteIdentifier(secondaryMetric.name)}) as ${sqlAlias(
        secondaryMetric.label,
      )} from ${quotedModel}`,
    });
  }

  if (modelName && dimension) {
    questions.push({
      category: '结构分布',
      question: `${displayName}按${displayLabel(dimension.label)}的分布情况如何？`,
      sql: `select ${quoteIdentifier(dimension.name)} as ${sqlAlias(
        dimension.label,
      )}, count(*) as "记录数" from ${quotedModel} group by ${quoteIdentifier(
        dimension.name,
      )} order by "记录数" desc limit 20`,
    });
  }

  questions.push({
    category: '业务规模',
    question: `${displayName}当前共有多少条业务记录？`,
    sql: modelName ? `select count(*) as "记录数" from ${quotedModel}` : '',
  });

  return questions.filter(
    (question, index, items) =>
      question.question &&
      items.findIndex((item) => item.question === question.question) === index,
  );
};

export const buildAskBusinessFallbackQuestion = (model: Partial<ModelMDL>) =>
  buildAskBusinessFallbackQuestions(model)[0];

export const buildAskRecommendationAutoTriggerKey = ({
  projectId,
  userId,
}: {
  projectId: number | string;
  userId?: string | null;
}) =>
  `askone:ask-recommendation:auto-triggered:${projectId}:${userId || 'anonymous'}`;

export const shouldAutoTriggerAskRecommendation = ({
  projectId,
  userId,
  status,
  hasQuestions,
  generating,
  storage,
}: AutoTriggerInput) => {
  if (!projectId || hasQuestions || generating) return false;
  if (status && status !== 'NOT_STARTED') return false;
  if (!storage) return true;

  const key = buildAskRecommendationAutoTriggerKey({ projectId, userId });
  try {
    if (storage.getItem(key)) return false;
    storage.setItem(key, '1');
    return true;
  } catch {
    return true;
  }
};
