import axios from 'axios';
import { callNativeGoose } from './runtime';
import { callGooseAcpOnce } from './gooseAcpClient';
import { verifyMcpContextToken } from '@/server/mcpContextToken';

jest.mock('axios', () => ({
  post: jest.fn(async () => ({ data: { ok: true } })),
}));

jest.mock('./gooseAcpClient', () => ({
  callGooseAcpOnce: jest.fn(),
  GooseAcpClient: jest.fn().mockImplementation(() => ({
    cancelSession: jest.fn(),
    close: jest.fn(),
  })),
}));

const buildPayload = ({
  projectId,
  userId,
  userEmail,
  sessionId,
  gooseSessionId,
  askOneToolNames,
  externalServer,
}: {
  projectId: number;
  userId: string;
  userEmail: string;
  sessionId: string;
  gooseSessionId: string;
  askOneToolNames: string[];
  externalServer?: any;
}) => ({
  question: 'askdata_pg.stock_demo.daily_prices 有几条数据？',
  projectId,
  sessionId,
  gooseSessionId,
  runtimeKey: `user-${userId}-project-${projectId}`,
  runtimeEndpoint: 'http://runtime-node:3100',
  userId,
  userEmail,
  userRoles: ['analyst'],
  llmProfile: 'default_generation',
  llm: {
    provider: 'openai',
    model: 'gpt-test',
    apiBase: 'https://llm.example/v1',
  },
  context: {
    projectId,
    userId,
    executionMode: 'askPlus',
    projectMcp: {
      askOneToolNames,
      enabledServers: askOneToolNames.map((toolName) => ({
        key: `askdata-project-${projectId}-${toolName.split('.').pop()}`,
        type: 'datasource',
        status: 'ready',
        toolNames: [toolName],
      })),
      externalServers: externalServer ? [externalServer] : [],
      enabledSkills:
        projectId === 23
          ? ['askone-data-analyst']
          : ['askone-metadata-grounding'],
    },
    enabledTools:
      projectId === 23 ? [{ toolId: 'askdata.python', enabled: true }] : [],
    toolPolicy:
      projectId === 23 ? [{ toolId: 'askdata.python', enabled: true }] : [],
  },
});

