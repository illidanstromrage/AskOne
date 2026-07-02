import {
  normalizeProjectToolPolicyConfig,
  validateProjectToolPolicyConfig,
} from './projectToolPolicyConfig';

const registry = [
  {
    toolId: 'askdata.query',
    displayName: '执行只读问数查询',
    category: 'data',
    riskLevel: 'L2',
    defaultEnabled: true,
    status: 'ACTIVE',
    providers: [
      {
        id: 'askdata.query:askone-mcp-server:0.1.0',
        toolId: 'askdata.query',
        provider: 'askone-mcp-server',
        providerVersion: '0.1.0',
        toolApiVersion: '1.0.0',
        sourceType: 'workspace',
        sourceRef: 'apps/askone-mcp-server',
        sourceRevision: 'workspace',
        runtimeProfile: 'askone',
        runtimeImage: 'wren-askdata-askone-mcp-server',
        runtimeImageVersion: 'workspace',
        adapter: 'askone_mcp_adapter',
        validationSuite: 'askdata.query.v1',
        status: 'ACTIVE',
      },
    ],
  },
  {
    toolId: 'askdata.python',
    displayName: '执行 Python 分析沙箱',
    category: 'compute',
    riskLevel: 'L3',
    defaultEnabled: false,
    status: 'ACTIVE',
    providers: [
      {
        id: 'askdata.python:askone-mcp-server:0.1.0',
        toolId: 'askdata.python',
        provider: 'askone-mcp-server',
        providerVersion: '0.1.0',
        toolApiVersion: '1.0.0',
        sourceType: 'workspace',
        sourceRef: 'apps/askone-mcp-server',
        sourceRevision: 'workspace',
        runtimeProfile: 'askone',
        runtimeImage: 'wren-askdata-askone-mcp-server',
        runtimeImageVersion: 'workspace',
        adapter: 'askone_mcp_adapter',
        validationSuite: 'askdata.python.v1',
        status: 'ACTIVE',
      },
    ],
  },
  {
    toolId: 'removed.tool',
    displayName: '已移除工具',
    category: 'custom',
    riskLevel: 'L1',
    defaultEnabled: false,
    status: 'REMOVED',
    providers: [],
  },
] as any[];

describe('project tool policy config', () => {
  test('normalizes project policy values and clamps limits', () => {
    expect(
      normalizeProjectToolPolicyConfig('23', {
        policies: {
          'askdata.query': {
            enabled: true,
            providerId: 'askdata.query:askone-mcp-server:0.1.0',
            timeoutMs: 10,
            maxArtifactSizeMb: 1000,
          },
          'bad key': {
            enabled: true,
          },
        },
      }),
    ).toMatchObject({
      projectId: 23,
      policies: {
        'askdata.query': {
          enabled: true,
          timeoutMs: 1000,
          maxArtifactSizeMb: 128,
        },
      },
    });
  });

  test('accepts an enabled policy with a valid provider', async () => {
    const value = normalizeProjectToolPolicyConfig('23', {
      policies: {
        'askdata.query': {
          enabled: true,
          providerId: 'askdata.query:askone-mcp-server:0.1.0',
        },
      },
    });

    await expect(
      validateProjectToolPolicyConfig(value, async () => registry),
    ).resolves.toBe(value);
  });

  test('rejects enabled policies that runtime would block', async () => {
    const value = normalizeProjectToolPolicyConfig('23', {
      policies: {
        'askdata.query': {
          enabled: true,
          providerId: '',
        },
        'askdata.python': {
          enabled: true,
          providerId: 'askdata.python:askone-mcp-server:0.1.0',
          requireConfirmation: false,
        },
        'removed.tool': {
          enabled: true,
          providerId: '',
        },
      },
    });

    await expect(
      validateProjectToolPolicyConfig(value, async () => registry),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('项目工具策略不可保存'),
    });
  });

  test('allows disabled legacy policies even if their provider is gone', async () => {
    const value = normalizeProjectToolPolicyConfig('23', {
      policies: {
        'removed.tool': {
          enabled: false,
          providerId: '',
        },
      },
    });

    await expect(
      validateProjectToolPolicyConfig(value, async () => registry),
    ).resolves.toBe(value);
  });
});
