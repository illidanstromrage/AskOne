import {
  filterToolIdsForCapabilityPack,
  getPythonRuntimeProfileForCapabilityPack,
  listBlockedGooseBuiltinExtensionsForCapabilityPack,
  listGooseBuiltinExtensionsForCapabilityPack,
  listOptionalGooseBuiltinExtensionsForCapabilityPack,
  listAllowedSkillIdsForCapabilityPack,
  resolveGooseCapabilityPackId,
  shouldExposeExternalMcpDirect,
} from './capabilityPacks';

describe('goose platform capability packs', () => {
  test('resolves ordinary Ask aliases to ask_lite', () => {
    expect(resolveGooseCapabilityPackId('ask')).toBe('ask_lite');
    expect(resolveGooseCapabilityPackId('ask-lite')).toBe('ask_lite');
    expect(resolveGooseCapabilityPackId('lite')).toBe('ask_lite');
  });

  test('defaults unknown values to deep_analysis', () => {
    expect(resolveGooseCapabilityPackId()).toBe('deep_analysis');
    expect(resolveGooseCapabilityPackId('future-pack')).toBe('deep_analysis');
  });

  test('ask_lite keeps only lightweight AskOne data tools', () => {
    expect(
      filterToolIdsForCapabilityPack(
        [
          'askdata.metadata',
          'askdata.query',
          'askdata.python',
          'presentation.deck',
          'finance.research',
        ],
        'ask_lite',
      ),
    ).toEqual(['askdata.metadata', 'askdata.query']);
  });

  test('ask_lite keeps Goose builtins and Python runtime closed by default', () => {
    expect(listGooseBuiltinExtensionsForCapabilityPack('ask_lite')).toEqual([]);
    expect(
      listOptionalGooseBuiltinExtensionsForCapabilityPack('ask_lite'),
    ).toEqual([]);
    expect(getPythonRuntimeProfileForCapabilityPack('ask_lite')).toBe('none');
    expect(listAllowedSkillIdsForCapabilityPack('ask_lite')).toEqual([
      'askone-intent-router',
      'askone-metadata-grounding',
      'askone-sql-author',
    ]);
    expect(
      listBlockedGooseBuiltinExtensionsForCapabilityPack('ask_lite'),
    ).toEqual(
      expect.arrayContaining([
        'developer',
        'code_execution',
        'apps',
        'extensionmanager',
        'summon',
        'tom',
        'memory',
        'skills',
        'todo',
      ]),
    );
  });

  test('deep_analysis allows runtime artifact tools but still filters unknown tools', () => {
    expect(
      filterToolIdsForCapabilityPack(
        [
          'askdata.metadata',
          'askdata.query',
          'askdata.python',
          'presentation.deck',
          'finance.research',
        ],
        'deep_analysis',
      ),
    ).toEqual([
      'askdata.metadata',
      'askdata.query',
      'askdata.python',
      'presentation.deck',
    ]);
  });

  test('deep_analysis enables only governed Goose skills by default', () => {
    expect(
      listGooseBuiltinExtensionsForCapabilityPack('deep_analysis'),
    ).toEqual(['skills']);
    expect(
      listOptionalGooseBuiltinExtensionsForCapabilityPack('deep_analysis'),
    ).toEqual(['todo']);
    expect(getPythonRuntimeProfileForCapabilityPack('deep_analysis')).toBe(
      'askone-data-science-v1',
    );
    expect(
      listBlockedGooseBuiltinExtensionsForCapabilityPack('deep_analysis'),
    ).toEqual(
      expect.arrayContaining([
        'developer',
        'code_execution',
        'apps',
        'extensionmanager',
        'summon',
        'tom',
        'memory',
      ]),
    );
  });

  test('external MCP direct mode is never exposed for ask_lite', () => {
    expect(shouldExposeExternalMcpDirect('ask_lite', 'direct')).toBe(false);
    expect(shouldExposeExternalMcpDirect('deep_analysis', 'direct')).toBe(true);
    expect(shouldExposeExternalMcpDirect('deep_analysis', 'disabled')).toBe(
      false,
    );
  });
});