describe('Ask+ runtime concurrency isolation', () => {
  const originalExecutionInGoose = process.env.ASK_PLUS_EXECUTION_IN_GOOSE;
  const originalContextSecret = process.env.MCP_CONTEXT_TOKEN_SECRET;
  const originalInternalToken = process.env.INTERNAL_MCP_TOKEN;
  const originalExternalMode = process.env.ASK_PLUS_EXTERNAL_MCP_MODE;
  const originalWebBase = process.env.ASKONE_WEB_INTERNAL_BASE_URL;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ASK_PLUS_EXECUTION_IN_GOOSE = 'true';
    process.env.MCP_CONTEXT_TOKEN_SECRET = 'test-context-secret';
    process.env.INTERNAL_MCP_TOKEN = 'test-internal-token';
    delete process.env.ASK_PLUS_EXTERNAL_MCP_MODE;
    process.env.ASKONE_WEB_INTERNAL_BASE_URL = 'http://web:3000';
    (callGooseAcpOnce as jest.Mock).mockImplementation(async (request) => {
      await new Promise((resolve) =>
        setTimeout(resolve, request.sessionId === 'goose-a' ? 15 : 1),
      );
      return {
        sessionId: request.sessionId,
        requestedSessionId: request.sessionId,
        createdSession: false,
        loadedSession: true,
        sessionSystemPromptApplied: true,
        notifications: [],
        text: '分析完成',
        response: { result: { stopReason: 'end_turn' } },
        toolList: [],
        acpConnectionReused: false,
        acpConnectionPoolEnabled: false,
      };
    });
  });

  afterEach(() => {
    if (originalExecutionInGoose === undefined) {
      delete process.env.ASK_PLUS_EXECUTION_IN_GOOSE;
    } else {
      process.env.ASK_PLUS_EXECUTION_IN_GOOSE = originalExecutionInGoose;
    }
    if (originalContextSecret === undefined) {
      delete process.env.MCP_CONTEXT_TOKEN_SECRET;
    } else {
      process.env.MCP_CONTEXT_TOKEN_SECRET = originalContextSecret;
    }
    if (originalInternalToken === undefined) {
      delete process.env.INTERNAL_MCP_TOKEN;
    } else {
      process.env.INTERNAL_MCP_TOKEN = originalInternalToken;
    }
    if (originalExternalMode === undefined) {
      delete process.env.ASK_PLUS_EXTERNAL_MCP_MODE;
    } else {
      process.env.ASK_PLUS_EXTERNAL_MCP_MODE = originalExternalMode;
    }
    if (originalWebBase === undefined) {
      delete process.env.ASKONE_WEB_INTERNAL_BASE_URL;
    } else {
      process.env.ASKONE_WEB_INTERNAL_BASE_URL = originalWebBase;
    }
  });

  test('keeps concurrent Ask+ runs isolated by project, user, session, tools, and MCP tokens', async () => {
    const externalServer = {
      key: 'project-23-finance',
      endpoint: 'https://finance.example.com/mcp',
      transport: 'http',
      authType: 'none',
      toolNames: ['finance.research'],
    };
    const project23Payload = buildPayload({
      projectId: 23,
      userId: 'user-a',
      userEmail: 'a@example.com',
      sessionId: 'apx-shared',
      gooseSessionId: 'goose-a',
      askOneToolNames: ['askdata.metadata', 'askdata.query'],
      externalServer,
    });
    const project24Payload = buildPayload({
      projectId: 24,
      userId: 'user-b',
      userEmail: 'b@example.com',
      sessionId: 'apx-shared',
      gooseSessionId: 'goose-b',
      askOneToolNames: ['askdata.metadata'],
    });

    const results = await Promise.all([
      callNativeGoose(project23Payload),
      callNativeGoose(project24Payload),
    ]);

    expect(results.map((result) => result.gooseSessionId).sort()).toEqual([
      'goose-a',
      'goose-b',
    ]);

    const workspaceEnsures = (axios.post as jest.Mock).mock.calls.map(
      ([url, body]) => ({ url, body }),
    );
    expect(workspaceEnsures).toEqual(
      expect.arrayContaining([
        {
          url: 'http://runtime-node:3310/workspace/ensure',
          body: expect.objectContaining({
            cwd: '/workspace/projects/23/users/user-a/sessions/apx-shared',
            projectId: 23,
            userId: 'user-a',
            sessionId: 'apx-shared',
          }),
        },
        {
          url: 'http://runtime-node:3310/workspace/ensure',
          body: expect.objectContaining({
            cwd: '/workspace/projects/24/users/user-b/sessions/apx-shared',
            projectId: 24,
            userId: 'user-b',
            sessionId: 'apx-shared',
          }),
        },
      ]),
    );

    const calls = (callGooseAcpOnce as jest.Mock).mock.calls.map(
      ([request]) => request,
    );
    const project23Call = calls.find((call) => call.sessionId === 'goose-a');
    const project24Call = calls.find((call) => call.sessionId === 'goose-b');
    expect(project23Call.cwd).toBe(
      '/workspace/projects/23/users/user-a/sessions/apx-shared',
    );
    expect(project24Call.cwd).toBe(
      '/workspace/projects/24/users/user-b/sessions/apx-shared',
    );
    expect(project23Call.cwd).not.toBe(project24Call.cwd);

    const askOne23 = project23Call.mcpServers.find(
      (server: any) => server.name === 'askone',
    );
    const askOne24 = project24Call.mcpServers.find(
      (server: any) => server.name === 'askone',
    );
    expect(askOne23.url).toContain('projectId=23');
    expect(askOne23.url).toContain('tools=metadata%2Cquery%2Cpython');
    expect(askOne24.url).toContain('projectId=24');
    expect(askOne24.url).toContain('tools=metadata');
    expect(askOne24.url).not.toContain('query');
    expect(askOne24.url).not.toContain('python');

    const readHeader = (server: any, name: string) =>
      server.headers.find((header: any) => header.name === name)?.value;
    expect(
      verifyMcpContextToken(
        readHeader(askOne23, 'x-askdata-context-token'),
        'test-context-secret',
      ),
    ).toMatchObject({
      projectId: 23,
      sessionId: 'apx-shared',
      userId: 'user-a',
      userEmail: 'a@example.com',
      allowedServerKeys: [
        'askdata-project-23-metadata',
        'askdata-project-23-query',
      ],
      allowedTools: ['askdata.metadata', 'askdata.query', 'askdata.python'],
    });
    expect(
      verifyMcpContextToken(
        readHeader(askOne24, 'x-askdata-context-token'),
        'test-context-secret',
      ),
    ).toMatchObject({
      projectId: 24,
      sessionId: 'apx-shared',
      userId: 'user-b',
      userEmail: 'b@example.com',
      allowedServerKeys: ['askdata-project-24-metadata'],
      allowedTools: ['askdata.metadata'],
    });

    const external23 = project23Call.mcpServers.find(
      (server: any) => server.name === 'project-23-finance',
    );
    expect(external23.url).toBe(
      'http://web:3000/api/mcp/project-external/project-23-finance?projectId=23',
    );
    expect(
      verifyMcpContextToken(
        String(readHeader(external23, 'Authorization')).replace(
          /^Bearer\s+/,
          '',
        ),
        'test-context-secret',
      ),
    ).toMatchObject({
      projectId: 23,
      userId: 'user-a',
      allowedServerKeys: ['project-23-finance'],
      allowedTools: ['finance.research'],
    });
    expect(
      project24Call.mcpServers.some(
        (server: any) => server.name === 'project-23-finance',
      ),
    ).toBe(false);
  });
});
