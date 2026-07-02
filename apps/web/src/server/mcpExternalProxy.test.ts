import { recordAuditEvent } from '@/lib/audit';
import { assertMcpProjectModuleAccess } from './mcpAuthorization';
import {
  buildMcpServerAuthHeaders,
  readProjectMcpRuntimeConfig,
} from './projectMcpRegistry';
import {
  authorizeProjectExternalMcpToken,
  handleProjectExternalMcpRpc,
} from './mcpExternalProxy';
import { signMcpContextToken } from './mcpContextToken';

jest.mock('@/lib/audit', () => ({
  recordAuditEvent: jest.fn(),
}));

jest.mock('./mcpAuthorization', () => ({
  assertMcpProjectModuleAccess: jest.fn(),
}));

jest.mock('./projectMcpRegistry', () => ({
  buildMcpServerAuthHeaders: jest.fn(),
  readProjectMcpRuntimeConfig: jest.fn(),
}));

const mockReadProjectMcpRuntimeConfig =
  readProjectMcpRuntimeConfig as jest.Mock;
const mockBuildMcpServerAuthHeaders = buildMcpServerAuthHeaders as jest.Mock;
const mockAssertMcpProjectModuleAccess =
  assertMcpProjectModuleAccess as jest.Mock;
const mockRecordAuditEvent = recordAuditEvent as jest.Mock;

const externalServer = {
  key: 'project-23-finance',
  name: '投研 MCP',
  endpoint: 'https://finance.example.com/mcp',
  transport: 'http',
  authType: 'secretRef',
  secretRef: 'env://FINANCE_MCP_TOKEN',
  toolNames: ['finance.research'],
};

describe('project external MCP proxy', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.resetAllMocks();
    mockReadProjectMcpRuntimeConfig.mockResolvedValue({
      externalServers: [externalServer],
    });
    mockBuildMcpServerAuthHeaders.mockReturnValue([
      { name: 'Authorization', value: 'Bearer external-secret' },
    ]);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('filters tools/list to the project MCP allowlist', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          jsonrpc: '2.0',
          id: 'list-1',
          result: {
            tools: [
              { name: 'finance.research', inputSchema: {} },
              { name: 'finance.admin', inputSchema: {} },
            ],
          },
        }),
    });
    global.fetch = fetchMock as any;

    const result = await handleProjectExternalMcpRpc({
      projectId: 23,
      serverKey: 'project-23-finance',
      message: { jsonrpc: '2.0', id: 'list-1', method: 'tools/list' },
      userContext: {
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
      sessionId: 'apx_1',
    });

    expect(mockAssertMcpProjectModuleAccess).toHaveBeenCalledWith({
      projectId: 23,
      module: 'ask',
      userContext: {
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://finance.example.com/mcp',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer external-secret',
          'content-type': 'application/json',
          'x-askdata-project-id': '23',
          'x-askdata-session-id': 'apx_1',
        }),
      }),
    );
    expect(result).toMatchObject({
      result: {
        tools: [{ name: 'finance.research', inputSchema: {} }],
      },
    });
    expect(JSON.stringify(result)).not.toContain('finance.admin');
  });

  test('rejects tools/call before network when the tool is not allowlisted', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as any;

    await expect(
      handleProjectExternalMcpRpc({
        projectId: 23,
        serverKey: 'project-23-finance',
        message: {
          jsonrpc: '2.0',
          id: 'call-1',
          method: 'tools/call',
          params: { name: 'finance.admin', arguments: {} },
        },
        userContext: {
          userId: 'u1',
          email: 'analyst@example.com',
          roles: ['analyst'],
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: '项目外部 MCP 未启用工具 finance.admin',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('intersects project MCP tools with context token allowed tools', async () => {
    mockReadProjectMcpRuntimeConfig.mockResolvedValue({
      externalServers: [
        {
          ...externalServer,
          toolNames: ['finance.research', 'finance.admin'],
        },
      ],
    });
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          jsonrpc: '2.0',
          id: 'list-token',
          result: {
            tools: [
              { name: 'finance.research', inputSchema: {} },
              { name: 'finance.admin', inputSchema: {} },
            ],
          },
        }),
    });
    global.fetch = fetchMock as any;

    const result = await handleProjectExternalMcpRpc({
      projectId: 23,
      serverKey: 'project-23-finance',
      allowedToolNames: ['finance.research'],
      message: { jsonrpc: '2.0', id: 'list-token', method: 'tools/list' },
      userContext: {
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
    });

    expect(result).toMatchObject({
      result: {
        tools: [{ name: 'finance.research', inputSchema: {} }],
      },
    });
    await expect(
      handleProjectExternalMcpRpc({
        projectId: 23,
        serverKey: 'project-23-finance',
        allowedToolNames: ['finance.research'],
        message: {
          jsonrpc: '2.0',
          id: 'call-token',
          method: 'tools/call',
          params: { name: 'finance.admin', arguments: {} },
        },
        userContext: {
          userId: 'u1',
          email: 'analyst@example.com',
          roles: ['analyst'],
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: '项目外部 MCP 未启用工具 finance.admin',
    });
  });

  test('authorizes project external MCP context tokens by project and server', () => {
    const token = signMcpContextToken(
      {
        projectId: 23,
        sessionId: 'apx_1',
        userId: 'u1',
        userEmail: 'analyst@example.com',
        userRoles: ['analyst'],
        allowedServerKeys: ['project-23-finance'],
        allowedTools: ['finance.research'],
        ttlMs: 60000,
      },
      'test-secret',
    );

    expect(
      authorizeProjectExternalMcpToken({
        token,
        projectId: 23,
        serverKey: 'project-23-finance',
        secret: 'test-secret',
      }),
    ).toMatchObject({
      sessionId: 'apx_1',
      userContext: {
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
      allowedToolNames: ['finance.research'],
    });

    expect(() =>
      authorizeProjectExternalMcpToken({
        token,
        projectId: 24,
        serverKey: 'project-23-finance',
        secret: 'test-secret',
      }),
    ).toThrow('MCP context token project mismatch');
    expect(() =>
      authorizeProjectExternalMcpToken({
        token,
        projectId: 23,
        serverKey: 'project-23-crm',
        secret: 'test-secret',
      }),
    ).toThrow('MCP context token server not allowed');
  });

  test('forwards allowed tools/call and records platform audit', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          jsonrpc: '2.0',
          id: 'call-2',
          result: {
            content: [{ type: 'text', text: 'ok' }],
          },
        }),
    });
    global.fetch = fetchMock as any;

    const result = await handleProjectExternalMcpRpc({
      projectId: 23,
      serverKey: 'project-23-finance',
      message: {
        jsonrpc: '2.0',
        id: 'call-2',
        method: 'tools/call',
        params: { name: 'finance.research', arguments: { ticker: 'AAA' } },
      },
      userContext: {
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://finance.example.com/mcp',
      expect.objectContaining({
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'call-2',
          method: 'tools/call',
          params: { name: 'finance.research', arguments: { ticker: 'AAA' } },
        }),
      }),
    );
    expect(result).toMatchObject({
      result: {
        content: [{ type: 'text', text: 'ok' }],
      },
    });
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'mcp_tool',
        actorId: 'analyst@example.com',
        projectId: 23,
        status: 'success',
        resourceId: 'project-23-finance:finance.research',
      }),
    );
  });
});
