export type SqlPairCandidate = {
  id: string;
  executionId: string;
  projectId?: number;
  threadId?: number;
  threadResponseId?: number;
  question: string;
  sql: string;
  status: 'candidate' | 'promoted';
  ownerScope: 'project';
  reason?: string;
  recommended: boolean;
  promotedSqlPairId?: number | null;
  createdAt?: string;
};

export const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

export const summarizeSqlPairCandidate = (execution: any): SqlPairCandidate => {
  const inputContext = parseJson(execution.input_context);
  const outputArtifacts = parseJson(execution.output_artifacts);
  const sqlPersistence = outputArtifacts.sqlPersistence || {};
  const promotedSqlPairId = sqlPersistence.promotedSqlPairId || null;
  return {
    id: execution.id,
    executionId: execution.id,
    projectId: Number(execution.project_id) || undefined,
    threadId: execution.thread_id,
    threadResponseId: execution.thread_response_id,
    question: String(inputContext.question || '').trim(),
    sql: String(outputArtifacts.sql || inputContext.sql || '').trim(),
    status: promotedSqlPairId ? 'promoted' : 'candidate',
    ownerScope: 'project',
    reason: sqlPersistence.reason,
    recommended: sqlPersistence.recommended === true,
    promotedSqlPairId,
    createdAt: execution.created_at,
  };
};

export const isPromotableSqlPairCandidate = (execution: any) => {
  const candidate = summarizeSqlPairCandidate(execution);
  return (
    execution.executor_type === 'FAST_ASK' &&
    execution.status === 'SUCCEEDED' &&
    candidate.recommended &&
    !candidate.promotedSqlPairId &&
    Boolean(candidate.question) &&
    Boolean(candidate.sql)
  );
};

export const buildSqlPairCandidatePromotionArtifacts = ({
  outputArtifacts,
  sqlPairId,
  userEmail,
  promotedAt = new Date().toISOString(),
}: {
  outputArtifacts: any;
  sqlPairId: number;
  userEmail?: string;
  promotedAt?: string;
}) => ({
  ...outputArtifacts,
  sqlPersistence: {
    ...(outputArtifacts?.sqlPersistence || {}),
    promotedSqlPairId: sqlPairId,
    promotedAt,
    promotedBy: userEmail,
  },
});
