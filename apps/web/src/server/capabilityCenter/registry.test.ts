import { getPlatformConfigValue } from '@/lib/platformConfig';
import {
  buildProjectCapabilityView,
  listResultProductCapabilities,
} from './registry';

jest.mock('@/lib/platformConfig', () => ({
  getPlatformConfigValue: jest.fn(),
}));

const mockGetPlatformConfigValue = getPlatformConfigValue as jest.Mock;

const emptyConfigValue = (namespace: string) => {
  if (namespace === 'project_mcp') return {};
  if (namespace === 'project_tool_policy') return {};
  if (namespace === 'runtime_tools') return {};
  return {};
};

const emptyConfig = (namespace: string) =>
  Promise.resolve(emptyConfigValue(namespace));

describe('capability center registry', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env.FINANCE_MCP_TOKEN;
  });

  test('keeps SQL, table, and result card as first-class result products', () => {
    const products = listResultProductCapabilities();

    expect(products.map((item) => item.id)).toEqual([
      'askone.result.sql',
      'askone.result.table',
      'askone.result.card',
    ]);
    expect(products).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'askone.result.sql',
          kind: 'result_product',
          lifecycle: 'ACTIVE',
          defaultModes: ['ask_lite', 'deep_analysis'],
        }),
        expect.objectContaining({
          id: 'askone.result.card',
          kind: 'result_product',
          category: 'visualization',
        }),
      ]),
    );
  });

  test('builds an Ask Lite manifest with only lightweight AskOne tools and core result products', async () => {
    mockGetPlatformConfigValue.mockImplementation(emptyConfig);

    const view = await buildProjectCapabilityView({
      projectId: 23,
      mode: 'ask_lite',
    });

    expect(view.mode).toBe('ask_lite');
    expect(view.manifest.allowedToolIds).toEqual([
      'askdata.metadata',
      'askdata.business_terms',
      'askdata.sql_examples',
      'askdata.query',
    ]);
    expect(view.manifest.runtimeToolIds).toEqual([]);
    expect(view.manifest.gooseSkillIds).toEqual([
      'askone-intent-router',
      'askone-metadata-grounding',
      'askone-sql-author',
    ]);
    expect(view.manifest.gooseBuiltinExtensions).toEqual([]);
    expect(view.manifest.optionalGooseBuiltinExtensions).toEqual([]);
    expect(view.manifest.blockedGooseBuiltinExtensions).toEqual(
      expect.arrayContaining(['developer', 'code_execution', 'skills', 'todo']),
    );
    expect(view.manifest.pythonRuntimeProfileId).toBe('none');
    expect(view.manifest.gooseExtensions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'askone',
          kind: 'mcp',
          source: 'askone_mcp_gateway',
          availableTools: [
            'askdata.metadata',
            'askdata.business_terms',
            'askdata.sql_examples',
            'askdata.query',
          ],
        }),
        expect.objectContaining({
          key: 'skill.askone-sql-author',
          kind: 'skill',
          skillIds: ['askone-sql-author'],
        }),
      ]),
    );
    expect(view.manifest.externalMcpServerKeys).toEqual([]);
    expect(view.capabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'askone.result.sql',
          loadState: 'loadable',
        }),
        expect.objectContaining({
          id: 'runtime.askdata.python',
          loadState: 'not_in_mode',
        }),
        expect.objectContaining({
          id: 'runtime.presentation.deck',
          loadState: 'not_in_mode',
        }),
      ]),
    );
    expect(view.capabilities).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'runtime.askdata.query',
        }),
      ]),
    );
  });

  test('builds a Deep Analysis manifest with runtime tools and validated external MCP servers', async () => {
    process.env.FINANCE_MCP_TOKEN = 'secret-token';
    mockGetPlatformConfigValue.mockImplementation((namespace: string) => {
      if (namespace === 'project_mcp') {
        return Promise.resolve({
          servers: [
            {
              key: 'project-23-finance',
              name: '投研 MCP',
              type: 'external',
              enabled: true,
              status: 'ready',
              endpoint: 'https://mcp.example.com/mcp',
              transport: 'http',
              authType: 'secretRef',
              secretRef: 'env://FINANCE_MCP_TOKEN',
              toolNames: ['finance.research'],
              validationStatus: 'passed',
              description: '投研数据工具。',
            },
          ],
        });
      }
      return emptyConfig(namespace);
    });

    const view = await buildProjectCapabilityView({
      projectId: 23,
      mode: 'deep_analysis',
    });

    expect(view.manifest.allowedToolIds).toEqual(
      expect.arrayContaining([
        'askdata.metadata',
        'askdata.query',
        'askdata.python',
        'presentation.deck',
      ]),
    );
    expect(view.manifest.runtimeToolIds).toEqual([
      'askdata.python',
      'presentation.deck',
    ]);
    expect(view.manifest.gooseBuiltinExtensions).toEqual(['skills']);
    expect(view.manifest.optionalGooseBuiltinExtensions).toEqual(['todo']);
    expect(view.manifest.blockedGooseBuiltinExtensions).toEqual(
      expect.arrayContaining(['developer', 'code_execution', 'apps', 'memory']),
    );
    expect(view.manifest.pythonRuntimeProfileId).toBe('askone-data-science-v1');
    expect(view.manifest.gooseSkillIds).toContain('askone-artifact-producer');
    expect(view.manifest.externalMcpServerKeys).toEqual(['project-23-finance']);
    expect(view.manifest.gooseExtensions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'askone',
          kind: 'mcp',
          source: 'askone_mcp_gateway',
          availableTools: expect.arrayContaining([
            'askdata.metadata',
            'askdata.query',
            'askdata.python',
            'presentation.deck',
          ]),
        }),
        expect.objectContaining({
          key: 'project-23-finance',
          kind: 'mcp',
          source: 'project_mcp',
          availableTools: ['finance.research'],
        }),
      ]),
    );
    expect(view.capabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'mcp.project-23-finance',
          kind: 'mcp',
          loadState: 'loadable',
        }),
        expect.objectContaining({
          id: 'runtime.askdata.python',
          kind: 'runtime_tool',
          loadState: 'loadable',
        }),
      ]),
    );
  });

  test('keeps validated external MCP servers out of the Ask Lite runtime manifest', async () => {
    process.env.FINANCE_MCP_TOKEN = 'secret-token';
    mockGetPlatformConfigValue.mockImplementation((namespace: string) => {
      if (namespace === 'project_mcp') {
        return Promise.resolve({
          servers: [
            {
              key: 'project-23-finance',
              name: '投研 MCP',
              type: 'external',
              enabled: true,
              status: 'ready',
              endpoint: 'https://mcp.example.com/mcp',
              transport: 'http',
              authType: 'secretRef',
              secretRef: 'env://FINANCE_MCP_TOKEN',
              toolNames: ['finance.research'],
              validationStatus: 'passed',
              description: '投研数据工具。',
            },
          ],
        });
      }
      return emptyConfig(namespace);
    });

    const view = await buildProjectCapabilityView({
      projectId: 23,
      mode: 'ask_lite',
    });

    expect(view.manifest.mcpServerKeys).not.toContain('project-23-finance');
    expect(view.manifest.externalMcpServerKeys).toEqual([]);
    expect(view.manifest.externalToolIds).toEqual([]);
    expect(view.capabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'mcp.project-23-finance',
          loadState: 'not_in_mode',
          blockedReason: undefined,
        }),
      ]),
    );
  });

  test('marks disabled project runtime tools as blocked and excludes them from manifest', async () => {
    mockGetPlatformConfigValue.mockImplementation((namespace: string) => {
      if (namespace === 'project_tool_policy') {
        return Promise.resolve({
          policies: {
            'askdata.python': {
              toolId: 'askdata.python',
              providerId: 'askdata.python:askone-mcp-server:0.1.0',
              enabled: false,
              timeoutMs: 30000,
              maxArtifactSizeMb: 16,
            },
          },
        });
      }
      return emptyConfig(namespace);
    });

    const view = await buildProjectCapabilityView({
      projectId: 23,
      mode: 'deep_analysis',
    });

    expect(view.manifest.allowedToolIds).not.toContain('askdata.python');
    expect(view.manifest.runtimeToolIds).not.toContain('askdata.python');
    expect(view.capabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'runtime.askdata.python',
          loadState: 'blocked',
          blockedReason: '项目工具策略已停用',
        }),
      ]),
    );
  });

  test('applies project tool policy to MCP-backed AskOne tools without duplicating them as runtime tools', async () => {
    mockGetPlatformConfigValue.mockImplementation((namespace: string) => {
      if (namespace === 'project_tool_policy') {
        return Promise.resolve({
          policies: {
            'askdata.query': {
              toolId: 'askdata.query',
              providerId: 'askdata.query:askone-mcp-server:0.1.0',
              enabled: false,
              timeoutMs: 30000,
              maxArtifactSizeMb: 16,
            },
          },
        });
      }
      return emptyConfig(namespace);
    });

    const view = await buildProjectCapabilityView({
      projectId: 23,
      mode: 'deep_analysis',
    });

    expect(view.manifest.allowedToolIds).not.toContain('askdata.query');
    expect(view.manifest.askOneToolIds).not.toContain('askdata.query');
    expect(view.manifest.mcpServerKeys).not.toContain(
      'askdata-project-23-datasource',
    );
    expect(view.capabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'mcp.askdata-project-23-datasource',
          loadState: 'blocked',
          blockedReason: '工具 askdata.query：项目工具策略已停用',
        }),
      ]),
    );
    expect(view.capabilities).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'runtime.askdata.query',
        }),
      ]),
    );
  });
});
