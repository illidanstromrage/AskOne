const {
  createGooseAcpContractSmoke,
  createMcpContractSmoke,
  normalizeBaseUrl,
} = require('./goose-acp-contract-smoke-lib');

const response = ({
  ok = true,
  status = 200,
  body = {},
  headers = {},
  text,
  streamText,
} = {}) => ({
  ok,
  status,
  headers: {
    get: (name) => headers[String(name).toLowerCase()] || null,
  },
  body:
    streamText === undefined
      ? undefined
      : {
          getReader: () => {
            let sent = false;
            return {
              read: async () => {
                if (sent) return { done: true };
                sent = true;
                return {
                  done: false,
                  value: new TextEncoder().encode(streamText),
                };
              },
              releaseLock: () => {},
            };
          },
        },
  json: async () => body,
  text: async () => (text === undefined ? JSON.stringify(body) : text),
});

describe('goose ACP contract smoke helpers', () => {
  test('normalizes base URLs without trailing slash', () => {
    expect(normalizeBaseUrl('http://goose:3100/')).toBe('http://goose:3100');
  });

  test('checks health, initializes ACP, creates and reloads a session', async () => {
    const calls = [];
    const fetchMock = jest.fn(async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url, method: options.method || 'GET', headers: options.headers || {}, body });
      if (url === 'http://goose:3100/health') {
        return response({ body: { status: 'ok' } });
      }
      if (body?.method === 'initialize') {
        return response({
          headers: { 'acp-connection-id': 'conn-1' },
          body: { jsonrpc: '2.0', id: body.id, result: { protocolVersion: 'v1' } },
        });
      }
      if (body?.method === 'session/new') {
        return response({
          body: { jsonrpc: '2.0', id: body.id, result: { sessionId: 'goose-session-1' } },
        });
      }
      if (body?.method === 'session/load') {
        return response({
          body: { jsonrpc: '2.0', id: body.id, result: { sessionId: body.params.sessionId } },
        });
      }
      if (body?.method === '_goose/unstable/tools/list') {
        return response({
          body: { jsonrpc: '2.0', id: body.id, result: { tools: [] } },
        });
      }
      if (body?.method === 'session/cancel') {
        return response({ status: 202, body: '' });
      }
      throw new Error(`unexpected request ${body?.method || url}`);
    });

    const summary = await createGooseAcpContractSmoke({
      baseUrl: 'http://goose:3100/',
      fetchImpl: fetchMock,
      cwd: '/workspace/smoke',
      prompt: '',
    });

    expect(summary).toMatchObject({
      ok: true,
      endpoint: 'http://goose:3100',
      connectionId: 'conn-1',
      sessionId: 'goose-session-1',
    });
    expect(summary.steps.map((step) => step.name)).toEqual([
      'health',
      'initialize',
      'session/new',
      'session/load',
      'tools/list',
      'session/cancel',
    ]);
    expect(calls.find((call) => call.body?.method === 'session/new')).toMatchObject({
      url: 'http://goose:3100/acp',
      headers: expect.objectContaining({
        'Acp-Connection-Id': 'conn-1',
      }),
    });
  });

  test('fails initialize when Goose does not return an ACP connection id', async () => {
    const fetchMock = jest.fn(async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      if (url.endsWith('/health')) return response({ body: { status: 'ok' } });
      if (body?.method === 'initialize') {
        return response({
          body: { jsonrpc: '2.0', id: body.id, result: {} },
        });
      }
      return response();
    });

    await expect(
      createGooseAcpContractSmoke({
        baseUrl: 'http://goose:3100',
        fetchImpl: fetchMock,
      }),
    ).rejects.toThrow('initialize missing Acp-Connection-Id');
  });

  test('waits for session-scoped SSE responses after session/load', async () => {
    const fetchMock = jest.fn(async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      if (url.endsWith('/health')) return response({ body: { status: 'ok' } });
      if (options.method === 'GET' && options.headers?.['Acp-Session-Id']) {
        return response({
          streamText: [
            'data: {"jsonrpc":"2.0","id":3,"result":{"sessionId":"goose-session-1"}}',
            '',
            'data: {"jsonrpc":"2.0","id":4,"result":{"tools":[]}}',
            '',
          ].join('\n'),
        });
      }
      if (body?.method === 'initialize') {
        return response({
          headers: { 'acp-connection-id': 'conn-1' },
          body: { jsonrpc: '2.0', id: body.id, result: {} },
        });
      }
      if (body?.method === 'session/new') {
        return response({
          body: {
            jsonrpc: '2.0',
            id: body.id,
            result: { sessionId: 'goose-session-1' },
          },
        });
      }
      if (body?.method === 'session/load') return response({ status: 202 });
      if (body?.method === '_goose/unstable/tools/list') {
        return response({ status: 202 });
      }
      if (body?.method === 'session/cancel') return response({ status: 202 });
      return response();
    });

    await expect(
      createGooseAcpContractSmoke({
        baseUrl: 'http://goose:3100',
        fetchImpl: fetchMock,
      }),
    ).resolves.toMatchObject({
      ok: true,
      sessionId: 'goose-session-1',
    });
    expect(
      fetchMock.mock.calls.some(
        ([url, options]) =>
          url === 'http://goose:3100/acp' &&
          options.method === 'GET' &&
      options.headers?.['Acp-Session-Id'] === 'goose-session-1',
      ),
    ).toBe(true);
  });

  test('closes ACP SSE streams after a successful smoke run', async () => {
    const signals = [];
    const fetchMock = jest.fn(async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      if (options.method === 'GET') {
        signals.push(options.signal);
        return {
          ...response(),
          body: {
            getReader: () => ({
              read: () => new Promise(() => {}),
              releaseLock: () => {},
            }),
          },
        };
      }
      if (url.endsWith('/health')) return response({ body: { status: 'ok' } });
      if (body?.method === 'initialize') {
        return response({
          headers: { 'acp-connection-id': 'conn-1' },
          body: { jsonrpc: '2.0', id: body.id, result: {} },
        });
      }
      if (body?.method === 'session/new') {
        return response({
          body: {
            jsonrpc: '2.0',
            id: body.id,
            result: { sessionId: 'goose-session-1' },
          },
        });
      }
      if (body?.method === 'session/load') {
        return response({
          body: { jsonrpc: '2.0', id: body.id, result: {} },
        });
      }
      if (body?.method === '_goose/unstable/tools/list') {
        return response({
          body: { jsonrpc: '2.0', id: body.id, result: { tools: [] } },
        });
      }
      if (body?.method === 'session/cancel') return response({ status: 202 });
      return response();
    });

    await createGooseAcpContractSmoke({
      baseUrl: 'http://goose:3100',
      fetchImpl: fetchMock,
    });

    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  test('explains missing Goose custom ACP methods', async () => {
    const fetchMock = jest.fn(async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      if (url.endsWith('/health')) return response({ body: { status: 'ok' } });
      if (body?.method === 'initialize') {
        return response({
          headers: { 'acp-connection-id': 'conn-1' },
          body: { jsonrpc: '2.0', id: body.id, result: {} },
        });
      }
      if (body?.method === 'session/new') {
        return response({
          body: {
            jsonrpc: '2.0',
            id: body.id,
            result: { sessionId: 'goose-session-1' },
          },
        });
      }
      if (body?.method === 'session/load') {
        return response({
          body: { jsonrpc: '2.0', id: body.id, result: {} },
        });
      }
      if (body?.method === '_goose/unstable/tools/list') {
        return response({
          body: {
            jsonrpc: '2.0',
            id: body.id,
            error: { code: -32601, message: 'Method not found' },
          },
        });
      }
      if (body?.method === 'session/cancel') return response({ status: 202 });
      return response();
    });

    await expect(
      createGooseAcpContractSmoke({
        baseUrl: 'http://goose:3100',
        fetchImpl: fetchMock,
      }),
    ).rejects.toThrow('not a desktop Goose.app/goosed agent');
  });

  test('checks MCP initialize and tools/list contract', async () => {
    const fetchMock = jest.fn(async (_url, options = {}) => {
      const body = JSON.parse(options.body);
      if (body.method === 'initialize') {
        return response({
          body: {
            jsonrpc: '2.0',
            id: body.id,
            result: { capabilities: { tools: {} } },
          },
        });
      }
      if (body.method === 'tools/list') {
        return response({
          body: {
            jsonrpc: '2.0',
            id: body.id,
            result: { tools: [{ name: 'metadata', inputSchema: {} }] },
          },
        });
      }
      throw new Error(`unexpected MCP method ${body.method}`);
    });

    await expect(
      createMcpContractSmoke({
        url: 'http://web:3000/api/mcp/askone?projectId=23',
        headers: { Authorization: 'Bearer token' },
        fetchImpl: fetchMock,
      }),
    ).resolves.toMatchObject({
      ok: true,
      toolNames: ['metadata'],
    });
  });
});
