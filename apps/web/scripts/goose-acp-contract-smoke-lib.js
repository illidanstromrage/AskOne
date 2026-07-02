const ACP_CONNECTION_HEADER = 'Acp-Connection-Id';
const ACP_SESSION_HEADER = 'Acp-Session-Id';

const normalizeBaseUrl = (value) => String(value || '').replace(/\/$/, '');

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const readBody = async (response) => {
  try {
    return await response.json();
  } catch {
    try {
      return await response.text();
    } catch {
      return null;
    }
  }
};

const assertOk = (condition, message, detail) => {
  if (condition) return;
  const error = new Error(message);
  error.detail = detail;
  throw error;
};

const formatJsonRpcErrorMessage = (method, error) => {
  const base = `${method} returned JSON-RPC error`;
  if (error?.code === -32601 && String(method).startsWith('_goose/')) {
    return `${base}: ${method} is not available. Verify GOOSE_ACP_SMOKE_URL points at the AskOne platform Goose runtime built with goose serve, not a desktop Goose.app/goosed agent or a Goose build missing AskOne-required custom ACP methods.`;
  }
  return base;
};

const createRpcIdFactory = () => {
  let id = 0;
  return () => {
    id += 1;
    return id;
  };
};

const makeJsonRpc = (id, method, params = {}) => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
});

const parseSseEvents = (text) =>
  String(text || '')
    .split('\n\n')
    .map((event) =>
      event
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n'),
    )
    .filter(Boolean)
    .map((data) => {
      try {
        return JSON.parse(data);
      } catch {
        return null;
      }
    })
    .filter(Boolean);

const createAcpTransport = ({
  baseUrl,
  fetchImpl = fetch,
  timeoutMs = 15000,
}) => {
  const endpoint = `${normalizeBaseUrl(baseUrl)}/acp`;
  const nextId = createRpcIdFactory();
  const pending = new Map();
  const streamKeys = new Set();
  const streamAborters = new Map();
  const receivedMessages = [];
  let connectionId = '';

  const waitForRpcResponse = async (id) => {
    const direct = pending.get(id);
    if (direct) {
      pending.delete(id);
      return direct;
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const index = receivedMessages.findIndex((message) => message.id === id);
      if (index >= 0) {
        const [message] = receivedMessages.splice(index, 1);
        return message;
      }
      await sleep(50);
    }
    throw new Error(`ACP response ${id} not received`);
  };

  const appendSseEvents = (text) => {
    for (const message of parseSseEvents(text)) {
      receivedMessages.push(message);
    }
  };

  const consumeStream = async (body) => {
    if (!body || typeof body.getReader !== 'function') return;
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        buffer += decoder.decode(result.value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';
        appendSseEvents(chunks.join('\n\n'));
      }
      buffer += decoder.decode();
      appendSseEvents(buffer);
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Some fetch implementations do not require releasing the lock.
      }
    }
  };

  const openStream = (sessionId) => {
    const key = sessionId || '__connection__';
    if (streamKeys.has(key)) return;
    streamKeys.add(key);
    const aborter = new AbortController();
    streamAborters.set(key, aborter);
    fetchImpl(endpoint, {
      method: 'GET',
      signal: aborter.signal,
      headers: {
        Accept: 'text/event-stream',
        ...(connectionId ? { [ACP_CONNECTION_HEADER]: connectionId } : {}),
        ...(sessionId ? { [ACP_SESSION_HEADER]: sessionId } : {}),
      },
    })
      .catch(() => null)
      .then(async (response) => {
        if (!response || !response.ok || !response.body) return;
        await consumeStream(response.body);
      })
      .catch(() => undefined)
      .finally(() => {
        streamAborters.delete(key);
      });
  };

  const initialize = async () => {
    const id = nextId();
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(
        makeJsonRpc(id, 'initialize', {
          protocolVersion: 'v1',
          clientCapabilities: {},
          clientInfo: {
            name: 'askone-goose-contract-smoke',
            version: '0.1.0',
          },
        }),
      ),
    });
    const body = await readBody(response);
    assertOk(response.ok, `initialize failed: HTTP ${response.status}`, body);
    connectionId = response.headers?.get?.(ACP_CONNECTION_HEADER) || '';
    assertOk(connectionId, 'initialize missing Acp-Connection-Id', body);
    assertJsonRpcResult(body, id, 'initialize');
    openStream();
    return { body, connectionId };
  };

  const request = async (method, params = {}, sessionId) => {
    if (sessionId) openStream(sessionId);
    const id = nextId();
    const rpc = makeJsonRpc(id, method, params);
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        [ACP_CONNECTION_HEADER]: connectionId,
        ...(sessionId ? { [ACP_SESSION_HEADER]: sessionId } : {}),
      },
      body: JSON.stringify(rpc),
    });
    const body = response.status === 202 ? null : await readBody(response);
    assertOk(
      response.status === 202 || response.ok,
      `${method} failed: HTTP ${response.status}`,
      body,
    );
    if (body && body.id === id) {
      assertJsonRpcResult(body, id, method);
      return body;
    }
    const waited = await waitForRpcResponse(id);
    assertJsonRpcResult(waited, id, method);
    return waited;
  };

  const notify = async (method, params = {}, sessionId) => {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        [ACP_CONNECTION_HEADER]: connectionId,
        ...(sessionId ? { [ACP_SESSION_HEADER]: sessionId } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method,
        params,
      }),
    });
    const body = response.status === 202 ? null : await readBody(response);
    assertOk(
      response.status === 202 || response.ok,
      `${method} failed: HTTP ${response.status}`,
      body,
    );
    return body;
  };

  const close = () => {
    for (const aborter of streamAborters.values()) {
      aborter.abort();
    }
    streamAborters.clear();
    streamKeys.clear();
  };

  return {
    initialize,
    request,
    notify,
    close,
    get connectionId() {
      return connectionId;
    },
  };
};

