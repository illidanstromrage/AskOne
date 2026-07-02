import {
  clearAskPlusSqlDependentArtifacts,
  hasAskPlusSqlChanged,
  parseAskPlusArtifacts,
} from '@/utils/askPlusResultArtifacts';
import {
  inferDashboardChartType,
  inferResultCardSchema,
} from '@/utils/askResultChartSchema';

export const clearAskPlusSqlResultError = (artifacts: any) => {
  const next = { ...parseAskPlusArtifacts(artifacts) };
  delete next.sqlResultError;
  return next;
};

export const getAskPlusSqlResultRowCount = (data: any) =>
  Array.isArray(data?.records) ? data.records.length : 0;

export const buildAskPlusSqlResultArtifacts = ({
  artifacts,
  action,
  sql,
  data,
  userEmail,
  now = new Date().toISOString(),
}: {
  artifacts: any;
  action: string;
  sql: string;
  data: any;
  userEmail?: string;
  now?: string;
}) => {
  const currentArtifacts = parseAskPlusArtifacts(artifacts);
  const sqlChanged =
    action === 'adjust-sql' && hasAskPlusSqlChanged(currentArtifacts.sql, sql);
  const baseArtifacts = sqlChanged
    ? clearAskPlusSqlDependentArtifacts(currentArtifacts)
    : clearAskPlusSqlResultError(currentArtifacts);
  const records = Array.isArray(data?.records) ? data.records : [];
  const rowCount = getAskPlusSqlResultRowCount(data);
  const nextChartSchema = inferResultCardSchema(records, {
    intentText: currentArtifacts.question,
  });
  const nextChartType = inferDashboardChartType(nextChartSchema);
  const shouldRefreshChart = sqlChanged || !baseArtifacts.chartSchema;
  const chartPatch = shouldRefreshChart
    ? {
        chartSchema: nextChartSchema,
        chartType: nextChartType,
      }
    : {};

  const nextArtifacts = {
    ...baseArtifacts,
    ...chartPatch,
    sql,
    sqlResult: { data },
    sqlResultStatus: rowCount > 0 ? 'SUCCEEDED' : 'EMPTY',
    sqlResultUpdatedAt: now,
    adjustedSql: action === 'adjust-sql',
    adjustedAt: now,
    adjustedBy: userEmail,
  };

  return {
    nextArtifacts,
    outputArtifactPatch: {
      sql,
      sqlResult: { data },
      sqlResultStatus: nextArtifacts.sqlResultStatus,
      sqlResultUpdatedAt: nextArtifacts.sqlResultUpdatedAt,
      adjustedSql: action === 'adjust-sql',
      adjustedAt: nextArtifacts.adjustedAt,
      ...chartPatch,
    },
    rowCount,
    sqlChanged,
  };
};
