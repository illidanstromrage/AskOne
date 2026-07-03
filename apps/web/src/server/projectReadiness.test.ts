import {
  findPlainSecretPaths,
  summarizeProjectReadiness,
  summarizeSecretRefReadiness,
} from './projectReadiness';

const baseInput = {
  projectId: 23,
  projectName: 'Demo',
  datasource: {
    key: 'pg-demo',
    name: 'PostgreSQL Demo',
    status: 'active',
    value: { connectionInfo: { password: 'env://PG_PASSWORD' } },
  },
  supersetTarget: {
    datasetId: 12,
    databaseId: 3,
    datasetName: 'sales_orders',
    source: 'project_config',
  },
  llm: {
    profile: 'default_generation',
    provider: 'MiniMax',
    model: 'MiniMax-M2.7-highspeed',
    secretRef: 'env://MINIMAX_API_KEY',
    secretStatus: {
      required: true,
      status: 'resolved' as const,
      source: 'env',
      ref: 'env://MINIMAX_API_KEY',
      envName: 'MINIMAX_API_KEY',
      message: '密钥引用已解析',
    },
  },
  functionalModules: ['ask', 'settings', 'knowledge'],
  totalModelCount: 3,
  visibleModelCount: 2,
  sqlPairCount: 1,
  instructionCount: 1,
  memberCount: 2,
  dataAccessSummary: {
    total: 6,
    passed: 6,
    warnings: 0,
    missing: 0,
    ready: true,
    status: 'READY',
    grade: 'A',
  },
  mcp: {
    allowedToolNames: [
      'askdata.metadata',
      'askdata.query',
      'askdata.business_terms',
      'askdata.sql_examples',
    ],
    servers: [{ key: 'builtin-query', enabled: true }],
    enabledServers: [{ key: 'builtin-query', enabled: true }],
  },
  toolAccess: [
    { toolId: 'askdata.metadata', allowed: true },
    { toolId: 'askdata.query', allowed: true },
  ],
  executionSummary: {
    total: 2,
    succeeded: 2,
    failed: 0,
    running: 0,
    fastAskCount: 1,
    analystCount: 1,
    toolLogCount: 1,
  },
  acceptanceSummary: {
    total: 3,
    passed: 3,
    missing: 0,
    ready: true,
    status: 'READY',
    grade: 'A',
  },
};

describe('project readiness summary', () => {
  test('marks a fully configured project as ready', () => {
    const readiness = summarizeProjectReadiness(baseInput);

    expect(readiness.summary).toMatchObject({
      ready: true,
      status: 'READY',
      grade: 'A',
      blockers: 0,
      warnings: 0,
    });
    expect(readiness.nextActions).toHaveLength(0);
  });

  test('keeps pilot ready with knowledge and execution warnings', () => {
    const readiness = summarizeProjectReadiness({
      ...baseInput,
      sqlPairCount: 0,
      instructionCount: 0,
      executionSummary: { total: 0 },
      acceptanceSummary: { total: 3, passed: 0, missing: 3, ready: false },
    });

    expect(readiness.summary).toMatchObject({
      ready: true,
      status: 'READY_WITH_WARNINGS',
      grade: 'B',
      blockers: 0,
    });
    expect(readiness.nextActions.map((item) => item.key)).toEqual(
      expect.arrayContaining(['knowledge_assets', 'execution_trace']),
    );
  });

  test('blocks projects without datasource, visible model, or query MCP', () => {
    const readiness = summarizeProjectReadiness({
      ...baseInput,
      datasource: null,
      visibleModelCount: 0,
      mcp: {
        allowedToolNames: ['askdata.metadata'],
        servers: [],
        enabledServers: [],
      },
      toolAccess: [{ toolId: 'askdata.query', allowed: false }],
    });

    expect(readiness.summary.ready).toBe(false);
    expect(readiness.summary.status).toBe('BLOCKED');
    expect(readiness.nextActions.map((item) => item.key)).toEqual(
      expect.arrayContaining([
        'datasource_binding',
        'model_visibility',
        'mcp_runtime',
        'runtime_tool_policy',
      ]),
    );
  });

  test('detects unresolved env secrets and plain datasource secrets', () => {
    const secret = summarizeSecretRefReadiness(
      'env://MISSING_PROJECT_READINESS_SECRET',
      true,
    );
    const readiness = summarizeProjectReadiness({
      ...baseInput,
      datasource: {
        ...baseInput.datasource,
        value: { connectionInfo: { password: 'plain-password' } },
      },
      llm: {
        ...baseInput.llm,
        secretStatus: secret,
      },
    });

    expect(secret.status).toBe('unresolved');
    expect(readiness.summary.status).toBe('BLOCKED');
    expect(
      readiness.checks.find((item) => item.key === 'secret_storage'),
    ).toMatchObject({
      status: 'WARNING',
      data: { plainSecretPaths: ['connectionInfo.password'] },
    });
  });

  test('warns when Superset target is missing for intelligent report create', () => {
    const readiness = summarizeProjectReadiness({
      ...baseInput,
      supersetTarget: null,
    });

    expect(readiness.summary.ready).toBe(true);
    expect(
      readiness.checks.find((item) => item.key === 'superset_target'),
    ).toMatchObject({
      status: 'WARNING',
      data: { source: 'none' },
    });
  });

  test('finds nested plaintext secret paths', () => {
    expect(
      findPlainSecretPaths({
        nested: {
          accessToken: 'token-value',
          apiKey: 'env://API_KEY',
        },
      }),
    ).toEqual(['nested.accessToken']);
  });
});
