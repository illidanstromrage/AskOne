export const ASK_PLUS_PENDING_INITIAL_PREFIX = 'askPlus:pendingInitial:';
export const ASK_PLUS_PROMPT_DRAFT_PREFIX = 'askPlus:promptDraft:';

export const buildAskPlusPendingInitialKey = (sessionId: string) =>
  `${ASK_PLUS_PENDING_INITIAL_PREFIX}${sessionId}`;

export const buildAskPlusPromptDraftKey = (scope: string) =>
  `${ASK_PLUS_PROMPT_DRAFT_PREFIX}${scope}`;

export const stripAskPlusAttachmentContent = (attachments: any[] = []) =>
  (Array.isArray(attachments) ? attachments : []).map((attachment) => {
    const { contentBase64, ...rest } = attachment || {};
    return rest;
  });

export const buildAskPlusPendingInitialPayload = ({
  content,
  attachments = [],
  pptEngine,
}: {
  content: string;
  attachments?: any[];
  pptEngine?: string;
}) => ({
  content,
  attachments: stripAskPlusAttachmentContent(attachments),
  pptEngine,
});

export const buildAskPlusPendingInitialEntry = ({
  sessionId,
  content,
  attachments = [],
  pptEngine,
}: {
  sessionId: string;
  content: string;
  attachments?: any[];
  pptEngine?: string;
}) => ({
  key: buildAskPlusPendingInitialKey(sessionId),
  value: JSON.stringify(
    buildAskPlusPendingInitialPayload({
      content,
      attachments,
      pptEngine,
    }),
  ),
});

type PendingInitialPayload = {
  content: string;
  attachments?: any[];
  pptEngine?: string;
};

const readMemoryStore = () => {
  if (typeof window === 'undefined') return null;
  const target = window as any;
  target.__askPlusPendingInitialStore ||= {};
  return target.__askPlusPendingInitialStore as Record<
    string,
    PendingInitialPayload
  >;
};

export const stashAskPlusPendingInitial = ({
  sessionId,
  content,
  attachments = [],
  pptEngine,
}: {
  sessionId: string;
  content: string;
  attachments?: any[];
  pptEngine?: string;
}) => {
  const store = readMemoryStore();
  if (!store) return;
  store[sessionId] = { content, attachments, pptEngine };
  try {
    const entry = buildAskPlusPendingInitialEntry({
      sessionId,
      content,
      attachments,
      pptEngine,
    });
    window.sessionStorage.setItem(entry.key, entry.value);
  } catch {
    // Keep the in-memory handoff even if browser storage is unavailable.
  }
};

export const takeAskPlusPendingInitial = (
  sessionId: string,
): PendingInitialPayload | null => {
  const storageKey = buildAskPlusPendingInitialKey(sessionId);
  const store = readMemoryStore();
  const memoryPayload = store?.[sessionId] || null;
  if (store) delete store[sessionId];
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(storageKey);
  window.sessionStorage.removeItem(storageKey);
  if (memoryPayload) return memoryPayload;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};
