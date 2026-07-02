export const ACTIVE_ASK_THREAD_STORAGE_KEY = 'askone:last-active-ask-thread';
export const ACTIVE_ASK_THREAD_TTL_MS = 2 * 60 * 60 * 1000;

type ReadActiveAskThreadInput = {
  isReady: boolean;
  query?: Record<string, any>;
  storageValue?: string | null;
  now?: number;
  ttlMs?: number;
};

export const readRestorableActiveAskThreadId = ({
  isReady,
  query = {},
  storageValue,
  now = Date.now(),
  ttlMs = ACTIVE_ASK_THREAD_TTL_MS,
}: ReadActiveAskThreadInput) => {
  if (!isReady || query.new) return null;
  const saved = JSON.parse(storageValue || '{}');
  const threadId = Number(saved.threadId);
  const updatedAt = Number(saved.updatedAt);
  const stillFresh = Number.isFinite(updatedAt) && now - updatedAt < ttlMs;
  return saved.active && Number.isFinite(threadId) && stillFresh
    ? threadId
    : null;
};
