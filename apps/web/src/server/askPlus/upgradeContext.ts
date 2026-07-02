import { Knex } from 'knex';

const limitText = (value: any, maxLength: number) =>
  String(value || '')
    .trim()
    .slice(0, maxLength);

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const normalizeTextArray = (value: any, maxItems: number, maxLength: number) =>
  (Array.isArray(value) ? value : [])
    .map((item) => limitText(item, maxLength))
    .filter(Boolean)
    .slice(-maxItems);

const normalizeExecution = (value: any) => {
  if (!value || typeof value !== 'object') return null;
  return {
    id: limitText(value.id, 80),
    status: limitText(value.status, 80),
    traceId: limitText(value.traceId || value.trace_id, 120),
    latencyMs: Number(value.latencyMs ?? value.latency_ms ?? 0) || null,
    sqlPersistence:
      value.sqlPersistence ||
      value.outputArtifacts?.sqlPersistence ||
      value.output_artifacts?.sqlPersistence ||
      null,
  };
};

const normalizeLatestResponse = (value: any) => {
  if (!value || typeof value !== 'object') return null;
  return {
    responseId: value.responseId,
    question: limitText(value.question, 1000),
    rephrasedQuestion: limitText(value.rephrasedQuestion, 1000),
    sql: limitText(value.sql, 8000),
    askingStatus: limitText(value.askingStatus, 80),
    answerStatus: limitText(value.answerStatus, 80),
    answerPreview: limitText(value.answerPreview, 1600),
    chartStatus: limitText(value.chartStatus, 80),
    chartType: limitText(value.chartType, 80),
    chartSchema:
      value.chartSchema && typeof value.chartSchema === 'object'
        ? value.chartSchema
        : null,
    retrievedTables: normalizeTextArray(value.retrievedTables, 20, 120),
    sqlGenerationReasoning: limitText(value.sqlGenerationReasoning, 2400),
    error: limitText(value.error, 800),
    execution: normalizeExecution(value.execution),
  };
};

const normalizeConversationTurns = (value: any) =>
  (Array.isArray(value) ? value : [])
    .map((item) => ({
      responseId: item?.responseId,
      question: limitText(item?.question, 1000),
      sql: limitText(item?.sql, 8000),
      answerPreview: limitText(item?.answerPreview, 1600),
      chartType: limitText(item?.chartType, 80),
      status: limitText(item?.status, 80),
      executionStatus: limitText(item?.executionStatus, 80),
    }))
    .filter((item) => item.question || item.sql || item.answerPreview)
    .slice(-6);

const compactObject = (value: Record<string, any>) =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([, item]) =>
        item !== undefined &&
        item !== null &&
        item !== '' &&
        (!Array.isArray(item) || item.length > 0),
    ),
  );

export const normalizeSeedContext = (value: any) => {
  if (!value || typeof value !== 'object') return null;
  const summary = limitText(value.summary || value.sourceThreadTitle, 2000);
  const question = limitText(value.question, 1000);
  const sql = limitText(value.sql, 8000);
  const notes = limitText(value.notes, 3000);
  const historyQuestions = normalizeTextArray(value.historyQuestions, 8, 1000);
  const latestResponse = normalizeLatestResponse(value.latestResponse);
  const conversationTurns = normalizeConversationTurns(value.conversationTurns);
  if (
    !summary &&
    !question &&
    !sql &&
    !notes &&
    !historyQuestions.length &&
    !conversationTurns.length &&
    !latestResponse
  ) {
    return null;
  }
  return {
    source: 'fast_ask',
    schemaVersion: Number(value.schemaVersion) || 2,
    sourceThreadId: value.sourceThreadId,
    sourceThreadTitle: limitText(value.sourceThreadTitle || summary, 2000),
    summary,
    question,
    sql,
    notes,
    historyQuestions,
    conversationTurns,
    latestResponse,
    generatedAt: limitText(value.generatedAt || new Date().toISOString(), 80),
  };
};

export const formatSeedMessageContent = (context: any) => {
  const title = context.sourceThreadTitle || context.summary || '通用问数会话';
  const latestQuestion =
    context.latestResponse?.question || context.question || '继续分析';
  return [
    `从通用问数「${title}」升级到分析助手。`,
    `最近问题：${latestQuestion}`,
    context.conversationTurns?.length
      ? `已复制最近 ${context.conversationTurns.length} 轮问答上下文。`
      : '',
    context.latestResponse?.execution?.traceId
      ? `来源 Trace：${context.latestResponse.execution.traceId}`
      : '',
    '请基于下方升级上下文继续多轮分析；如需重新校验字段或口径，请使用项目 MCP 工具。',
  ]
    .filter(Boolean)
    .join('\n');
};

