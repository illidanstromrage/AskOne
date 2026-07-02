import { Knex } from 'knex';

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const compactText = (value: any, limit = 240) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}...`;
};

const toIso = (value: any) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const uniqueSorted = (items: string[]) =>
  [...new Set(items.filter(Boolean))].sort();

const artifactKindsForMessage = (items: any[]) =>
  uniqueSorted(items.map((artifact) => String(artifact.kind || 'artifact')));

export const buildRuntimeCorrelation = ({
  sessions = [],
  messages = [],
  executions = [],
  toolLogs = [],
  artifacts = [],
}: {
  sessions?: any[];
  messages?: any[];
  executions?: any[];
  toolLogs?: any[];
  artifacts?: any[];
} = {}) => {
  const executionsByMessage = new Map(
    executions.map((item) => [item.ask_plus_message_id, item]),
  );
  const toolLogsByExecution = toolLogs.reduce((record: any, item: any) => {
    record[item.execution_id] = record[item.execution_id] || [];
    record[item.execution_id].push(item);
    return record;
  }, {});
  const artifactsByMessage = artifacts.reduce((record: any, item: any) => {
    record[item.message_id] = record[item.message_id] || [];
    record[item.message_id].push(item);
    return record;
  }, {});

  const steps = messages
    .filter((message) => message.role === 'assistant')
    .map((message) => {
      const messageArtifacts = parseJson(message.artifacts);
      const execution = executionsByMessage.get(message.id);
      const inputContext = parseJson(execution?.input_context);
      const outputArtifacts = parseJson(execution?.output_artifacts);
      const error = parseJson(execution?.error);
      const logs = execution ? toolLogsByExecution[execution.id] || [] : [];
      const storedArtifacts = artifactsByMessage[message.id] || [];
      const artifactKinds = artifactKindsForMessage(storedArtifacts);
      const toolCallCount =
        logs.length ||
        messageArtifacts.toolCalls?.length ||
        outputArtifacts.toolCallCount ||
        0;
      const artifactCount =
        storedArtifacts.length ||
        messageArtifacts.artifacts?.length ||
        outputArtifacts.artifactCount ||
        0;
      return {
        messageId: message.id,
        sessionId: message.session_id,
        executionId: execution?.id || messageArtifacts.executionId || null,
        status:
          execution?.status ||
          messageArtifacts.status ||
          (messageArtifacts.processing ? 'RUNNING' : 'UNKNOWN'),
        question: compactText(
          messageArtifacts.question || inputContext.question || '',
          180,
        ),
        answer: compactText(message.content, 220),
        startedAt: toIso(
          execution?.started_at ||
            messageArtifacts.startedAt ||
            message.created_at,
        ),
        finishedAt: toIso(execution?.finished_at),
        updatedAt: toIso(message.updated_at || message.created_at),
        latencyMs: execution?.latency_ms || null,
        runtimeKey:
          inputContext.runtimeKey ||
          outputArtifacts.runtimeKey ||
          messageArtifacts.trace?.runtimeKey ||
          null,
        toolCallCount,
        failedToolCallCount: logs.filter(
          (item: any) => item.status === 'FAILED',
        ).length,
        artifactCount,
        artifactKinds,
        error: compactText(
          error?.message ||
            messageArtifacts.error ||
            outputArtifacts.error ||
            '',
          240,
        ),
      };
    })
    .sort(
      (a, b) =>
        new Date(b.updatedAt || b.startedAt || 0).getTime() -
        new Date(a.updatedAt || a.startedAt || 0).getTime(),
    );

  const timeline = [
    ...messages.map((message) => ({
      type: message.role === 'user' ? 'user_prompt' : 'assistant_message',
      at: toIso(message.created_at),
      status: message.role,
      label: message.role === 'user' ? '用户提问' : '助手消息',
      message: compactText(message.content, 220),
      messageId: message.id,
    })),
    ...toolLogs.map((log) => ({
      type: 'tool_call',
      at: toIso(log.created_at),
      status: log.status,
      label: log.tool_name || log.tool_id,
      message: compactText(parseJson(log.error)?.message || log.tool_id, 220),
      executionId: log.execution_id,
    })),
    ...artifacts.map((artifact) => ({
      type: 'artifact',
      at: toIso(artifact.created_at),
      status: artifact.status || 'READY',
      label: artifact.filename || artifact.kind || 'artifact',
      message: compactText(
        `${artifact.kind || 'artifact'} · ${artifact.mime_type || ''}`,
      ),
      messageId: artifact.message_id,
    })),
  ]
    .filter((item) => item.at)
    .sort(
      (a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime(),
    )
    .slice(0, 80);

  const totals = {
    sessionCount: sessions.length,
    messageCount: messages.length,
    executionCount: executions.length,
    runningExecutionCount: executions.filter(
      (item) => item.status === 'RUNNING',
    ).length,
    failedExecutionCount: executions.filter((item) => item.status === 'FAILED')
      .length,
    toolCallCount: toolLogs.length,
    failedToolCallCount: toolLogs.filter((item) => item.status === 'FAILED')
      .length,
    artifactCount: artifacts.length,
    artifactKinds: uniqueSorted(
      artifacts.map((artifact) => String(artifact.kind || 'artifact')),
    ),
  };

  return {
    totals,
    latestStep: steps[0] || null,
    steps: steps.slice(0, 20),
    timeline,
  };
};

export const readAskPlusRuntimeCorrelation = async ({
  knex,
  sessionId,
  runtimeKey,
  projectId,
}: {
  knex: Knex;
  sessionId?: string;
  runtimeKey?: string;
  projectId?: number;
}) => {
  const sessions = await knex('ask_plus_session')
    .modify((query) => {
      if (sessionId) query.where({ id: sessionId });
      if (!sessionId && runtimeKey)
        query.where({ goose_runtime_key: runtimeKey });
      if (projectId) query.where({ project_id: projectId });
    })
    .orderBy('updated_at', 'desc')
    .limit(10);
  const sessionIds = sessions.map((item: any) => item.id).filter(Boolean);
  if (!sessionIds.length) {
    return buildRuntimeCorrelation();
  }

  const messages = await knex('ask_plus_message')
    .whereIn('session_id', sessionIds)
    .orderBy('created_at', 'desc')
    .limit(80);
  const messageIds = messages.map((item: any) => item.id).filter(Boolean);
  const executions = messageIds.length
    ? await knex('ask_execution')
        .whereIn('ask_plus_message_id', messageIds)
        .orderBy('created_at', 'desc')
    : [];
  const executionIds = executions.map((item: any) => item.id).filter(Boolean);
  const [toolLogs, artifacts] = await Promise.all([
    executionIds.length
      ? knex('tool_execution_log')
          .whereIn('execution_id', executionIds)
          .orderBy('created_at', 'desc')
          .limit(200)
      : [],
    messageIds.length
      ? knex('artifact')
          .whereIn('message_id', messageIds)
          .orderBy('created_at', 'desc')
          .limit(200)
      : [],
  ]);

  return buildRuntimeCorrelation({
    sessions,
    messages,
    executions,
    toolLogs,
    artifacts,
  });
};
