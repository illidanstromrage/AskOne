import { resolvePptEngineRoute } from './pptEngineRouter';

describe('ppt engine router', () => {
  test('routes the default presentation engine through the registered deck tool when enabled', () => {
    expect(
      resolvePptEngineRoute({
        engine: undefined,
        enabledToolIds: ['askdata.python', 'presentation.deck'],
      }),
    ).toEqual({
      engine: 'presentation.deck',
      toolIds: ['presentation.deck'],
      provider: 'presentation.deck',
      evidenceToolId: 'presentation.deck',
    });
  });

  test('normalizes legacy python-pptx requests to the registered deck tool', () => {
    expect(
      resolvePptEngineRoute({
        engine: 'python-pptx',
        enabledToolIds: ['askdata.python', 'presentation.deck'],
      }),
    ).toEqual({
      engine: 'presentation.deck',
      toolIds: ['presentation.deck'],
      provider: 'presentation.deck',
      evidenceToolId: 'presentation.deck',
    });
  });

  test('does not fall back to python-pptx when the deck tool is disabled', () => {
    expect(
      resolvePptEngineRoute({
        engine: 'ppt-master',
        enabledToolIds: ['askdata.python'],
      }),
    ).toEqual({
      engine: 'presentation.deck',
      toolIds: [],
      provider: 'presentation.deck',
      evidenceToolId: 'presentation.deck',
    });
  });

  test('preserves custom presentation providers for future registry-driven engines', () => {
    expect(
      resolvePptEngineRoute({
        engine: 'acme-deck-renderer',
        enabledToolIds: ['presentation.deck'],
      }),
    ).toEqual({
      engine: 'acme-deck-renderer',
      toolIds: ['presentation.deck'],
      provider: 'acme-deck-renderer',
      evidenceToolId: 'presentation.deck',
    });
  });
});
