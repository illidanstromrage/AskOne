import { getPlatformConfigValue } from '@/lib/platformConfig';
import {
  assertProjectMcpToolAllowed,
  buildMcpServerAuthHeaders,
  readProjectMcpRuntimeConfig,
  summarizeMcpServerCredential,
} from './projectMcpRegistry';

jest.mock('@/lib/platformConfig', () => ({
  getPlatformConfigValue: jest.fn(),
}));

const mockGetPlatformConfigValue = getPlatformConfigValue as jest.Mock;

describe('project MCP runtime registry', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env.PROJECT_MCP_TOKEN;
  });

  test('exposes default AskOne MCP tools when project config is empty', async () => {
    mockGetPlatformConfigValue.mockResolvedValue({});

    const config = await readProjectMcpRuntimeConfig(23);

    expect(config.askOneToolNames).toEqual(
      expect.arrayContaining([
        'askdata.metadata',
        'askdata.business_terms',
        'askdata.sql_examples',
        'askdata.query',
        'superset.auth.exchange',
        'superset.dataset.resolve',
        'superset.sql.validate',
        'superset.chart.create',
        'superset.dashboard.create',
        'superset.dashboard.add_chart',
        'superset.dashboard.get',
      ]),
    );
    expect(config.allowedToolNames).toEqual(
      expect.arrayContaining([
        'superset.chart.create',
        'superset.dashboard.create',
      ]),
    );
    expect(config.enabledSkills).toEqual(
      expect.arrayContaining([
        'askone-intent-router',
        'askone-data-analyst',
        'askone-artifact-producer',
      ]),
    );
    expect(config.externalServers).toHaveLength(0);
    await expect(
      assertProjectMcpToolAllowed({
        projectId: 23,
        tool: 'superset.chart.create',
      }),
    ).resolves.toMatchObject({ toolId: 'superset.chart.create' });
  });

  test('removes disabled built-in MCP tools from the callable set', async () => {
    mockGetPlatformConfigValue.mockResolvedValue({
      servers: [
        {
          key: 'askdata-project-23-datasource',
          type: 'datasource',
          enabled: false,
          status: 'disabled',
          toolNames: ['askdata.query'],
        },
      ],
    });

    const config = await readProjectMcpRuntimeConfig(23);

    expect(config.askOneToolNames).not.toContain('askdata.query');
    await expect(
      assertProjectMcpToolAllowed({ projectId: 23, tool: 'query' }),
    ).rejects.toThrow('未启用工具 askdata.query');
  });

  test('removes disabled built-in Goose skills from enabled skill list only', async () => {
    mockGetPlatformConfigValue.mockResolvedValue({
      servers: [
        {
          key: 'askdata-project-23-skill-askone-artifact-producer',
          type: 'skill',
          enabled: false,
          status: 'disabled',
          skillNames: ['askone-artifact-producer'],
        },
      ],
    });

    const config = await readProjectMcpRuntimeConfig(23);

    expect(config.enabledSkills).not.toContain('askone-artifact-producer');
    expect(config.allowedToolNames).toContain('askdata.query');
  });

  test('keeps enabled external MCP servers and resolves env secret refs', async () => {
    process.env.PROJECT_MCP_TOKEN = 'secret-token';
    mockGetPlatformConfigValue.mockResolvedValue({
      servers: [
        {
          key: 'project-23-finance-skill',
          name: '投研 Skill',
          type: 'skill',
          enabled: true,
          status: 'ready',
          endpoint: 'https://mcp.example.com/sse',
          transport: 'sse',
          authType: 'secretRef',
          secretRef: 'env://PROJECT_MCP_TOKEN',
          toolNames: ['finance.research'],
          validationStatus: 'passed',
        },
      ],
    });

    const config = await readProjectMcpRuntimeConfig(23);

    expect(config.externalServers).toHaveLength(1);
    expect(config.allowedToolNames).toContain('finance.research');
    expect(config.externalServers[0].credentialStatus).toMatchObject({
      status: 'resolved',
      source: 'env',
      envName: 'PROJECT_MCP_TOKEN',
    });
    expect(buildMcpServerAuthHeaders(config.externalServers[0])).toEqual([
      { name: 'Authorization', value: 'Bearer secret-token' },
    ]);
  });

  test('excludes unvalidated external MCP servers from runtime callable tools', async () => {
    process.env.PROJECT_MCP_TOKEN = 'secret-token';
    mockGetPlatformConfigValue.mockResolvedValue({
      servers: [
        {
          key: 'project-23-unvalidated-skill',
          name: '未验收 Skill',
          type: 'skill',
          enabled: true,
          status: 'ready',
          endpoint: 'https://mcp.example.com/sse',
          transport: 'sse',
          authType: 'secretRef',
          secretRef: 'env://PROJECT_MCP_TOKEN',
          toolNames: ['finance.unvalidated'],
          validationStatus: 'untested',
        },
      ],
    });

    const config = await readProjectMcpRuntimeConfig(23);

    expect(config.servers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'project-23-unvalidated-skill',
          validationStatus: 'untested',
          credentialStatus: expect.objectContaining({ status: 'resolved' }),
        }),
      ]),
    );
    expect(config.externalServers).toHaveLength(0);
    expect(config.allowedToolNames).not.toContain('finance.unvalidated');
  });

  test('excludes external MCP servers when required credentials are unresolved', async () => {
    mockGetPlatformConfigValue.mockResolvedValue({
      servers: [
        {
          key: 'project-23-risk-skill',
          name: '风控 Skill',
          type: 'skill',
          enabled: true,
          status: 'ready',
          endpoint: 'https://mcp.example.com/risk',
          transport: 'http',
          authType: 'secretRef',
          secretRef: 'env://MISSING_PROJECT_MCP_TOKEN',
          toolNames: ['risk.score'],
        },
      ],
    });

    const config = await readProjectMcpRuntimeConfig(23);

    expect(config.servers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'project-23-risk-skill',
          credentialStatus: expect.objectContaining({
            status: 'unresolved',
            envName: 'MISSING_PROJECT_MCP_TOKEN',
          }),
        }),
      ]),
    );
    expect(config.externalServers).toHaveLength(0);
    expect(config.allowedToolNames).not.toContain('risk.score');
  });

  test('reports unsupported credential references without leaking secrets', () => {
    expect(
      summarizeMcpServerCredential({
        authType: 'bearer',
        secretRef: 'plain-secret-token',
      }),
    ).toMatchObject({
      required: true,
      status: 'unsupported',
      source: 'unsupported',
      ref: 'plain-secret-token',
    });
  });
});
