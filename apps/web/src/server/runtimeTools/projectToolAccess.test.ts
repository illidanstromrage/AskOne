import { assertMcpProjectModuleAccess } from '@/server/mcpAuthorization';
import { assertProjectMcpToolAllowed } from '@/server/projectMcpRegistry';
import { getProjectRuntimeToolPolicy } from './registry';
import {
  assertProjectToolAllowed,
  evaluateProjectToolAccess,
} from './projectToolAccess';

jest.mock('@/server/mcpAuthorization', () => ({
  assertMcpProjectModuleAccess: jest.fn(),
}));

jest.mock('@/server/projectMcpRegistry', () => ({
  SUPERSET_P0_TOOL_NAMES: [
    'superset.auth.exchange',
    'superset.dataset.resolve',
    'superset.sql.validate',
    'superset.chart.create',
    'superset.dashboard.create',
    'superset.dashboard.add_chart',
    'superset.dashboard.get',
  ],
  assertProjectMcpToolAllowed: jest.fn(),
  normalizeAskOneToolName: (tool: string) => {
    if (tool === 'metadata') return 'askdata.metadata';
    if (tool === 'query') return 'askdata.query';
    if (tool === 'business_terms') return 'askdata.business_terms';
    if (tool === 'sql_examples') return 'askdata.sql_examples';
    if (tool === 'python') return 'askdata.python';
    return tool;
  },
}));

jest.mock('./registry', () => ({
  DEFAULT_PROJECT_TOOL_TIMEOUT_MS: 15 * 60 * 1000,
  getProjectRuntimeToolPolicy: jest.fn(),
}));

const mockedAssertMcpProjectModuleAccess =
  assertMcpProjectModuleAccess as jest.Mock;
const mockedAssertProjectMcpToolAllowed =
  assertProjectMcpToolAllowed as jest.Mock;
const mockedGetProjectRuntimeToolPolicy =
  getProjectRuntimeToolPolicy as jest.Mock;

const activePolicy = (patch: Record<string, any> = {}) => ({
  toolId: 'askdata.query',
  displayName: '执行只读问数查询',
  category: 'data',
  riskLevel: 'L2',
  status: 'ACTIVE',
  enabled: true,
  requireConfirmation: false,
  timeoutMs: 90000,
  maxArtifactSizeMb: 24,
  provider: {
    id: 'askdata.query:askone-mcp-server:0.1.0',
    name: 'askone-mcp-server',
    version: '0.1.0',
    toolApiVersion: '1.0.0',
    runtimeProfile: 'askone',
    runtimeImage: 'wren-askdata-askone-mcp-server',
    runtimeImageVersion: 'workspace',
    adapter: 'askone_mcp_adapter',
    status: 'ACTIVE',
  },
  ...patch,
});

describe('project tool access governance', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockedAssertMcpProjectModuleAccess.mockResolvedValue(undefined);
    mockedAssertProjectMcpToolAllowed.mockResolvedValue(undefined);
    mockedGetProjectRuntimeToolPolicy.mockResolvedValue(activePolicy());
  });

  test('requires project MCP enablement for AskOne data tools', async () => {
    mockedAssertProjectMcpToolAllowed.mockRejectedValue(
      Object.assign(
        new Error('项目 23 的 MCP/Skill 清单未启用工具 askdata.query'),
        {
          statusCode: 403,
        },
      ),
    );

    const result = await evaluateProjectToolAccess({
      projectId: 23,
      tool: 'query',
    });

    expect(result).toMatchObject({
      allowed: false,
      toolId: 'askdata.query',
      statusCode: 403,
    });
    expect(mockedGetProjectRuntimeToolPolicy).not.toHaveBeenCalled();
  });

  test('blocks disabled project runtime policy', async () => {
    mockedGetProjectRuntimeToolPolicy.mockResolvedValue(
      activePolicy({ enabled: false }),
    );

    const result = await evaluateProjectToolAccess({
      projectId: 23,
      tool: 'query',
    });

    expect(result).toMatchObject({
      allowed: false,
      statusCode: 403,
      reason: '项目 23 已禁用工具 askdata.query',
    });
  });

  test('blocks tools that require confirmation unless explicitly allowed', async () => {
    mockedGetProjectRuntimeToolPolicy.mockResolvedValue(
      activePolicy({ requireConfirmation: true, riskLevel: 'L3' }),
    );

    await expect(
      evaluateProjectToolAccess({
        projectId: 23,
        tool: 'query',
      }),
    ).resolves.toMatchObject({
      allowed: false,
      statusCode: 428,
      reason: '工具 askdata.query 需要用户确认后才能执行',
      governance: {
        requireConfirmation: true,
        timeoutMs: 90000,
        maxArtifactSizeMb: 24,
      },
    });

    const confirmed = await evaluateProjectToolAccess({
      projectId: 23,
      tool: 'query',
      allowRequiresConfirmation: true,
    });

    expect(confirmed).toMatchObject({
      allowed: true,
      statusCode: 200,
      governance: {
        requireConfirmation: true,
        timeoutMs: 90000,
        maxArtifactSizeMb: 24,
      },
    });
  });

  test('blocks removed tools and removed providers', async () => {
    mockedGetProjectRuntimeToolPolicy.mockResolvedValue(
      activePolicy({ status: 'REMOVED' }),
    );

    await expect(
      assertProjectToolAllowed({ projectId: 23, tool: 'query' }),
    ).rejects.toMatchObject({
      statusCode: 410,
      message: '工具 askdata.query 已从工具注册表移除',
    });

    mockedGetProjectRuntimeToolPolicy.mockResolvedValue(
      activePolicy({
        provider: {
          ...activePolicy().provider,
          status: 'REMOVED',
        },
      }),
    );

    await expect(
      assertProjectToolAllowed({ projectId: 23, tool: 'query' }),
    ).rejects.toMatchObject({
      statusCode: 410,
      message: '工具 askdata.query 当前提供方已移除',
    });
  });

  test('allows runtime-only python tool without requiring project MCP entry', async () => {
    mockedGetProjectRuntimeToolPolicy.mockResolvedValue(
      activePolicy({
        toolId: 'askdata.python',
        riskLevel: 'L3',
        timeoutMs: 300000,
      }),
    );

    const result = await evaluateProjectToolAccess({
      projectId: 23,
      tool: 'python',
    });

    expect(result).toMatchObject({
      allowed: true,
      toolId: 'askdata.python',
      governance: {
        timeoutMs: 300000,
      },
    });
    expect(mockedAssertProjectMcpToolAllowed).not.toHaveBeenCalled();
  });

  test('checks forwarded MCP user context when provided', async () => {
    await evaluateProjectToolAccess({
      projectId: 23,
      tool: 'query',
      userContext: {
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
    });

    expect(mockedAssertMcpProjectModuleAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 23,
        module: 'ask',
        userContext: expect.objectContaining({
          email: 'analyst@example.com',
        }),
      }),
    );
  });
});
