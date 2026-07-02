export const PRESENTATION_DECK_TOOL_ID = 'presentation.deck';
export const DEFAULT_PRESENTATION_ENGINE = PRESENTATION_DECK_TOOL_ID;

export type AskPlusPptEngine = string;

export type PptEngineRoute = {
  engine: AskPlusPptEngine;
  toolIds: string[];
  provider: string;
  evidenceToolId: 'presentation.deck';
};

const hasTool = (enabledToolIds: Set<string>, toolId: string) =>
  enabledToolIds.has(toolId);

export const normalizePptEngine = (value: any): AskPlusPptEngine => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  if (
    !normalized ||
    normalized === 'ppt-master' ||
    normalized === 'python-pptx' ||
    normalized === 'deck' ||
    normalized === PRESENTATION_DECK_TOOL_ID
  ) {
    return DEFAULT_PRESENTATION_ENGINE;
  }
  return String(value).trim();
};

export const resolvePptEngineRoute = ({
  engine,
  enabledToolIds,
}: {
  engine?: any;
  enabledToolIds: string[] | Set<string>;
}): PptEngineRoute => {
  const enabledSet =
    enabledToolIds instanceof Set ? enabledToolIds : new Set(enabledToolIds);
  const normalizedEngine = normalizePptEngine(engine);

  return {
    engine: normalizedEngine,
    toolIds: hasTool(enabledSet, PRESENTATION_DECK_TOOL_ID)
      ? [PRESENTATION_DECK_TOOL_ID]
      : [],
    provider: normalizedEngine,
    evidenceToolId: PRESENTATION_DECK_TOOL_ID,
  };
};
