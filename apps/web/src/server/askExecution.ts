import { Knex } from 'knex';
import { recommendSqlPersistence } from './sqlKnowledge';
import { sanitizePostgresText, serializePostgresJson } from './postgresSafe';

export type AskExecutorType = 'FAST_ASK' | 'ANALYST';
export type AskExecutionStatus =
  | 'CREATED'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED';

type UpsertAskExecutionInput = {
  id?: string;
  projectId: number;
  userId?: string;
  userEmail?: string;
  executorType: AskExecutorType;
  status: AskExecutionStatus;
  traceId?: string;
  sourceType: string;
  sourceId: string;
  threadId?: number;
  threadResponseId?: number;
  askPlusSessionId?: string;
  askPlusMessageId?: string;
  inputContext?: Record<string, any>;
  outputArtifacts?: Record<string, any>;
  error?: Record<string, any> | null;
  latencyMs?: number | null;
  startedAt?: Date;
  finishedAt?: Date | null;
};

const newId = () =>
  `aex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const toDb = (input: Partial<UpsertAskExecutionInput>) => ({
  ...(input.id ? { id: input.id } : {}),
  ...(input.projectId ? { project_id: input.projectId } : {}),
  ...(input.userId ? { user_id: sanitizePostgresText(input.userId) } : {}),
  ...(input.userEmail
    ? { user_email: sanitizePostgresText(input.userEmail) }
    : {}),
  ...(input.executorType
    ? { executor_type: sanitizePostgresText(input.executorType) }
    : {}),
  ...(input.status ? { status: sanitizePostgresText(input.status) } : {}),
  ...(input.traceId ? { trace_id: sanitizePostgresText(input.traceId) } : {}),
  ...(input.sourceType
    ? { source_type: sanitizePostgresText(input.sourceType) }
    : {}),
  ...(input.sourceId
    ? { source_id: sanitizePostgresText(input.sourceId) }
    : {}),
  ...(input.threadId ? { thread_id: input.threadId } : {}),
  ...(input.threadResponseId
    ? { thread_response_id: input.threadResponseId }
    : {}),
  ...(input.askPlusSessionId
    ? { ask_plus_session_id: sanitizePostgresText(input.askPlusSessionId) }
    : {}),
  ...(input.askPlusMessageId
    ? { ask_plus_message_id: sanitizePostgresText(input.askPlusMessageId) }
    : {}),
  ...(input.inputContext !== undefined
    ? { input_context: serializePostgresJson(input.inputContext || {}) }
    : {}),
  ...(input.outputArtifacts !== undefined
    ? { output_artifacts: serializePostgresJson(input.outputArtifacts || {}) }
    : {}),
  ...(input.error !== undefined
    ? { error: serializePostgresJson(input.error) }
    : {}),
  ...(input.latencyMs !== undefined ? { latency_ms: input.latencyMs } : {}),
  ...(input.startedAt ? { started_at: input.startedAt } : {}),
  ...(input.finishedAt !== undefined ? { finished_at: input.finishedAt } : {}),
});

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const compactObject = (value: Record<string, any>) =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([, item]) => item !== undefined && item !== null && item !== '',
    ),
  );

const parseErrorPayload = (value: any) => {
  if (!value || typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const readHeader = (headers: any, key: string) =>
  headers?.[key] ||
  headers?.[key.toLowerCase()] ||
  headers?.[key.toUpperCase()];

export const normalizeAskExecutionError = (error: any) => {
  if (!error) return null;
  if (typeof error === 'string') return { message: error };

  const extensions = error.extensions || {};
  const response = error.response || extensions.response;
  const responseData = parseErrorPayload(response?.data);
  const responseDetail =
    typeof responseData === 'object' && responseData !== null
      ? responseData.detail || responseData.error || responseData.message
      : responseData;
  const other = extensions.other || responseData?.extensions?.other || {};
  const httpStatus =
    response?.status ||
    error.status ||
    error.statusCode ||
    extensions.httpStatus;
  const message =
    extensions.message ||
    responseDetail ||
    responseData?.message ||
    error.message ||
    String(error);
  const shortMessage =
    extensions.shortMessage || responseData?.shortMessage || error.shortMessage;
  const code =
    extensions.code ||
    responseData?.code ||
    responseData?.errorCode ||
    error.code ||
    (httpStatus ? `HTTP_${httpStatus}` : undefined);

  return compactObject({
    code,
    shortMessage,
    message: typeof message === 'string' ? message : JSON.stringify(message),
    service: extensions.service || other.service || responseData?.service,
    httpStatus,
    correlationId:
      other.correlationId || readHeader(response?.headers, 'x-correlation-id'),
    processTime:
      other.processTime || readHeader(response?.headers, 'x-process-time'),
    path: Array.isArray(error.path) ? error.path.join('.') : error.path,
    url: error.config?.url,
    method: error.config?.method?.toUpperCase(),
  });
};

const fromDb = (row: any) => ({
  id: row.id,
  projectId: row.project_id,
  userId: row.user_id,
  userEmail: row.user_email,
  executorType: row.executor_type,
  status: row.status,
  traceId: row.trace_id,
  sourceType: row.source_type,
  sourceId: row.source_id,
  threadId: row.thread_id,
  threadResponseId: row.thread_response_id,
  askPlusSessionId: row.ask_plus_session_id,
  askPlusMessageId: row.ask_plus_message_id,
  inputContext: parseJson(row.input_context),
  outputArtifacts: parseJson(row.output_artifacts),
  error: parseJson(row.error),
  latencyMs: row.latency_ms,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const upsertAskExecution = async (
  knex: Knex,
  input: UpsertAskExecutionInput,
) => {
  const existing = await knex('ask_execution')
    .where({ source_type: input.sourceType, source_id: input.sourceId })
    .first();

  if (existing) {
    const [updated] = await knex('ask_execution')
      .where({ id: existing.id })
      .update({
        ...toDb(input),
        updated_at: knex.fn.now(),
      })
      .returning('*');
    return fromDb(updated);
  }

  const [created] = await knex('ask_execution')
    .insert({
      ...toDb(input),
      id: input.id || newId(),
      created_at: knex.fn.now(),
      updated_at: knex.fn.now(),
    })
    .returning('*');
  return fromDb(created);
};

export const getFastAskStatus = (response: any, askingTask?: any) => {
  const taskStatus = askingTask?.detail?.status;
  const statuses = [
    taskStatus,
    response?.answerDetail?.status,
    response?.chartDetail?.status,
    response?.breakdownDetail?.status,
    response?.adjustmentTask?.status,
  ].filter(Boolean);

  if (statuses.some((status) => status === 'FAILED')) return 'FAILED';
  if (statuses.some((status) => status === 'STOPPED')) return 'CANCELLED';
  if (statuses.length && statuses.every((status) => status === 'FINISHED')) {
    return 'SUCCEEDED';
  }
  if (response?.sql && !statuses.length) return 'SUCCEEDED';
  return 'RUNNING';
};

export const reconcileStaleFastAskExecutions = async ({
  knex,
  projectId,
  threadId,
  limit = 100,
}: {
  knex: Knex;
  projectId: number;
  threadId?: number;
  limit?: number;
}) => {
  let query = knex('ask_execution as execution')
    .leftJoin(
      'thread_response as response',
      'response.id',
      'execution.thread_response_id',
    )
    .leftJoin('asking_task as task', 'task.id', 'response.asking_task_id')
    .where({
      'execution.project_id': projectId,
      'execution.executor_type': 'FAST_ASK',
      'execution.source_type': 'thread_response',
      'execution.status': 'RUNNING',
    })
    .whereNotNull('execution.thread_response_id')
    .select(
      'execution.project_id as project_id',
      'response.id as response_id',
      'response.thread_id as response_thread_id',
      'response.question as response_question',
      'response.sql as response_sql',
      'response.answer_detail as response_answer_detail',
      'response.chart_detail as response_chart_detail',
      'response.breakdown_detail as response_breakdown_detail',
      'response.adjustment as response_adjustment',
      'response.asking_task_id as response_asking_task_id',
      'task.id as task_id',
      'task.query_id as task_query_id',
      'task.question as task_question',
      'task.detail as task_detail',
    )
    .orderBy('execution.started_at', 'desc')
    .limit(Math.min(Math.max(Number(limit) || 100, 1), 500));

  if (threadId) query = query.where({ 'execution.thread_id': threadId });

  const rows = await query;
  let reconciled = 0;
  for (const row of rows) {
    if (!row.response_id) continue;
    const threadResponse = {
      id: row.response_id,
      threadId: row.response_thread_id,
      question: row.response_question,
      sql: row.response_sql,
      answerDetail: parseJson(row.response_answer_detail),
      chartDetail: parseJson(row.response_chart_detail),
      breakdownDetail: parseJson(row.response_breakdown_detail),
      adjustment: parseJson(row.response_adjustment),
      askingTaskId: row.response_asking_task_id,
    };
    const askingTask = row.task_id
      ? {
          id: row.task_id,
          queryId: row.task_query_id,
          question: row.task_question,
          detail: parseJson(row.task_detail),
        }
      : null;
    const status = getFastAskStatus(threadResponse, askingTask);
    if (status === 'RUNNING') continue;
    await upsertFastAskExecution({
      knex,
      projectId: row.project_id || projectId,
      threadResponse,
      askingTask,
    });
    reconciled += 1;
  }
  return reconciled;
};

const toStageStatus = (status?: string | null, fallback = 'PENDING') => {
  const normalized = String(status || '').toUpperCase();
  if (normalized === 'FINISHED' || normalized === 'SUCCEEDED') {
    return 'SUCCEEDED';
  }
  if (normalized === 'FAILED') return 'FAILED';
  if (normalized === 'STOPPED' || normalized === 'CANCELLED') {
    return 'CANCELLED';
  }
  if (
    [
      'NOT_STARTED',
      'UNDERSTANDING',
      'SEARCHING',
      'PREPROCESSING',
      'FETCHING',
      'FETCHING_DATA',
      'GENERATING',
      'STREAMING',
    ].includes(normalized)
  ) {
    return 'RUNNING';
  }
  return fallback;
};

const toErrorMessage = (error: any) => {
  const normalized = normalizeAskExecutionError(error);
  return normalized?.shortMessage || normalized?.message || '';
};

const buildStage = ({
  key,
  label,
  status,
  detail,
  queryId,
  error,
  meta,
}: {
  key: string;
  label: string;
  status: string;
  detail?: string;
  queryId?: string;
  error?: any;
  meta?: Record<string, any>;
}) =>
  compactObject({
    key,
    label,
    status,
    detail,
    queryId,
    error: toErrorMessage(error),
    meta,
  });

export const buildFastAskExecutionStages = ({
  threadResponse,
  askingTask,
  status,
  sqlPersistence,
  previewData,
}: {
  threadResponse: any;
  askingTask?: any;
  status: string;
  sqlPersistence?: any;
  previewData?: any;
}) => {
  const taskDetail = askingTask?.detail || {};
  const hasSql = Boolean(threadResponse.sql);
  const finalFailed = status === 'FAILED';
  const previewError = normalizeAskExecutionError(previewData?.error);
  const previewStatus = previewData?.status
    ? toStageStatus(previewData.status)
    : hasSql
      ? 'READY'
      : 'PENDING';

  return [
    buildStage({
      key: 'understand',
      label: '理解问题',
      status: toStageStatus(
        taskDetail.status,
        hasSql ? 'SUCCEEDED' : finalFailed ? 'FAILED' : 'RUNNING',
      ),
      detail: taskDetail.rephrasedQuestion || taskDetail.intentReasoning,
      queryId: askingTask?.queryId || askingTask?.id,
      error: taskDetail.error,
      meta: compactObject({
        type: askingTask?.type,
        retrievedTableCount: taskDetail.retrievedTables?.length,
      }),
    }),
    buildStage({
      key: 'sql',
      label: '生成 SQL',
      status: hasSql ? 'SUCCEEDED' : finalFailed ? 'FAILED' : 'RUNNING',
      detail: hasSql ? '已生成可执行 SQL' : '等待 SQL 生成',
      error: taskDetail.error,
    }),
    buildStage({
      key: 'preview',
      label: '预览数据',
      status: previewStatus,
      detail: previewData?.status
        ? previewData.status === 'FAILED'
          ? '预览失败'
          : '已执行数据预览'
        : hasSql
          ? 'SQL 已就绪，可触发预览'
          : '等待 SQL',
      error: previewError,
      meta: compactObject({
        rowCount: previewData?.rowCount,
        columnCount: previewData?.columnCount,
        latencyMs: previewData?.latencyMs,
        limit: previewData?.limit,
        errorCode: previewError?.code,
        errorService: previewError?.service,
        httpStatus: previewError?.httpStatus,
        correlationId: previewError?.correlationId,
        processTime: previewError?.processTime,
      }),
    }),
    buildStage({
      key: 'answer',
      label: '生成回答',
      status: toStageStatus(threadResponse.answerDetail?.status),
      detail: threadResponse.answerDetail?.content
        ? String(threadResponse.answerDetail.content).slice(0, 160)
        : undefined,
      queryId: threadResponse.answerDetail?.queryId,
      error: threadResponse.answerDetail?.error,
      meta: compactObject({
        numRowsUsedInLLM: threadResponse.answerDetail?.numRowsUsedInLLM,
      }),
    }),
    buildStage({
      key: 'chart',
      label: '生成图表',
      status: threadResponse.chartDetail
        ? toStageStatus(threadResponse.chartDetail?.status)
        : 'SKIPPED',
      detail: threadResponse.chartDetail?.description || '尚未生成图表',
      queryId: threadResponse.chartDetail?.queryId,
      error: threadResponse.chartDetail?.error,
      meta: compactObject({
        chartType: threadResponse.chartDetail?.chartType,
        adjusted: threadResponse.chartDetail?.adjustment,
      }),
    }),
    buildStage({
      key: 'knowledge',
      label: '沉淀问题与 SQL',
      status: sqlPersistence?.recommended ? 'RECOMMENDED' : 'SKIPPED',
      detail: sqlPersistence?.recommended
        ? '建议保存到问题与 SQL'
        : '当前不建议自动沉淀',
      meta: compactObject({
        reason: sqlPersistence?.reason,
        exploratory: sqlPersistence?.isExploratory,
      }),
    }),
  ];
};

export const upsertFastAskExecution = async ({
  knex,
  projectId,
  userId,
  userEmail,
  threadResponse,
  askingTask,
  extraOutputArtifacts,
}: {
  knex: Knex;
  projectId: number;
  userId?: string;
  userEmail?: string;
  threadResponse: any;
  askingTask?: any;
  extraOutputArtifacts?: Record<string, any>;
}) => {
  const status = getFastAskStatus(threadResponse, askingTask);
  const now = new Date();
  const existing = await knex('ask_execution')
    .where({
      source_type: 'thread_response',
      source_id: String(threadResponse.id),
    })
    .first();
  const previousOutputArtifacts = parseJson(existing?.output_artifacts) || {};
  const outputArtifacts = buildFastAskExecutionOutputArtifacts({
    previousOutputArtifacts,
    threadResponse,
    askingTask,
    status,
    extraOutputArtifacts,
  });

  return upsertAskExecution(knex, {
    projectId,
    userId,
    userEmail,
    executorType: 'FAST_ASK',
    sourceType: 'thread_response',
    sourceId: String(threadResponse.id),
    threadId: threadResponse.threadId,
    threadResponseId: threadResponse.id,
    status,
    traceId: askingTask?.detail?.traceId,
    inputContext: {
      question: threadResponse.question,
      sql: threadResponse.sql,
      askingTaskId: threadResponse.askingTaskId,
    },
    outputArtifacts,
    error:
      askingTask?.detail?.error ||
      threadResponse.answerDetail?.error ||
      threadResponse.chartDetail?.error ||
      null,
    finishedAt:
      status === 'SUCCEEDED' || status === 'FAILED' || status === 'CANCELLED'
        ? now
        : null,
  });
};

export const buildFastAskExecutionOutputArtifacts = ({
  previousOutputArtifacts = {},
  threadResponse,
  askingTask,
  status,
  extraOutputArtifacts,
}: {
  previousOutputArtifacts?: Record<string, any>;
  threadResponse: any;
  askingTask?: any;
  status: string;
  extraOutputArtifacts?: Record<string, any>;
}): Record<string, any> => {
  const sqlPersistence = recommendSqlPersistence({
    sql: threadResponse.sql,
    question: threadResponse.question,
    status,
  });
  const previewData =
    extraOutputArtifacts?.previewData || previousOutputArtifacts.previewData;
  const outputArtifacts = {
    ...previousOutputArtifacts,
    sql: threadResponse.sql,
    sqlPersistence,
    answerStatus: threadResponse.answerDetail?.status,
    chartStatus: threadResponse.chartDetail?.status,
    chartType: threadResponse.chartDetail?.chartType,
    retrievedTables: askingTask?.detail?.retrievedTables,
    sqlGenerationReasoning: askingTask?.detail?.sqlGenerationReasoning,
    quickAsk: askingTask?.detail?.quickAsk || previousOutputArtifacts.quickAsk,
    ...extraOutputArtifacts,
  };
  return {
    ...outputArtifacts,
    stages: buildFastAskExecutionStages({
      threadResponse,
      askingTask,
      status,
      sqlPersistence,
      previewData,
    }),
  };
};

export const listAskExecutions = async ({
  knex,
  projectId,
  limit = 20,
}: {
  knex: Knex;
  projectId?: number;
  limit?: number;
}) => {
  let query = knex('ask_execution')
    .select('*')
    .orderBy('created_at', 'desc')
    .limit(Math.min(Math.max(Number(limit) || 20, 1), 100));
  if (projectId) query = query.where({ project_id: projectId });
  const rows = await query;
  return rows.map(fromDb);
};

export type AppendAskExecutionActionInput = {
  executionId?: string;
  sourceType?: string;
  sourceId?: string;
  projectId?: number;
  action: string;
  status?: string;
  actorId?: string;
  actorEmail?: string;
  resourceType?: string;
  resourceId?: string | number;
  metadata?: Record<string, any>;
  occurredAt?: string;
};

export const buildAskExecutionActionArtifacts = (
  currentArtifacts: Record<string, any> = {},
  input: AppendAskExecutionActionInput,
) => {
  const outputArtifacts = parseJson(currentArtifacts) || {};
  const occurredAt = input.occurredAt || new Date().toISOString();
  const status = input.status || 'success';
  const actionItem = compactObject({
    action: input.action,
    status,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    resourceType: input.resourceType,
    resourceId:
      input.resourceId === undefined ? undefined : String(input.resourceId),
    occurredAt,
    metadata: input.metadata,
  });
  const actionAudit = [
    ...(Array.isArray(outputArtifacts.actionAudit)
      ? outputArtifacts.actionAudit
      : []),
    actionItem,
  ].slice(-100);

  return {
    ...outputArtifacts,
    actionAudit,
    actionSummary: {
      total: actionAudit.length,
      latestAction: input.action,
      latestStatus: status,
      updatedAt: occurredAt,
    },
  };
};

export const appendAskExecutionAction = async (
  knex: Knex,
  input: AppendAskExecutionActionInput,
) => {
  if (!input.executionId && (!input.sourceType || !input.sourceId)) {
    return null;
  }

  let query = knex('ask_execution');
  if (input.executionId) {
    query = query.where({ id: input.executionId });
  } else {
    query = query.where({
      source_type: input.sourceType,
      source_id: input.sourceId,
    });
  }
  if (input.projectId) query = query.where({ project_id: input.projectId });

  const execution = await query.first();
  if (!execution) return null;

  const outputArtifacts = parseJson(execution.output_artifacts) || {};
  const nextOutputArtifacts = buildAskExecutionActionArtifacts(
    outputArtifacts,
    input,
  );

  const [updated] = await knex('ask_execution')
    .where({ id: execution.id })
    .update({
      output_artifacts: serializePostgresJson(nextOutputArtifacts),
      updated_at: knex.fn.now(),
    })
    .returning('*');

  return fromDb(updated);
};

export const summarizeAskExecutions = (items: any[]) => {
  const total = items.length;
  const succeeded = items.filter((item) => item.status === 'SUCCEEDED').length;
  const failed = items.filter((item) => item.status === 'FAILED').length;
  const running = items.filter((item) => item.status === 'RUNNING').length;
  return {
    total,
    succeeded,
    failed,
    running,
    successRate: total ? Math.round((succeeded / total) * 100) : null,
  };
};
