type AskPlusSessionLike = {
  id?: string;
  workStatus?: string | null;
  isRunning?: boolean;
  status?: string;
  runtimeStatus?: string;
};

const activeStatuses = new Set(['RUNNING', 'PROCESSING', 'STARTED', 'QUEUED']);

export const shouldPollAskPlusSessionsSoon = (
  sessions: AskPlusSessionLike[] = [],
) =>
  sessions.some((session) => {
    if (session.isRunning) return true;
    const values = [
      session.workStatus,
      session.status,
      session.runtimeStatus,
    ].map((value) => String(value || '').toUpperCase());
    return values.some((value) => activeStatuses.has(value));
  });