export const formatUpgradeContext = (context: any) => {
  const latest = context.latestResponse || {};
  return [
    '请作为分析助手延续通用问数结果。以下是结构化上下文，仅使用其中和当前问题相关的信息；如字段、口径或 SQL 存疑，请重新通过项目 MCP 校验。',
    context.summary ? `会话主题：${context.summary}` : '',
    context.sourceThreadId ? `来源通用问数会话：${context.sourceThreadId}` : '',
    context.historyQuestions?.length
      ? `历史问题：\n${context.historyQuestions
          .map((item: string, index: number) => `${index + 1}. ${item}`)
          .join('\n')}`
      : '',
    context.conversationTurns?.length
      ? `最近问答摘要：\n${context.conversationTurns
          .map((item: any, index: number) =>
            [
              `${index + 1}. 问题：${item.question || '-'}`,
              item.status ? `状态：${item.status}` : '',
              item.executionStatus ? `执行记录：${item.executionStatus}` : '',
              item.chartType ? `图表：${item.chartType}` : '',
              item.answerPreview ? `回答摘要：${item.answerPreview}` : '',
              item.sql ? `SQL：\n${item.sql}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
          )
          .join('\n\n')}`
      : '',
    latest.question ? `最近问题：${latest.question}` : '',
    latest.rephrasedQuestion ? `重写问题：${latest.rephrasedQuestion}` : '',
    latest.retrievedTables?.length
      ? `命中数据模型/表：${latest.retrievedTables.join(', ')}`
      : '',
    latest.execution
      ? `执行记录：状态=${latest.execution.status || '-'}，Trace=${
          latest.execution.traceId || '-'
        }，耗时=${
          latest.execution.latencyMs ? `${latest.execution.latencyMs}ms` : '-'
        }`
      : '',
    latest.askingStatus ||
    latest.answerStatus ||
    latest.chartStatus ||
    latest.chartType
      ? `执行状态：问数=${latest.askingStatus || '-'}，文字=${
          latest.answerStatus || '-'
        }，图表=${latest.chartStatus || '-'}，图表类型=${
          latest.chartType || '-'
        }`
      : '',
    latest.error ? `已知错误：${latest.error}` : '',
    latest.answerPreview ? `已有回答摘要：${latest.answerPreview}` : '',
    latest.chartSchema
      ? `已有图表 Schema：\n${JSON.stringify(latest.chartSchema).slice(0, 4000)}`
      : '',
    latest.sqlGenerationReasoning
      ? `SQL 生成依据：${latest.sqlGenerationReasoning}`
      : '',
    latest.sql || context.sql
      ? `已生成 SQL：\n${latest.sql || context.sql}`
      : '',
    context.notes ? `补充信息：${context.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
};

export const formatUpgradeResultMessageContent = (context: any) => {
  const latest = context?.latestResponse || {};
  const question = latest.question || context?.question || '继续分析';
  return [
    `已承接通用问数的最新结果：${question}`,
    latest.answerPreview ? `回答摘要：${latest.answerPreview}` : '',
    latest.sql
      ? 'SQL 已同步到下方结果区，可继续重新预览、调整、保存为知识库样例、保存视图或固定到看板。'
      : '',
    latest.chartSchema ? '图表配置也已同步，可在拿到预览数据后继续编辑。' : '',
  ]
    .filter(Boolean)
    .join('\n');
};

export const buildUpgradeResultMessageArtifacts = (context: any) => {
  if (!context || context.source !== 'fast_ask') return null;
  const latest = context.latestResponse || {};
  const sql = limitText(latest.sql || context.sql, 8000);
  const question = limitText(latest.question || context.question, 1000);
  const answerPreview = limitText(latest.answerPreview, 1600);
  const chartSchema =
    latest.chartSchema && typeof latest.chartSchema === 'object'
      ? latest.chartSchema
      : null;
  if (!sql && !question && !answerPreview && !chartSchema) return null;
  return compactObject({
    copiedFromFastAskResult: true,
    source: 'fast_ask',
    sourceThreadId: context.sourceThreadId,
    sourceThreadTitle: limitText(context.sourceThreadTitle, 2000),
    sourceThreadResponseId: latest.responseId,
    question,
    sql,
    answerPreview,
    chartSchema,
    chartType: limitText(latest.chartType, 80),
    status:
      latest.execution?.status ||
      latest.status ||
      latest.answerStatus ||
      latest.chartStatus,
    executionId: latest.execution?.id,
    traceId: latest.execution?.traceId,
    copiedAt: new Date().toISOString(),
  });
};

export const summarizeUpgradeOrigin = (context: any) => {
  if (!context || context.source !== 'fast_ask') return null;
  const latest = context.latestResponse || {};
  return {
    source: 'fast_ask',
    sourceThreadId: context.sourceThreadId || null,
    sourceThreadTitle: limitText(context.sourceThreadTitle, 200),
    latestResponseId: latest.responseId || null,
    latestQuestion: limitText(latest.question || context.question, 300),
    copiedTurnCount: Array.isArray(context.conversationTurns)
      ? context.conversationTurns.length
      : 0,
    generatedAt: context.generatedAt || null,
    executionId: latest.execution?.id || null,
    traceId: latest.execution?.traceId || null,
  };
};

export const summarizeUpgradeOriginFromArtifacts = (artifacts: any) =>
  summarizeUpgradeOrigin(parseJson(artifacts)?.upgradeContext);

const getErrorSummary = (value: any) =>
  limitText(value?.shortMessage || value?.message || value?.code || '', 800);