const assertJsonRpcResult = (body, id, method) => {
  assertOk(body && body.jsonrpc === '2.0', `${method} returned non JSON-RPC`, body);
  assertOk(body.id === id, `${method} returned mismatched JSON-RPC id`, body);
  assertOk(!body.error, formatJsonRpcErrorMessage(method, body.error), body.error);
  assertOk(body.result !== undefined, `${method} returned no result`, body);
};

const timedStep = async (steps, name, fn) => {
  const startedAt = Date.now();
  const result = await fn();
  steps.push({ name, durationMs: Date.now() - startedAt });
  return result;
};

const createGooseAcpContractSmoke = async ({
  baseUrl,
  fetchImpl = fetch,
  cwd = '/workspace',
  prompt = '',
  timeoutMs = 15000,
} = {}) => {
  const endpoint = normalizeBaseUrl(baseUrl || process.env.GOOSE_ACP_SMOKE_URL);
  assertOk(endpoint, 'baseUrl is required');
  const steps = [];

  await timedStep(steps, 'health', async () => {
    const response = await fetchImpl(`${endpoint}/health`);
    const body = await readBody(response);
    assertOk(response.ok, `health failed: HTTP ${response.status}`, body);
    return body;
  });

  const acp = createAcpTransport({ baseUrl: endpoint, fetchImpl, timeoutMs });
  try {
    const initialized = await timedStep(steps, 'initialize', () =>
      acp.initialize(),
    );
    const session = await timedStep(steps, 'session/new', () =>
      acp.request('session/new', { cwd, mcpServers: [] }),
    );
    const sessionId = String(session.result?.sessionId || session.result?.id || '');
    assertOk(sessionId, 'session/new returned no sessionId', session);

    await timedStep(steps, 'session/load', () =>
      acp.request('session/load', { sessionId, cwd, mcpServers: [] }, sessionId),
    );

    if (prompt) {
      await timedStep(steps, 'session/prompt', () =>
        acp.request(
          'session/prompt',
          {
            sessionId,
            prompt: [{ type: 'text', text: prompt }],
          },
          sessionId,
        ),
      );
    }

    await timedStep(steps, 'tools/list', () =>
      acp.request('_goose/unstable/tools/list', { sessionId }, sessionId),
    );

    await timedStep(steps, 'session/cancel', () =>
      acp.notify('session/cancel', { sessionId }, sessionId),
    );

    return {
      ok: true,
      endpoint,
      connectionId: initialized.connectionId,
      sessionId,
      steps,
    };
  } finally {
    acp.close();
  }
};

const createMcpContractSmoke = async ({
  url,
  headers = {},
  fetchImpl = fetch,
} = {}) => {
  assertOk(url, 'url is required');
  const nextId = createRpcIdFactory();
  const call = async (method, params = {}) => {
    const id = nextId();
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(makeJsonRpc(id, method, params)),
    });
    const body = await readBody(response);
    assertOk(response.ok, `MCP ${method} failed: HTTP ${response.status}`, body);
    assertJsonRpcResult(body, id, `MCP ${method}`);
    return body.result;
  };

  await call('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'askone-mcp-contract-smoke', version: '0.1.0' },
  });
  const toolsResult = await call('tools/list', {});
  const tools = Array.isArray(toolsResult?.tools) ? toolsResult.tools : [];
  return {
    ok: true,
    url,
    toolNames: tools.map((tool) => String(tool.name || '')).filter(Boolean),
  };
};

module.exports = {
  createAcpTransport,
  createGooseAcpContractSmoke,
  createMcpContractSmoke,
  normalizeBaseUrl,
  parseSseEvents,
};
