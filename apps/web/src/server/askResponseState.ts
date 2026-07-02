import type { ThreadResponse } from '@/apollo/server/repositories';

const normalizeSql = (sql?: string | null) =>
  String(sql || '')
    .trim()
    .replace(/\s+/g, ' ');

export const hasSqlChanged = (
  currentSql?: string | null,
  nextSql?: string | null,
) => normalizeSql(currentSql) !== normalizeSql(nextSql);

export const buildSqlChangePatch = (
  response: Pick<
    ThreadResponse,
    'sql' | 'answerDetail' | 'breakdownDetail' | 'chartDetail' | 'viewId'
  >,
  nextSql: string | null,
) => {
  const patch: Record<string, any> = { sql: nextSql };
  if (!hasSqlChanged(response?.sql, nextSql)) return patch;

  return {
    ...patch,
    viewId: null,
    answerDetail: null,
    breakdownDetail: null,
    chartDetail: null,
  };
};

export const buildAskTaskRerunPatch = (askingTaskId?: number | null) => ({
  sql: null,
  viewId: null,
  answerDetail: null,
  breakdownDetail: null,
  chartDetail: null,
  adjustment: null,
  ...(askingTaskId ? { askingTaskId } : {}),
});

export const isEmptyResponseArtifact = (value: unknown) => {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.length === 0;
  return Object.keys(value).length === 0;
};

export const isPendingThreadResponseForQuestion = (
  response: Pick<
    ThreadResponse,
    | 'question'
    | 'askingTaskId'
    | 'sql'
    | 'answerDetail'
    | 'breakdownDetail'
    | 'chartDetail'
  >,
  question?: string | null,
) => {
  const normalizedQuestion = String(question || '').trim();
  if (!normalizedQuestion) return false;
  return (
    String(response?.question || '').trim() === normalizedQuestion &&
    !response?.askingTaskId &&
    !String(response?.sql || '').trim() &&
    isEmptyResponseArtifact(response?.answerDetail) &&
    isEmptyResponseArtifact(response?.breakdownDetail) &&
    isEmptyResponseArtifact(response?.chartDetail)
  );
};
