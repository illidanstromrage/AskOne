type AskGroundingModel = {
  id?: number | string | null;
  referenceName?: string | null;
  sourceTableName?: string | null;
  displayName?: string | null;
  properties?: any;
  fields?: AskGroundingField[];
  columns?: AskGroundingField[];
};

type AskGroundingField = {
  modelId?: number | string | null;
  referenceName?: string | null;
  sourceColumnName?: string | null;
  displayName?: string | null;
  type?: string | null;
  isCalculated?: boolean | null;
  properties?: any;
};

export type QuickAskSelectedModel = {
  id?: number | string | null;
  referenceName?: string | null;
  sourceTableName?: string | null;
  displayName?: string | null;
};

type BuildQuickAskModelScopeInput = {
  models: AskGroundingModel[];
  customInstruction?: string;
  selectedModel?: QuickAskSelectedModel | null;
  question?: string;
};

type BuildQuickAskModelScopeResult = {
  models: AskGroundingModel[];
  customInstruction?: string;
  tables?: string[];
  scoped: boolean;
};

type BuildQuickAskQuestionGroundingResult = BuildAskQuestionGroundingResult & {
  models: AskGroundingModel[];
  quickAskScoped: boolean;
  quickAskTables?: string[];
};

type BuildAskQuestionGroundingInput = {
  question: string;
  models: AskGroundingModel[];
  customInstruction?: string;
  selectedModel?: QuickAskSelectedModel | null;
};

type BuildAskQuestionGroundingResult = {
  query: string;
  customInstruction?: string;
  tables?: string[];
};

const normalize = (value: any) =>
  String(value || '')
    .trim()
    .toLowerCase();

const parseProperties = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

export const attachModelColumnsForAskGrounding = (
  models: AskGroundingModel[] = [],
  columns: AskGroundingField[] = [],
) => {
  const columnsByModelId = new Map<string, AskGroundingField[]>();
  columns.forEach((column) => {
    const key = String(column.modelId || '').trim();
    if (!key) return;
    columnsByModelId.set(key, [...(columnsByModelId.get(key) || []), column]);
  });
  return models.map((model) => ({
    ...model,
    fields: columnsByModelId.get(String(model.id || '').trim()) || [],
  }));
};

const quickAskModelName = (model: AskGroundingModel) =>
  String(
    model.referenceName || model.displayName || model.sourceTableName || '',
  ).trim();

const modelFields = (model: AskGroundingModel) =>
  [...(model.fields || []), ...(model.columns || [])].filter(Boolean);

export const buildQuickAskAiModelContext = (models: AskGroundingModel[] = []) =>
  models.map((model) => ({
    id: model.id,
    referenceName: model.referenceName,
    sourceTableName: model.sourceTableName,
    displayName: model.displayName,
    properties: model.properties,
    fields: modelFields(model).map((field) => ({
      modelId: field.modelId,
      referenceName: field.referenceName,
      sourceColumnName: field.sourceColumnName,
      displayName: field.displayName,
      type: field.type,
      isCalculated: field.isCalculated,
      properties: field.properties,
    })),
  }));

const selectedModelMatches = (
  model: AskGroundingModel,
  selectedModel?: QuickAskSelectedModel | null,
) => {
  if (!selectedModel) return false;
  const selectedId = normalize(selectedModel.id);
  const selectedReference = normalize(selectedModel.referenceName);
  const selectedSource = normalize(selectedModel.sourceTableName);
  const selectedDisplay = normalize(selectedModel.displayName);
  return Boolean(
    (selectedId && normalize(model.id) === selectedId) ||
      (selectedReference &&
        normalize(model.referenceName) === selectedReference) ||
      (selectedSource && normalize(model.sourceTableName) === selectedSource) ||
      (selectedDisplay && normalize(model.displayName) === selectedDisplay),
  );
};

