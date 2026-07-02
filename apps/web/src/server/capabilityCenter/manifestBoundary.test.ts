import {
  createManifestBoundary,
  filterRuntimeToolPoliciesByManifest,
  gooseExtensionToolBoundaryFromManifest,
  isAllowedByManifestBoundary,
  normalizeManifestList,
} from './manifestBoundary';

describe('capability manifest boundary helpers', () => {
  test('distinguishes missing manifest fields from empty deny-all boundaries', () => {
    expect(normalizeManifestList({}, 'externalMcpServerKeys')).toBeNull();

    const boundary = createManifestBoundary(
      { externalMcpServerKeys: [] },
      'externalMcpServerKeys',
    );

    expect(boundary).toEqual(new Set());
    expect(isAllowedByManifestBoundary('project-finance', boundary)).toBe(
      false,
    );
    expect(isAllowedByManifestBoundary('project-finance', null)).toBe(true);
  });

  test('filters runtime tool policies through runtimeToolIds before allowedToolIds', () => {
    const policies = [
      { toolId: 'askdata.query', enabled: true },
      { toolId: 'askdata.python', enabled: true },
      { toolId: 'presentation.deck', enabled: true },
    ];

    expect(
      filterRuntimeToolPoliciesByManifest(policies, {
        allowedToolIds: [
          'askdata.query',
          'askdata.python',
          'presentation.deck',
        ],
        runtimeToolIds: ['askdata.python'],
      }),
    ).toEqual([{ toolId: 'askdata.python', enabled: true }]);
  });

  test('falls back to allowedToolIds when runtimeToolIds is absent', () => {
    const policies = [
      { toolId: 'askdata.python', enabled: true },
      { toolId: 'presentation.deck', enabled: true },
    ];

    expect(
      filterRuntimeToolPoliciesByManifest(policies, {
        allowedToolIds: ['presentation.deck'],
      }),
    ).toEqual([{ toolId: 'presentation.deck', enabled: true }]);
  });

  test('reads Goose extension availableTools as the extension allowlist', () => {
    const boundary = gooseExtensionToolBoundaryFromManifest(
      {
        gooseExtensions: [
          {
            key: 'askone',
            availableTools: ['askdata.query'],
            toolIds: ['askdata.query', 'askdata.python'],
          },
        ],
      },
      'askone',
    );

    expect(Array.from(boundary || [])).toEqual(['askdata.query']);
  });

  test('falls back to Goose extension toolIds when availableTools is absent', () => {
    const boundary = gooseExtensionToolBoundaryFromManifest(
      {
        gooseExtensions: [
          {
            key: 'askone',
            toolIds: ['askdata.query'],
          },
        ],
      },
      'askone',
    );

    expect(Array.from(boundary || [])).toEqual(['askdata.query']);
  });
});
