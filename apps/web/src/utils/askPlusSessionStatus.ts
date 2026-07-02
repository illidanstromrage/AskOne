export type AskPlusSessionStatusLike = {
  status?: string | null;
  runtime_status?: string | null;
  executionStatus?: string | null;
  workStatus?: string | null;
  hasProcessingMessage?: boolean | null;
  isRunning?: boolean | null;
};

const TERMINAL_SESSION_STATUSES = new Set([
  'CLOSED',
  'FAILED',
  'RECYCLED',
  'DELETED',
]);

const TERMINAL_RUNTIME_STATUSES = new Set([
  'FAILED',
  'ERROR',
  'IDLE_RECYCLED',
  'USER_CLOSED',
  'USER_STOPPED',
  'STOPPED',
  'EXITED',
]);

const TERMINAL_EXECUTION_STATUSES = new Set([
  'FAILED',
  'SUCCEEDED',
  'FINISHED',
  'CANCELLED',
]);

export const isAskPlusSessionRunning = (
  session: AskPlusSessionStatusLike = {},
) => {
  return getAskPlusSessionWorkStatus(session) === 'RUNNING';
};

export const getAskPlusSessionWorkStatus = (
  session: AskPlusSessionStatusLike = {},
) => {
  const status = String(session.status || '').toUpperCase();
  const runtimeStatus = String(session.runtime_status || '').toUpperCase();
  const executionStatus = String(
    session.workStatus || session.executionStatus || '',
  ).toUpperCase();

  if (
    TERMINAL_SESSION_STATUSES.has(status) ||
    TERMINAL_RUNTIME_STATUSES.has(runtimeStatus) ||
    TERMINAL_EXECUTION_STATUSES.has(executionStatus)
  ) {
    return null;
  }
  if (executionStatus === 'QUEUED') {
    return 'QUEUED';
  }
  if (session.isRunning || executionStatus === 'RUNNING') {
    return 'RUNNING';
  }
  if (session.hasProcessingMessage) return 'RUNNING';

  // Runtime status means the project container is available. It is not enough
  // to show the conversation-level spinner.
  return null;
};