export const buildQuickAskModelScope = ({
  models,
  customInstruction,
  selectedModel,
}: BuildQuickAskModelScopeInput): BuildQuickAskModelScopeResult => {
  const availableModels = models || [];
  if (!availableModels.length) {
    const scopeInstruction = [
      '普通 Ask 当前未发现当前项目可用数据模型。',
      '请提示用户先完成模型同步或切换到深度分析。',
    ].join('\n');

    return {
      models: [],
      customInstruction: [customInstruction, scopeInstruction]
        .filter(Boolean)
        .join('\n\n'),
      tables: [],
      scoped: false,
    };
  }

  const selectedModels = selectedModel
    ? availableModels.filter((model) =>
        selectedModelMatches(model, selectedModel),
      )
    : [];

  if (selectedModel && !selectedModels.length) {
    const selectedLabel = [
      selectedModel.displayName,
      selectedModel.referenceName,
      selectedModel.sourceTableName,
      selectedModel.id,
    ]
      .map((item) => String(item || '').trim())
      .find(Boolean);
    const scopeInstruction = [
      '用户已选择数据模型，但该模型不在当前项目可用模型中。',
      selectedLabel ? `用户选择：${selectedLabel}` : '',
      '不要退回使用其他项目或其他用户的数据模型；请提示用户重新选择当前项目模型。',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      models: [],
      customInstruction: [customInstruction, scopeInstruction]
        .filter(Boolean)
        .join('\n\n'),
      tables: [],
      scoped: true,
    };
  }

  const scopedModels = selectedModels.length ? selectedModels : availableModels;
  const isSelectedScope = selectedModels.length > 0;

  const tables = Array.from(
    new Set(scopedModels.map(quickAskModelName).filter(Boolean)),
  );
  const modelLines = scopedModels.map((model) => {
    const name = quickAskModelName(model);
    const displayName = model.displayName
      ? `，显示名「${model.displayName}」`
      : '';
    const source = model.sourceTableName
      ? `，来源表 ${model.sourceTableName}`
      : '';
    const fieldCount = modelFields(model).length;
    const fieldSummary = fieldCount ? `，字段数 ${fieldCount}` : '';
    return `- ${name}${displayName}${source}${fieldSummary}`;
  });
  const scopeInstruction = isSelectedScope
    ? [
        '用户已选择数据模型。本轮只能围绕该模型回答和生成 SQL：',
        ...modelLines,
        '不要使用、推荐、列出或解释未选中的模型、其他项目模型或其他用户不可见模型；不要列出其他模型作为备选。',
        '如果该模型无法回答问题，请只说明当前选择模型不足，并建议重新选择模型或切换到深度分析。',
        '如果历史会话、历史 SQL 或历史回答涉及其他模型，只能作为理解用户表达习惯的上下文，不能复用其中的模型范围、SQL、查询结果或结论。',
      ].join('\n')
    : [
        '普通 Ask 当前不使用“通用问数/快速问数”标签做数据范围限制；本轮可在当前项目可见数据模型中自动匹配：',
        ...modelLines,
        '不要使用、推荐、列出或解释其他项目模型、其他用户不可见模型，或当前 metadata 未确认的物理表和字段。',
      ].join('\n');

  return {
    models: scopedModels,
    tables,
    customInstruction: [customInstruction, scopeInstruction]
      .filter(Boolean)
      .join('\n\n'),
    scoped: isSelectedScope,
  };
};

const modelAliases = (model: AskGroundingModel) => {
  const properties = parseProperties(model.properties);
  return [
    model.sourceTableName,
    model.referenceName,
    model.displayName,
    properties.displayName,
    properties.description,
  ]
    .map((item) => String(item || '').trim())
    .filter(Boolean);
};

const hasExplicitModelMention = (question: string, aliases: string[]) => {
  const normalizedQuestion = normalize(question);
  return aliases.some((alias) => {
    const normalizedAlias = normalize(alias);
    return (
      normalizedAlias.length >= 2 &&
      normalizedQuestion.includes(normalizedAlias)
    );
  });
};

export const buildAskQuestionGrounding = ({
  question,
  models,
  customInstruction,
}: BuildAskQuestionGroundingInput): BuildAskQuestionGroundingResult => {
  const matchedModels = (models || [])
    .map((model) => ({
      model,
      aliases: modelAliases(model),
    }))
    .filter((item) => hasExplicitModelMention(question, item.aliases))
    .slice(0, 8);

  if (!matchedModels.length) {
    return {
      query: question,
      customInstruction: customInstruction || undefined,
    };
  }

  const mappingLines = matchedModels.map(({ model, aliases }) => {
    const physicalName =
      model.sourceTableName || aliases[0] || model.referenceName;
    const semanticName =
      model.referenceName || model.displayName || physicalName;
    const displayName = model.displayName
      ? `，显示名「${model.displayName}」`
      : '';
    return `- 用户提到的「${physicalName}」对应语义模型「${semanticName}」${displayName}`;
  });
  const groundingInstruction = [
    '用户问题中出现了已知数据模型、物理表名或 catalog.schema.table 名称，请优先使用以下映射：',
    ...mappingLines,
    '当用户使用物理表名、catalog.schema.table、schema.table、模型显示名或 referenceName 时，不要判定为无相关模型；应使用对应语义模型 referenceName 生成 SQL。',
  ].join('\n');
  return {
    query: question,
    tables: Array.from(
      new Set(
        matchedModels
          .map(({ model }) => model.referenceName || model.sourceTableName)
          .map((item) => String(item || '').trim())
          .filter(Boolean),
      ),
    ),
    customInstruction: [customInstruction, groundingInstruction]
      .filter(Boolean)
      .join('\n\n'),
  };
};

export const buildQuickAskQuestionGrounding = ({
  question,
  models,
  customInstruction,
  selectedModel,
}: BuildAskQuestionGroundingInput): BuildQuickAskQuestionGroundingResult => {
  const quickAskScope = buildQuickAskModelScope({
    models,
    customInstruction,
    selectedModel,
  });
  const groundedQuestion = buildAskQuestionGrounding({
    question,
    models: quickAskScope.models,
    customInstruction: quickAskScope.customInstruction,
  });
  const tables =
    groundedQuestion.tables?.length || !quickAskScope.scoped
      ? groundedQuestion.tables
      : quickAskScope.tables;

  return {
    ...groundedQuestion,
    tables,
    models: quickAskScope.models,
    quickAskScoped: quickAskScope.scoped,
    quickAskTables: quickAskScope.tables,
  };
};

export const buildQuickAskAuditMetadata = ({
  quickAskScoped,
  models,
  tables,
}: Pick<
  BuildQuickAskQuestionGroundingResult,
  'quickAskScoped' | 'models' | 'tables'
>) => ({
  scoped: Boolean(quickAskScoped),
  modelCount: Array.isArray(models) ? models.length : 0,
  tables: Array.isArray(tables) ? tables : [],
});
