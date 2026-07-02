import {
  GooseAcpClient,
  callGooseAcpCustomRequest,
  callGooseAcpOnce,
  isGooseAcpSessionDbBusyError,
} from './gooseAcpClient';

const okJsonResponse = (body: any, headers?: Record<string, string>) =>
  ({
    ok: true,
    status: 200,
    headers: {
      get: (name: string) => headers?.[name] || null,
    },
    json: async () => body,
  }) as any;

const acceptedResponse = () =>
  ({
    ok: true,
    status: 202,
  }) as any;

const sseResponse = (...messages: any[]) => {
  const encoder = new TextEncoder();
  const chunks = messages.map((message) =>
    encoder.encode(`data: ${JSON.stringify(message)}\n\n`),
  );
  let nextChunkIndex = 0;
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: jest.fn().mockImplementation(async () => {
          const value = chunks[nextChunkIndex];
          nextChunkIndex += 1;
          return value ? { value, done: false } : { done: true };
        }),
      }),
    },
  } as any;
};

describe('Goose ACP client session lifecycle errors', () => {
  test('recognizes Goose session database busy errors', () => {
    expect(
      isGooseAcpSessionDbBusyError(
        new Error(
          JSON.stringify({
            code: -32603,
            message: 'Internal error',
            data: 'Failed to create session: error communicating with database: Resource temporarily unavailable (os error 11)',
          }),
        ),
      ),
    ).toBe(true);

    expect(
      isGooseAcpSessionDbBusyError(new Error('Goose ACP request 12 timed out')),
    ).toBe(false);
  });
});

