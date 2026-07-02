import type { Knex } from 'knex';
import { serializePostgresJson } from '@/server/postgresSafe';

export const DEFAULT_ASK_PLUS_RUNNING_STALE_MS = 15 * 60 * 1000;

export const runningMessagePredicate =
  "(artifacts->>'status' = ? OR artifacts->>'processing' = ?)";

export const resolveAskPlusRunningStaleMs = () =>
  Number(
    process.env.ASK_PLUS_RUNNING_STALE_MS || DEFAULT_ASK_PLUS_RUNNING_STALE_MS,
  );

export const buildAskPlusStaleError = () => ({
  message: '运行中的 Ask+ 任务已超时或服务已重启，请重新提交。',
  reason: 'stale_running_recovered',
});

const parseArtifacts = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

export const buildAskPlusStaleCutoff = (
  runningStaleMs = resolveAskPlusRunningStaleMs(),
) => new Date(Date.now() - runningStaleMs);

type RecoverStaleAskPlusWorkInput = {
  knex: Knex;
  sessionId?: string;
  userEmail?: string;
  projectId?: number;
  runningStaleMs?: number;
};

export const collectStaleAskPlusMessageIds = ({
  executions = [],
  runningMessages = [],
  cutoff,
}: {
  executions?: any[];
  runningMessages?: any[];
  cutoff: Date;
}) => {
  const staleMessageIds = new Set<string>(
    executions
      .map((item: any) => item.ask_plus_message_id)
      .filter(Boolean)
      .map(String),
  );
  runningMessages.forEach((message: any) => {
    const artifacts = parseArtifacts(message.artifacts);
    const startedAt = new Date(
      artifacts.startedAt || message.created_at || Date.now(),
    );
    if (startedAt < cutoff) staleMessageIds.add(String(message.id));
  });
  return staleMessageIds;
};

const isRunningExecutionRow = (execution: any) =>
  String(execution?.status || '').toUpperCase() === 'RUNNING';

const isRunningMessageRow = (message: any) => {
  const artifacts = parseArtifacts(message?.artifacts);
  return (
    String(artifacts?.status || '').toUpperCase() === 'RUNNING' ||
    artifacts?.processing === true ||
    String(artifacts?.processing || '').toLowerCase() === 'true'
  );
};

export const hasActiveAskPlusWorkRows = ({
  executions = [],
  runningMessages = [],
}: {
  executions?: any[];
  runningMessages?: any[];
}) =>
  executions.some(isRunningExecutionRow) ||
  runningMessages.some(isRunningMessageRow);

export const hasActiveAskPlusWork = async ({
  knex,
  sessionId,
  userEmail,
  projectId,
}: Omit<RecoverStaleAskPlusWorkInput, 'runningStaleMs'>) => {
  let executionQuery = knex('ask_execution as execution')
    .leftJoin(
      'ask_plus_session as session',
      'session.id',
      'execution.ask_plus_session_id',
    )
    .where('execution.executor_type', 'ANALYST')
    .where('execution.status', 'RUNNING')
    .select('execution.id', 'execution.status')
    .limit(1);

  let messageQuery = knex('ask_plus_message as message')
    .leftJoin('ask_plus_session as session', 'session.id', 'message.session_id')
    .where('message.role', 'assistant')
    .whereRaw(runningMessagePredicate, ['RUNNING', 'true'])
    .select('message.id', 'message.artifacts')
    .limit(1);

  if (sessionId) {
    executionQuery = executionQuery.where(
      'execution.ask_plus_session_id',
      sessionId,
    );
    messageQuery = messageQuery.where('message.session_id', sessionId);
  }
  if (userEmail) {
    executionQuery = executionQuery.where('session.user_email', userEmail);
    messageQuery = messageQuery.where('session.user_email', userEmail);
  }
  if (projectId) {
    executionQuery = executionQuery.where('session.project_id', projectId);
    messageQuery = messageQuery.where('session.project_id', projectId);
  }

  const [executions, runningMessages] = await Promise.all([
    executionQuery,
    messageQuery,
  ]);

  return hasActiveAskPlusWorkRows({ executions, runningMessages });
};

export const recoverStaleAskPlusWork = async ({
  knex,
  sessionId,
  userEmail,
  projectId,
  runningStaleMs = resolveAskPlusRunningStaleMs(),
}: RecoverStaleAskPlusWorkInput) => {
  const cutoff = buildAskPlusStaleCutoff(runningStaleMs);
  let executionQuery = knex('ask_execution as execution')
    .leftJoin(
      'ask_plus_session as session',
      'session.id',
      'execution.ask_plus_session_id',
    )
    .where('execution.executor_type', 'ANALYST')
    .where('execution.status', 'RUNNING')
    .where('execution.started_at', '<', cutoff)
    .select(
      'execution.id',
      'execution.ask_plus_session_id',
      'execution.ask_plus_message_id',
      'execution.started_at',
    );

  let messageQuery = knex('ask_plus_message as message')
    .leftJoin('ask_plus_session as session', 'session.id', 'message.session_id')
    .where('message.role', 'assistant')
    .whereRaw(runningMessagePredicate, ['RUNNING', 'true'])
    .select(
      'message.id',
      'message.session_id',
      'message.artifacts',
      'message.created_at',
    );

  if (sessionId) {
    executionQuery = executionQuery.where(
      'execution.ask_plus_session_id',
      sessionId,
    );
    messageQuery = messageQuery.where('message.session_id', sessionId);
  }
  if (userEmail) {
    executionQuery = executionQuery.where('session.user_email', userEmail);
    messageQuery = messageQuery.where('session.user_email', userEmail);
  }
  if (projectId) {
    executionQuery = executionQuery.where('session.project_id', projectId);
    messageQuery = messageQuery.where('session.project_id', projectId);
  }

  const executions = await executionQuery;

  if (executions.length) {
    await knex('ask_execution')
      .whereIn(
        'id',
        executions.map((item: any) => item.id),
      )
      .update({
        status: 'FAILED',
        error: serializePostgresJson(buildAskPlusStaleError()),
        finished_at: knex.fn.now(),
        updated_at: knex.fn.now(),
      });
  }

  const runningMessages = await messageQuery;
  const staleMessageIds = collectStaleAskPlusMessageIds({
    executions,
    runningMessages,
    cutoff,
  });

  await Promise.all(
    [...staleMessageIds].map(async (messageId) => {
      const message = runningMessages.find(
        (item: any) => item.id === messageId,
      );
      const artifacts = parseArtifacts(message?.artifacts);
      await knex('ask_plus_message')
        .where({ id: messageId, role: 'assistant' })
        .update({
          content:
            '分析助手执行已恢复：上次任务因服务重启或超时被标记失败，请重新提交。',
          artifacts: {
            ...artifacts,
            processing: false,
            status: 'FAILED',
            error: buildAskPlusStaleError().message,
            recoveredAt: new Date().toISOString(),
          },
          updated_at: knex.fn.now(),
        });
    }),
  );

  return {
    recoveredExecutions: executions.length,
    recoveredMessages: staleMessageIds.size,
  };
};
