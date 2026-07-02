type SessionLike = {
  id: string;
  [key: string]: any;
};

type ExecutionLike = {
  ask_plus_session_id?: string | null;
  status?: string | null;
};

type ProcessingMessageLike = {
  session_id?: string | null;
};

const activeWorkStatus = (status?: string | null) => {
  const normalized = String(status || '').toUpperCase();
  if (normalized === 'QUEUED') return 'QUEUED';
  if (normalized === 'RUNNING') return 'RUNNING';
  return null;
};

export const mergeAskPlusSessionWorkState = (
  sessions: SessionLike[] = [],
  executions: ExecutionLike[] = [],
  processingMessages: ProcessingMessageLike[] = [],
) => {
  const latestExecutionBySessionId = new Map<string, ExecutionLike>();
  executions.forEach((execution) => {
    const sessionId = String(execution.ask_plus_session_id || '');
    if (!sessionId || latestExecutionBySessionId.has(sessionId)) return;
    latestExecutionBySessionId.set(sessionId, execution);
  });

  const processingSessionIds = new Set(
    processingMessages
      .map((message) => String(message.session_id || ''))
      .filter(Boolean),
  );

  return sessions.map((session) => {
    const latestExecution = latestExecutionBySessionId.get(String(session.id));
    const hasProcessingMessage = processingSessionIds.has(String(session.id));
    const executionStatus = latestExecution?.status || null;
    const workStatus =
      activeWorkStatus(executionStatus) ||
      (hasProcessingMessage ? 'RUNNING' : null);

    return {
      ...session,
      executionStatus,
      hasProcessingMessage,
      workStatus,
    };
  });
};
