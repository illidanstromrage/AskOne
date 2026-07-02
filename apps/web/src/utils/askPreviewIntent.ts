const normalize = (value: any) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim();

export const DATA_PREVIEW_DEFAULT_LIMIT = 10;

const PREVIEW_QUESTION_RE =
  /(查看|看看|看一下|看下|预览|样例|样本|明细).{0,40}(前\s*\d+\s*(条|行)?|top\s*\d+|limit\s*\d+|数据|记录)|前\s*\d+\s*(条|行).{0,20}(数据|记录|明细)/i;

const TABLEISH_IDENTIFIER_RE = /\b[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*){0,3}\b/g;

const TABLE_DATA_PHRASE_RE =
  /(这个数据|这个表|这张表|该表|表数据|数据看看|数据看下|记录|明细)/i;

const EXPLICIT_COUNT_RE =
  /(有几条|多少条|几行|多少行|行数|记录数|总数|总行数|总记录|一共|共有|count|total)/i;

const EXPLICIT_SAMPLE_RE =
  /(前\s*\d+\s*(条|行)?|top\s*\d+|limit\s*\d+|预览|样例|样本|明细)/i;

const SELECT_STAR_LIMIT_RE =
  /^\s*select\s+(?:\*|[\w".`\[\]\s,]+)\s+from\s+[\s\S]+?\blimit\s+\d+\s*;?\s*$/i;

const AGGREGATION_RE =
  /\b(group\s+by|sum\s*\(|avg\s*\(|count\s*\(|min\s*\(|max\s*\(|rank\s*\(|over\s*\()/i;

const hasTableishIdentifier = (question: string) => {
  const candidates = question.match(TABLEISH_IDENTIFIER_RE) || [];
  return candidates.some(
    (candidate) => candidate.includes('.') || candidate.includes('_'),
  );
};

const isTableDataPreviewQuestion = (question: string) =>
  TABLE_DATA_PHRASE_RE.test(question) && hasTableishIdentifier(question);

export const hasAggregationSql = (sql?: any) =>
  AGGREGATION_RE.test(normalize(sql));

export const readDataPreviewLimit = (
  question?: any,
  defaultLimit = DATA_PREVIEW_DEFAULT_LIMIT,
) => {
  const text = String(question || '');
  const match =
    text.match(/前\s*(\d+)\s*(?:条|行)?/i) ||
    text.match(/top\s*(\d+)/i) ||
    text.match(/limit\s*(\d+)/i);
  const parsed = Number(match?.[1]);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed)
    : defaultLimit;
};

export const getDataPreviewIntent = ({
  question,
  sql,
  defaultLimit = DATA_PREVIEW_DEFAULT_LIMIT,
}: {
  question?: any;
  sql?: any;
  defaultLimit?: number;
} = {}) => {
  const normalizedQuestion = normalize(question);
  const normalizedSql = normalize(sql);
  const hasExplicitCount = EXPLICIT_COUNT_RE.test(normalizedQuestion);
  const hasExplicitSample = EXPLICIT_SAMPLE_RE.test(normalizedQuestion);
  const sqlHasAggregation = hasAggregationSql(normalizedSql);
  const questionMatches =
    PREVIEW_QUESTION_RE.test(normalizedQuestion) ||
    isTableDataPreviewQuestion(normalizedQuestion);
  const sqlMatches =
    Boolean(normalizedSql) &&
    !sqlHasAggregation &&
    SELECT_STAR_LIMIT_RE.test(normalizedSql);
  const explicitCountOnly = hasExplicitCount && !hasExplicitSample;
  const isPreview = !explicitCountOnly && (questionMatches || sqlMatches);

  return {
    isPreview,
    limit: readDataPreviewLimit(normalizedQuestion, defaultLimit),
    explicitCountOnly,
    hasExplicitSample,
    sqlHasAggregation,
    matchedByQuestion: questionMatches,
    matchedBySql: sqlMatches,
  };
};

export const isDataPreviewIntent = (
  input: Parameters<typeof getDataPreviewIntent>[0] = {},
) => getDataPreviewIntent(input).isPreview;