describe('Goose ACP client custom requests', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('sets a keyed session system prompt through Goose custom ACP method', async () => {
    const fetchMock = jest.fn(async (_url: string, init: any = {}) => {
      if (init.method === 'POST' && !init.headers?.['Acp-Connection-Id']) {
        return okJsonResponse(
          { result: { protocolVersion: 'v1' } },
          { 'Acp-Connection-Id': 'conn-1' },
        );
      }
      if (init.method === 'GET') {
        return sseResponse({
          jsonrpc: '2.0',
          id: 2,
          result: {},
        });
      }
      return acceptedResponse();
    });
    global.fetch = fetchMock as any;

    const client = new GooseAcpClient({
      endpoint: 'http://goose:3100',
      timeoutMs: 1000,
    });

    await client.setSessionSystemPrompt({
      sessionId: 'goose_s1',
      key: 'askone-base-rules',
      text: '固定规则',
    });

    const sessionStreamGet = fetchMock.mock.calls.find(([, init]) => {
      return (
        init.method === 'GET' && init.headers?.['Acp-Session-Id'] === 'goose_s1'
      );
    });
    expect(sessionStreamGet).toBeTruthy();

    const customPost = fetchMock.mock.calls.find(([, init]) => {
      const body = JSON.parse(init.body);
      return body.method === '_goose/unstable/session/system-prompt/set';
    });
    expect(customPost).toBeTruthy();
    expect(JSON.parse(customPost![1].body)).toMatchObject({
      jsonrpc: '2.0',
      method: '_goose/unstable/session/system-prompt/set',
      params: {
        sessionId: 'goose_s1',
        mode: 'append',
        key: 'askone-base-rules',
        text: '固定规则',
      },
    });
  });

  test('sends ACP cancel notification for the active Goose session', async () => {
    const fetchMock = jest.fn(async (_url: string, init: any = {}) => {
      if (init.method === 'POST' && !init.headers?.['Acp-Connection-Id']) {
        return okJsonResponse(
          { result: { protocolVersion: 'v1' } },
          { 'Acp-Connection-Id': 'conn-2' },
        );
      }
      return acceptedResponse();
    });
    global.fetch = fetchMock as any;

    const client = new GooseAcpClient({
      endpoint: 'http://goose:3100',
      timeoutMs: 1000,
    });

    await client.cancelSession('goose_s2');

    const cancelPost = fetchMock.mock.calls.find(([, init]) => {
      const body = JSON.parse(init.body);
      return body.method === 'session/cancel';
    });
    expect(cancelPost).toBeTruthy();
    expect(JSON.parse(cancelPost![1].body)).toMatchObject({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: {
        sessionId: 'goose_s2',
      },
    });
  });

  test('lists tools through Goose custom ACP method', async () => {
    const fetchMock = jest.fn(async (_url: string, init: any = {}) => {
      if (init.method === 'POST' && !init.headers?.['Acp-Connection-Id']) {
        return okJsonResponse(
          { result: { protocolVersion: 'v1' } },
          { 'Acp-Connection-Id': 'conn-3' },
        );
      }
      if (init.method === 'GET') {
        return sseResponse({
          jsonrpc: '2.0',
          id: 2,
          result: {
            tools: [{ name: 'askdata.query' }, { name: 'presentation.deck' }],
          },
        });
      }
      return acceptedResponse();
    });
    global.fetch = fetchMock as any;

    const client = new GooseAcpClient({
      endpoint: 'http://goose:3100',
      timeoutMs: 1000,
    });
    const tools = await client.listTools('goose_new_1');

    expect(tools).toEqual([
      { name: 'askdata.query' },
      { name: 'presentation.deck' },
    ]);
    const toolsListPost = fetchMock.mock.calls.find(([, init]) => {
      if (!init?.body) return false;
      return JSON.parse(init.body).method === '_goose/unstable/tools/list';
    });
    expect(toolsListPost).toBeTruthy();
    expect(JSON.parse(toolsListPost![1].body)).toMatchObject({
      jsonrpc: '2.0',
      method: '_goose/unstable/tools/list',
      params: {
        sessionId: 'goose_new_1',
      },
    });
  });

  test('sends project and model metadata when creating a Goose session', async () => {
    const fetchMock = jest.fn(async (_url: string, init: any = {}) => {
      if (init.method === 'POST' && !init.headers?.['Acp-Connection-Id']) {
        return okJsonResponse(
          { result: { protocolVersion: 'v1' } },
          { 'Acp-Connection-Id': 'conn-meta' },
        );
      }
      if (init.method === 'GET') {
        return sseResponse({
          jsonrpc: '2.0',
          id: 2,
          result: { sessionId: 'goose_meta_1' },
        });
      }
      return acceptedResponse();
    });
    global.fetch = fetchMock as any;

    const client = new GooseAcpClient({
      endpoint: 'http://goose:3100',
      timeoutMs: 1000,
    });
    await client.newSession({
      cwd: '/workspace',
      mcpServers: [],
      meta: {
        projectId: '23',
        provider: 'custom_askone_default',
        model: 'openai/MiniMax-M2.7-highspeed',
      },
    });

    const newSessionPost = fetchMock.mock.calls.find(([, init]) => {
      if (!init?.body) return false;
      return JSON.parse(init.body).method === 'session/new';
    });
    expect(newSessionPost).toBeTruthy();
    expect(JSON.parse(newSessionPost![1].body)).toMatchObject({
      method: 'session/new',
      params: {
        cwd: '/workspace',
        _meta: {
          projectId: '23',
          provider: 'custom_askone_default',
          model: 'openai/MiniMax-M2.7-highspeed',
        },
      },
    });
  });

  test('sends generic Goose custom requests', async () => {
    const fetchMock = jest.fn(async (_url: string, init: any = {}) => {
      if (init.method === 'POST' && !init.headers?.['Acp-Connection-Id']) {
        return okJsonResponse(
          { result: { protocolVersion: 'v1' } },
          { 'Acp-Connection-Id': 'conn-custom' },
        );
      }
      if (init.method === 'GET') {
        return sseResponse({
          jsonrpc: '2.0',
          id: 2,
          result: { providerId: 'custom_askone_default' },
        });
      }
      return acceptedResponse();
    });
    global.fetch = fetchMock as any;

    await callGooseAcpCustomRequest({
      endpoint: 'http://goose:3100',
      method: '_goose/providers/custom/read',
      params: { providerId: 'custom_askone_default' },
      timeoutMs: 1000,
    });

    const customPost = fetchMock.mock.calls.find(([, init]) => {
      if (!init?.body) return false;
      return JSON.parse(init.body).method === '_goose/providers/custom/read';
    });
    expect(customPost).toBeTruthy();
    expect(JSON.parse(customPost![1].body)).toMatchObject({
      method: '_goose/providers/custom/read',
      params: { providerId: 'custom_askone_default' },
    });
  });

  test('lists tools once for a newly created Goose session when requested', async () => {
    jest
      .spyOn(GooseAcpClient.prototype, 'initialize')
      .mockResolvedValue({ result: { protocolVersion: 'v1' } } as any);
    jest
      .spyOn(GooseAcpClient.prototype, 'newSession')
      .mockResolvedValue({ result: { sessionId: 'goose_new_1' } } as any);
    const listToolsSpy = jest
      .spyOn(GooseAcpClient.prototype, 'listTools')
      .mockResolvedValue([
        { name: 'askdata.query' },
        { name: 'presentation.deck' },
      ]);
    jest.spyOn(GooseAcpClient.prototype, 'prompt').mockResolvedValue({
      sessionId: 'goose_new_1',
      createdSession: true,
      response: { result: {} },
      notifications: [],
      text: '完成',
    } as any);
    jest.spyOn(GooseAcpClient.prototype, 'close').mockImplementation();

    const result = await callGooseAcpOnce({
      endpoint: 'http://goose:3100',
      cwd: '/workspace/sessions/apx_tools',
      text: '列一下工具',
      toolListCheck: 'created-session',
    });

    expect(listToolsSpy).toHaveBeenCalledWith('goose_new_1');
    expect(result.toolList).toEqual([
      { name: 'askdata.query' },
      { name: 'presentation.deck' },
    ]);
  });

  test('falls back to the full prompt when session system prompt is unavailable', async () => {
    jest
      .spyOn(GooseAcpClient.prototype, 'initialize')
      .mockResolvedValue({ result: { protocolVersion: 'v1' } } as any);
    jest
      .spyOn(GooseAcpClient.prototype, 'newSession')
      .mockResolvedValue({ result: { sessionId: 'goose_new_2' } } as any);
    jest
      .spyOn(GooseAcpClient.prototype, 'setSessionSystemPrompt')
      .mockRejectedValue(new Error('method not found'));
    const promptSpy = jest
      .spyOn(GooseAcpClient.prototype, 'prompt')
      .mockResolvedValue({
        sessionId: 'goose_new_2',
        createdSession: true,
        response: { result: {} },
        notifications: [],
        text: '完成',
      } as any);
    jest.spyOn(GooseAcpClient.prototype, 'close').mockImplementation();

    const result = await callGooseAcpOnce({
      endpoint: 'http://goose:3100',
      cwd: '/workspace/sessions/apx_prompt_fallback',
      sessionSystemPrompts: [
        {
          key: 'askone-native-runtime-rules-v1',
          text: '固定规则',
        },
      ],
      text: ({ sessionSystemPromptApplied }) =>
        sessionSystemPromptApplied ? '短 prompt' : '完整 prompt',
    });

    expect(promptSpy).toHaveBeenCalledWith({
      sessionId: 'goose_new_2',
      text: '完整 prompt',
      createdSession: true,
    });
    expect(result.sessionSystemPromptApplied).toBe(false);
    expect(result.sessionSystemPromptError).toBe('method not found');
  });

  test('does not forward load-session replay notifications as live prompt progress', async () => {
    jest
      .spyOn(GooseAcpClient.prototype, 'initialize')
      .mockResolvedValue({ result: { protocolVersion: 'v1' } } as any);
    jest
      .spyOn(GooseAcpClient.prototype, 'loadSession')
      .mockImplementation(async function (this: any) {
        this.onNotification?.({
          method: 'session/update',
          params: {
            update: {
              sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: '旧回答回放' },
            },
          },
        });
        return { result: { sessionId: 'goose_existing' } } as any;
      });
    jest
      .spyOn(GooseAcpClient.prototype, 'prompt')
      .mockImplementation(async function (this: any) {
        this.onNotification?.({
          method: 'session/update',
          params: {
            update: {
              sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: '新回答片段' },
            },
          },
        });
        return {
          sessionId: 'goose_existing',
          createdSession: false,
          response: { result: {} },
          notifications: [],
          text: '新回答片段',
        } as any;
      });
    jest.spyOn(GooseAcpClient.prototype, 'close').mockImplementation();
    const onNotification = jest.fn();

    await callGooseAcpOnce({
      endpoint: 'http://goose:3100',
      sessionId: 'goose_existing',
      cwd: '/workspace/sessions/apx_existing',
      text: '继续',
      onNotification,
    });

    expect(onNotification).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onNotification.mock.calls)).toContain('新回答片段');
    expect(JSON.stringify(onNotification.mock.calls)).not.toContain(
      '旧回答回放',
    );
  });
});
