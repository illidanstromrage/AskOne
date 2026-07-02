export type QuickAskModelContext = {
  id?: number | string | null;
  referenceName?: string | null;
  sourceTableName?: string | null;
  displayName?: string | null;
  description?: string | null;
};

export type QuickAskModeContext = {
  quickAsk?: {
    selectedModel?: QuickAskModelContext | null;
  };
};

export const buildQuickAskMode = (
  selectedModel?: QuickAskModelContext | null,
) => {
  if (!selectedModel) return undefined;
  return JSON.stringify({
    quickAsk: {
      selectedModel: selectedModel
        ? {
            id: selectedModel.id,
            referenceName: selectedModel.referenceName,
            sourceTableName: selectedModel.sourceTableName,
            displayName: selectedModel.displayName,
            description: selectedModel.description,
          }
        : null,
    },
  });
};

export const parseQuickAskMode = (
  mode?: string | null,
): QuickAskModeContext => {
  if (!mode || typeof mode !== 'string') return {};
  try {
    const parsed = JSON.parse(mode);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as QuickAskModeContext;
  } catch {
    return {};
  }
};

export const getQuickAskSelectedModelFromMode = (mode?: string | null) =>
  parseQuickAskMode(mode).quickAsk?.selectedModel || null;

const normalize = (value: any) =>
  String(value || '')
    .trim()
    .toLowerCase();

export const quickAskModelMatches = (
  model: QuickAskModelContext,
  selectedModel?: QuickAskModelContext | null,
) => {
  if (!selectedModel) return false;
  return Boolean(
    (normalize(selectedModel.id) &&
      normalize(model.id) === normalize(selectedModel.id)) ||
      (normalize(selectedModel.referenceName) &&
        normalize(model.referenceName) ===
          normalize(selectedModel.referenceName)) ||
      (normalize(selectedModel.sourceTableName) &&
        normalize(model.sourceTableName) ===
          normalize(selectedModel.sourceTableName)) ||
      (normalize(selectedModel.displayName) &&
        normalize(model.displayName) === normalize(selectedModel.displayName)),
  );
};

const QUICK_ASK_MODEL_STORAGE_PREFIX = 'askone:quick-ask-model:';

export const quickAskModelStorageKey = (threadId: number | string) =>
  `${QUICK_ASK_MODEL_STORAGE_PREFIX}${threadId}`;

export const saveQuickAskModelForThread = (
  threadId: number | string,
  selectedModel?: QuickAskModelContext | null,
) => {
  if (typeof window === 'undefined') return;
  if (!selectedModel) {
    window.localStorage.removeItem(quickAskModelStorageKey(threadId));
    return;
  }
  window.localStorage.setItem(
    quickAskModelStorageKey(threadId),
    JSON.stringify(selectedModel),
  );
};

export const readQuickAskModelForThread = (threadId: number | string) => {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(
      quickAskModelStorageKey(threadId),
    );
    return saved ? (JSON.parse(saved) as QuickAskModelContext) : null;
  } catch {
    window.localStorage.removeItem(quickAskModelStorageKey(threadId));
    return null;
  }
};