const getResponseStatus = (input: {
  askingTask?: any;
  answerDetail?: any;
  chartDetail?: any;
  breakdownDetail?: any;
  execution?: any;
}) =>
  input.execution?.status ||
  input.answerDetail?.status ||
  input.chartDetail?.status ||
  input.askingTask?.detail?.status ||
  input.breakdownDetail?.status ||
  '';

const buildResponseTurn = ({
  response,
  askingTask,
  execution,
}: {
  response: any;
  askingTask?: any;
  execution?: any;
}) => {
  const answerDetail = parseJson(response.answer_detail);
  const chartDetail = parseJson(response.chart_detail);
  const adjustment = parseJson(response.adjustment);
  const outputArtifacts = parseJson(execution?.output_artifacts);
  const taskDetail = parseJson(askingTask?.detail);
  return {
    responseId: response.id,
    question: limitText(response.question, 1000),
    sql: limitText(response.sql || adjustment?.payload?.sql, 8000),
    answerPreview: limitText(answerDetail?.content, 1600),
    chartType: chartDetail?.chartType || '',
    status: getResponseStatus({
      askingTask: { detail: taskDetail },
      answerDetail,
      chartDetail,
      breakdownDetail: parseJson(response.breakdown_detail),
      execution,
    }),
    executionStatus: execution?.status || '',
    askingStatus: taskDetail?.status || '',
    answerStatus: answerDetail?.status || '',
    chartStatus: chartDetail?.status || '',
    chartSchema: chartDetail?.chartSchema || null,
    retrievedTables:
      taskDetail?.retrievedTables || outputArtifacts?.retrievedTables || [],
    sqlGenerationReasoning:
      taskDetail?.sqlGenerationReasoning ||
      outputArtifacts?.sqlGenerationReasoning ||
      '',
    error:
      getErrorSummary(taskDetail?.error) ||
      getErrorSummary(answerDetail?.error) ||
      getErrorSummary(chartDetail?.error) ||
      getErrorSummary(parseJson(response.breakdown_detail)?.error),
    execution: execution
      ? normalizeExecution({
          ...execution,
          outputArtifacts,
        })
      : null,
  };
};

export const buildFastAskUpgradeContext = async ({
  knex,
  projectId,
  sourceThreadId,
  seedContext,
}: {
  knex: Knex;
  projectId: number;
  sourceThreadId?: number;
  seedContext?: any;
}) => {
  const clientContext = normalizeSeedContext(seedContext);
  if (!sourceThreadId) return clientContext;

  const thread = await knex('thread')
    .where({ id: sourceThreadId, project_id: projectId })
    .first();
  if (!thread) return clientContext;

  const responses = await knex('thread_response')
    .where({ thread_id: sourceThreadId })
    .orderBy('created_at', 'asc');
  if (!responses.length) {
    return normalizeSeedContext({
      ...clientContext,
      sourceThreadId,
      sourceThreadTitle:
        thread.summary ||
        clientContext?.sourceThreadTitle ||
        `通用问数 ${sourceThreadId}`,
      summary:
        thread.summary ||
        clientContext?.summary ||
        `通用问数 ${sourceThreadId}`,
    });
  }

  const askingTaskIds = responses
    .map((response: any) => response.asking_task_id)
    .filter(Boolean);
  const tasks = askingTaskIds.length
    ? await knex('asking_task').whereIn('id', askingTaskIds)
    : [];
  const taskById = new Map(tasks.map((task: any) => [task.id, task]));
  const executions = await knex('ask_execution')
    .where({
      thread_id: sourceThreadId,
      executor_type: 'FAST_ASK',
      project_id: projectId,
    })
    .orderBy('created_at', 'desc');
  const executionByResponseId = new Map(
    executions
      .filter((execution: any) => execution.thread_response_id)
      .map((execution: any) => [execution.thread_response_id, execution]),
  );
  const turns = responses.map((response: any) =>
    buildResponseTurn({
      response,
      askingTask: taskById.get(response.asking_task_id),
      execution: executionByResponseId.get(response.id),
    }),
  );
  const latest = turns[turns.length - 1];
  const title =
    thread.summary ||
    responses[0]?.question ||
    clientContext?.sourceThreadTitle ||
    `通用问数 ${sourceThreadId}`;

  return normalizeSeedContext({
    ...clientContext,
    schemaVersion: 2,
    source: 'fast_ask',
    sourceThreadId,
    sourceThreadTitle: title,
    summary: title,
    historyQuestions: responses
      .map((response: any) => response.question)
      .filter(Boolean)
      .slice(-8),
    conversationTurns: turns,
    latestResponse: latest,
    question: latest?.question || clientContext?.question,
    sql: latest?.sql || clientContext?.sql,
    notes: [
      clientContext?.notes,
      latest?.retrievedTables?.length
        ? `命中表：${latest.retrievedTables.join(', ')}`
        : '',
      latest?.sqlGenerationReasoning
        ? `SQL 推理摘要：${limitText(latest.sqlGenerationReasoning, 1600)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
  });
};
