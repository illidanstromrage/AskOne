import handler from './askone';
import { callAskDataTool } from '@/pages/api/internal/mcp/tools/call';
import { recordAuditEvent } from '@/lib/audit';
import {
  assertProjectToolAllowed,
  evaluateProjectToolAccess,
} from '@/server/runtimeTools/projectToolAccess';
import { assertMcpProjectModuleAccess } from '@/server/mcpAuthorization';
import { signMcpContextToken } from '@/server/mcpContextToken';

jest.mock('@/pages/api/internal/mcp/tools/call', () => ({
  callAskDataTool: jest.fn(),
}));

jest.mock('@/lib/audit', () => ({
  recordAuditEvent: jest.fn(),
}));

jest.mock('@/server/runtimeTools/projectToolAccess', () => ({
  assertProjectToolAllowed: jest.fn(),
  evaluateProjectToolAccess: jest.fn(),
}));

jest.mock('@/server/mcpAuthorization', () => ({
  assertMcpProjectModuleAccess: jest.fn(),
}));

jest.mock('@/server/projectMcpRegistry', () => ({
  toPublicAskOneToolName: jest.fn((tool: string) =>
    String(tool || '').replace(/^askdata\./, ''),
  ),
}));

const mockCallAskDataTool = callAskDataTool as jest.Mock;
const mockRecordAuditEvent = recordAuditEvent as jest.Mock;
const mockAssertProjectToolAllowed = assertProjectToolAllowed as jest.Mock;
const mockEvaluateProjectToolAccess = evaluateProjectToolAccess as jest.Mock;
const mockAssertMcpProjectModuleAccess =
  assertMcpProjectModuleAccess as jest.Mock;

const createResponse = () => {
  const response: any = {
    statusCode: 200,
    body: undefined,
    headers: {} as Record<string, any>,
    chunks: [] as string[],
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(payload: any) {
      response.body = payload;
      return response;
    },
    end(payload?: any) {
      if (payload !== undefined) response.body = payload;
      return response;
    },
    setHeader(name: string, value: any) {
      response.headers[name] = value;
      return response;
    },
    writeHead(code: number, headers: Record<string, any>) {
      response.statusCode = code;
      response.headers = { ...response.headers, ...headers };
      return response;
    },
    write(chunk: string) {
      response.chunks.push(chunk);
      return response;
    },
  };
  return response;
};

const signAskOneToken = (allowedTools: string[]) =>
  signMcpContextToken(
    {
      projectId: 23,
      sessionId: 'apx_1',
      userId: 'u1',
      userEmail: 'analyst@example.com',
      userRoles: ['analyst'],
      allowedServerKeys: ['askone'],
      allowedTools,
      ttlMs: 60000,
    },
    'test-context-secret',
  );

describe('AskOne MCP API context token authorization', () => {
  const originalContextSecret = process.env.MCP_CONTEXT_TOKEN_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.MCP_CONTEXT_TOKEN_SECRET = 'test-context-secret';
    mockAssertMcpProjectModuleAccess.mockResolvedValue(undefined);
    mockEvaluateProjectToolAccess.mockImplementation(async ({ tool }) => ({
      allowed: true,
      toolId: tool,
      policy: null,
      reason: 'allowed',
      statusCode: 200,
      governance: { timeoutMs: 30000, maxArtifactSizeMb: 16 },
    }));
    mockAssertProjectToolAllowed.mockImplementation(async ({ tool }) => ({
      allowed: true,
      toolId: tool,
      policy: null,
      reason: 'allowed',
      statusCode: 200,
      governance: { timeoutMs: 30000, maxArtifactSizeMb: 16 },
    }));
    mockRecordAuditEvent.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalContextSecret === undefined) {
      delete process.env.MCP_CONTEXT_TOKEN_SECRET;
    } else {
      process.env.MCP_CONTEXT_TOKEN_SECRET = originalContextSecret;
    }
  });

  test('filters tools/list through the project-scoped context token allowlist', async () => {
    const req: any = {
      method: 'POST',
      query: { projectId: '23', tools: 'metadata,query' },
      headers: {
        'x-askdata-context-token': signAskOneToken(['askdata.query']),
      },
      body: {
        jsonrpc: '2.0',
        id: 'list-1',
        method: 'tools/list',
        params: {},
      },
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      result: { tools: [{ name: 'query' }] },
    });
    expect(JSON.stringify(res.body)).not.toContain('"metadata"');
    expect(mockAssertMcpProjectModuleAccess).toHaveBeenCalledWith({
      projectId: 23,
      module: 'ask',
      userContext: {
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
    });
  });

  test('blocks tools/call when the context token does not allow that AskOne tool', async () => {
    const req: any = {
      method: 'POST',
      query: { projectId: '23' },
      headers: {
        'x-askdata-context-token': signAskOneToken(['askdata.query']),
      },
      body: {
        jsonrpc: '2.0',
        id: 'call-1',
        method: 'tools/call',
        params: { name: 'metadata', arguments: { question: '有哪些表' } },
      },
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockAssertProjectToolAllowed).not.toHaveBeenCalled();
    expect(mockCallAskDataTool).not.toHaveBeenCalled();
    expect(res.body).toMatchObject({
      result: {
        isError: true,
        structuredContent: {
          ok: false,
          error: 'MCP context token does not allow tool askdata.metadata',
        },
      },
    });
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'analyst@example.com',
        projectId: 23,
        status: 'blocked',
        resourceId: 'askdata.metadata',
      }),
    );
  });
});
