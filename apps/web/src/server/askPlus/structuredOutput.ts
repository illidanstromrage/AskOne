import {
  inferDashboardChartType,
  inferResultCardSchema,
} from '@/utils/askResultChartSchema';

export const deriveStructuredOutputFromToolCalls = (
  toolCalls: any[],
  options: {
    suppressSql?: boolean;
    suppressChart?: boolean;
    intentText?: any;
  } = {},
) => {
  const queryCalls = [...(toolCalls || [])]
    .reverse()
    .filter((toolCall) =>
      ['askdata.query', 'query', 'askone__query'].includes(
        String(toolCall?.name || ''),
      ),
    );
  const successfulQuery = queryCalls.find(
    (toolCall) => toolCall?.result?.ok !== false && toolCall?.result?.data,
  );
  if (!successfulQuery || options.suppressSql) {
    const chartSchema = options.suppressChart
      ? null
      : extractChartSchema(toolCalls);
    const chartType = inferDashboardChartType(chartSchema);
    return {
      sql: null,
      sqlResult: null,
      chartSchema,
      chartType,
    };
  }
  const data = successfulQuery.result?.data || {};
  const sql =
    data.executedSql ||
    data.originalSql ||
    successfulQuery.arguments?.sql ||
    null;
  const records = Array.isArray(data.records) ? data.records : [];
  const chartSchema = options.suppressChart
    ? null
    : extractChartSchema(toolCalls) ||
      inferResultCardSchema(records, { intentText: options.intentText });
  const chartType = inferDashboardChartType(chartSchema);
  return {
    sql,
    sqlResult: {
      data: {
        columns: data.columns || [],
        records,
        totalRows:
          typeof data.totalRows === 'number' ? data.totalRows : undefined,
        returnedRows: data.returnedRows || data.records?.length || 0,
        rowCount: data.rowCount,
        executedSql: data.executedSql || sql,
        originalSql: data.originalSql || successfulQuery.arguments?.sql || sql,
        normalizedSql: data.normalizedSql,
        normalized: Boolean(data.normalized),
        dataAccess: data.dataAccess,
      },
    },
    chartSchema,
    chartType,
  };
};

const extractChartSchema = (toolCalls: any[]) => {
  for (const toolCall of [...(toolCalls || [])].reverse()) {
    const data = toolCall?.result?.data || {};
    const direct =
      data.chartSchema ||
      data.chart_schema ||
      data.vegaSpec ||
      data.vega_spec ||
      data.spec;
    const directSpec = normalizeChartSchema(direct);
    if (directSpec) return directSpec;

    for (const artifact of data.artifacts || []) {
      const filename = String(artifact?.filename || '').toLowerCase();
      const mimeType = String(artifact?.mimeType || '').toLowerCase();
      if (!artifact?.contentBase64) continue;
      if (!filename.endsWith('.json') && !mimeType.includes('json')) continue;
      const spec = normalizeChartSchema(
        decodeJsonArtifact(artifact.contentBase64),
      );
      if (spec) return spec;
    }
  }
  return null;
};

const decodeJsonArtifact = (contentBase64: string) => {
  try {
    return JSON.parse(Buffer.from(contentBase64, 'base64').toString('utf8'));
  } catch {
    return null;
  }
};

const normalizeChartSchema = (value: any) => {
  if (!value || typeof value !== 'object') return null;
  const spec =
    value.chartSchema || value.chart_schema || value.vegaSpec || value;
  if (!spec || typeof spec !== 'object') return null;
  if (!spec.mark && !spec.encoding) return null;
  return spec;
};
