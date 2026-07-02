const ACP_CONNECTION_HEADER = 'Acp-Connection-Id';
const ACP_SESSION_HEADER = 'Acp-Session-Id';

type JsonRpcMessage = {
  jsonrpc?: '2.0';
  id?: number;
  method?: string;
  params?: any;
  result?: any;
  error?: any;
  _askoneReceivedAt?: string;
};

type GooseAcpClientOptions = {
  endpoint: string;
  timeoutMs?: number;
  firstActivityTimeoutMs?: number;
  onNotification?: (message: JsonRpcMessage) => void;
};

type GoosePromptResult = {
  sessionId: string;
  requestedSessionId?: string;
  createdSession: boolean;
  loadedSession?: boolean;
  loadError?: string;
  sessionSystemPromptApplied?: boolean;
  sessionSystemPromptError?: string;
  toolList?: any[];
  toolListError?: string;
  response: any;
  notifications: JsonRpcMessage[];
  text: string;
};

type GoosePromptText =
  | string
  | ((context: {
      sessionId: string;
      createdSession: boolean;
      sessionSystemPromptApplied: boolean;
    }) => string);

type GooseSessionSystemPromptMode = 'append' | 'set';

type GooseSessionSystemPrompt = {
  key?: string;
  text: string;
  mode?: GooseSessionSystemPromptMode;
};

type GooseToolListCheckMode = 'off' | 'created-session' | 'always';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const normalizeEndpoint = (value: string) =>
  String(value || '').replace(/\/$/, '');

export const isAcpClientReuseEnabled = () =>
  process.env.ASK_PLUS_ACP_CONNECTION_REUSE === 'true';
const acpClientIdleMs = Number(
  process.env.ASK_PLUS_ACP_CLIENT_IDLE_MS || 5 * 60 * 1000,
);
const acpRequestTimeoutMs = Number(
  process.env.ASK_PLUS_ACP_REQUEST_TIMEOUT_MS || 15 * 60 * 1000,
);
const acpFirstActivityTimeoutMs = Number(
  process.env.ASK_PLUS_ACP_FIRST_ACTIVITY_TIMEOUT_MS || 15 * 60 * 1000,
);
const acpSessionDbBusyRetries = Number(
  process.env.ASK_PLUS_ACP_SESSION_DB_BUSY_RETRIES || 5,
);
const acpSessionDbBusyRetryMs = Number(
  process.env.ASK_PLUS_ACP_SESSION_DB_BUSY_RETRY_MS || 250,
);
const acpClientPool =
  ((globalThis as any).__askPlusAcpClientPool as Map<
    string,
    { client: GooseAcpClient; lastUsedAt: number }
  >) || new Map();
(globalThis as any).__askPlusAcpClientPool = acpClientPool;
const acpSessionLifecycleLocks =
  ((globalThis as any).__askPlusAcpSessionLifecycleLocks as Map<
    string,
    Promise<void>
  >) || new Map();
(globalThis as any).__askPlusAcpSessionLifecycleLocks =
  acpSessionLifecycleLocks;

const collectText = (value: any, depth = 0): string[] => {
  if (!value || depth > 6) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectText(item, depth + 1));
  }
  if (typeof value !== 'object') return [];
  if (typeof value.text === 'string') return [value.text];
  return [
    ...collectText(value.content, depth + 1),
    ...collectText(value.chunk, depth + 1),
    ...collectText(value.delta, depth + 1),
  ];
};

const normalizeUpdateKind = (value: any) =>
  String(value || '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase();

const formatErrorText = (error: any) =>
  error?.response?.data?.error ||
  error?.message ||
  (typeof error === 'string' ? error : JSON.stringify(error || ''));

export const isGooseAcpSessionDbBusyError = (error: any) =>
  /Failed to create session|Failed to load session|Resource temporarily unavailable|os error 11|database.*locked|SQLITE_BUSY/i.test(
    formatErrorText(error),
  );

const withSessionLifecycleLock = async <T>(
  endpoint: string,
  task: () => Promise<T>,
): Promise<T> => {
  const key = normalizeEndpoint(endpoint);
  const previous = acpSessionLifecycleLocks.get(key) || Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  acpSessionLifecycleLocks.set(key, tail);
  try {
    return await run;
  } finally {
    if (acpSessionLifecycleLocks.get(key) === tail) {
      acpSessionLifecycleLocks.delete(key);
    }
  }
};

const runSessionLifecycleRequestWithRetry = async <T>(
  task: () => Promise<T>,
): Promise<T> => {
  const retries = Number.isFinite(acpSessionDbBusyRetries)
    ? Math.max(0, acpSessionDbBusyRetries)
    : 5;
  const baseDelayMs = Number.isFinite(acpSessionDbBusyRetryMs)
    ? Math.max(50, acpSessionDbBusyRetryMs)
    : 250;
  let lastError: any;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await task();
    } catch (error: any) {
      lastError = error;
      if (!isGooseAcpSessionDbBusyError(error) || attempt >= retries) {
        throw error;
      }
      await sleep(baseDelayMs * (attempt + 1));
    }
  }
  throw lastError;
};

const extractNotificationText = (message: JsonRpcMessage) => {
  const update = message.params?.update || message.params || {};
  const kind = normalizeUpdateKind(update.sessionUpdate || update.type);
  if (kind && !kind.includes('agent_message')) return '';
  return [
    ...collectText(update.agentMessageChunk),
    ...collectText(update.agent_message_chunk),
    ...collectText(update.content),
    ...collectText(update.chunk),
    ...(typeof update.text === 'string' ? [update.text] : []),
    ...(typeof update.delta === 'string' ? [update.delta] : []),
  ].join('');
};

const parseSseChunk = (chunk: string) =>
  chunk
    .split('\n\n')
    .map((event) =>
      event
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n'),
    )
    .filter(Boolean);

export class GooseAcpClient {
  private endpoint: string;

  private timeoutMs: number;

  private firstActivityTimeoutMs: number;

  private connectionId = '';

  private requestId = 0;

  private pending = new Map<
    number,
    {
      resolve: (message: JsonRpcMessage) => void;
      reject: (error: Error) => void;
    }
  >();

  private notifications: JsonRpcMessage[] = [];

  private streamAborters = new Map<string, AbortController>();

  private closed = false;

  private onNotification?: (message: JsonRpcMessage) => void;

  lastUsedAt = Date.now();

  constructor(options: GooseAcpClientOptions) {
    this.endpoint = `${normalizeEndpoint(options.endpoint)}/acp`;
    this.timeoutMs =
      options.timeoutMs ||
      (Number.isFinite(acpRequestTimeoutMs)
        ? acpRequestTimeoutMs
        : 15 * 60 * 1000);
    this.firstActivityTimeoutMs =
      options.firstActivityTimeoutMs ||
      (Number.isFinite(acpFirstActivityTimeoutMs)
        ? acpFirstActivityTimeoutMs
        : 15 * 60 * 1000);
    this.onNotification = options.onNotification;
  }

  async initialize() {
    if (this.connectionId) {
      this.openStream();
      return { reusedConnection: true };
    }
    this.closed = false;
    const message = this.buildRequest('initialize', {
      protocolVersion: 'v1',
      clientCapabilities: {},
      clientInfo: {
        name: 'askone-web',
        version: '0.1.0',
      },
    });
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(message),
    });
    if (!response.ok) {
      throw new Error(`Goose ACP initialize failed: ${response.status}`);
    }
    const connectionId = response.headers.get(ACP_CONNECTION_HEADER);
    if (!connectionId) {
      throw new Error(`Goose ACP initialize missing ${ACP_CONNECTION_HEADER}`);
    }
    this.connectionId = connectionId;
    this.openStream();
    this.lastUsedAt = Date.now();
    return response.json();
  }

  async newSession({
    cwd,
    mcpServers,
    meta,
  }: {
    cwd: string;
    mcpServers?: any[];
    meta?: Record<string, any>;
  }): Promise<JsonRpcMessage> {
    return this.sendRequest('session/new', {
      cwd,
      mcpServers: mcpServers || [],
      ...(meta ? { _meta: meta } : {}),
    });
  }

  async loadSession({
    sessionId,
    cwd,
    mcpServers,
  }: {
    sessionId: string;
    cwd: string;
    mcpServers?: any[];
  }): Promise<JsonRpcMessage> {
    this.openStream(sessionId);
    return this.sendRequest(
      'session/load',
      {
        sessionId,
        cwd,
        mcpServers: mcpServers || [],
      },
      sessionId,
    );
  }

  async prompt({
    sessionId,
    text,
    createdSession = false,
  }: {
    sessionId: string;
    text: string;
    createdSession?: boolean;
  }): Promise<GoosePromptResult> {
    this.openStream(sessionId);
    const startedAt = this.notifications.length;
    const response = await this.sendRequest(
      'session/prompt',
      {
        sessionId,
        prompt: [{ type: 'text', text }],
      },
      sessionId,
      {
        firstActivityIndex: startedAt,
        firstActivityTimeoutMs: this.firstActivityTimeoutMs,
      },
    );
    const notifications = this.notifications.slice(startedAt);
    if (this.notifications.length > 2000) {
      this.notifications = this.notifications.slice(-1000);
    }
    this.lastUsedAt = Date.now();
    return {
      sessionId,
      createdSession,
      response,
      notifications,
      text: notifications.map(extractNotificationText).join('').trim(),
    };
  }

  async setSessionSystemPrompt({
    sessionId,
    text,
    key,
    mode = 'append',
  }: {
    sessionId: string;
    text: string;
    key?: string;
    mode?: GooseSessionSystemPromptMode;
  }): Promise<JsonRpcMessage> {
    this.openStream(sessionId);
    return this.sendRequest(
      '_goose/unstable/session/system-prompt/set',
      {
        sessionId,
        mode,
        ...(key ? { key } : {}),
        text,
      },
      sessionId,
    );
  }

  async cancelSession(sessionId: string): Promise<void> {
    await this.sendNotification('session/cancel', { sessionId }, sessionId);
  }

  async customRequest(
    method: string,
    params: Record<string, any> = {},
    sessionId?: string,
  ) {
    const response = await this.sendRequest(method, params, sessionId);
    return response.result;
  }

  async listTools(sessionId: string): Promise<any[]> {
    this.openStream(sessionId);
    const response = await this.sendRequest(
      '_goose/unstable/tools/list',
      { sessionId },
      sessionId,
    );
    return Array.isArray(response.result?.tools) ? response.result.tools : [];
  }

  setTimeouts({
    timeoutMs,
    firstActivityTimeoutMs,
    onNotification,
  }: {
    timeoutMs?: number;
    firstActivityTimeoutMs?: number;
    onNotification?: (message: JsonRpcMessage) => void;
  }) {
    if (Number.isFinite(timeoutMs) && Number(timeoutMs) > 0) {
      this.timeoutMs = Number(timeoutMs);
    }
    if (
      Number.isFinite(firstActivityTimeoutMs) &&
      Number(firstActivityTimeoutMs) > 0
    ) {
      this.firstActivityTimeoutMs = Number(firstActivityTimeoutMs);
    }
    if (onNotification !== undefined) this.onNotification = onNotification;
  }

  close() {
    this.closed = true;
    this.streamAborters.forEach((aborter) => aborter.abort());
    this.streamAborters.clear();
    this.pending.forEach((pending) =>
      pending.reject(new Error('Goose ACP client closed')),
    );
    this.pending.clear();
    this.connectionId = '';
  }

  private buildRequest(method: string, params: any): JsonRpcMessage {
    this.requestId += 1;
    return {
      jsonrpc: '2.0',
      id: this.requestId,
      method,
      params,
    };
  }

  private async sendRequest(
    method: string,
    params: any,
    sessionId?: string,
    waitOptions: {
      firstActivityIndex?: number;
      firstActivityTimeoutMs?: number;
    } = {},
  ): Promise<JsonRpcMessage> {
    if (!this.connectionId) {
      await this.initialize();
    }
    const message = this.buildRequest(method, params);
    const promise = this.waitForResponse(message.id!, waitOptions);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      [ACP_CONNECTION_HEADER]: this.connectionId,
    };
    if (sessionId) headers[ACP_SESSION_HEADER] = sessionId;

    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(message),
      });
    } catch (error: any) {
      this.rejectPending(
        message.id!,
        error instanceof Error ? error : new Error(String(error)),
      );
      throw error;
    }
    if (response.status !== 202 && !response.ok) {
      const error = new Error(`Goose ACP ${method} failed: ${response.status}`);
      this.rejectPending(message.id!, error);
      throw error;
    }
    this.lastUsedAt = Date.now();
    return promise;
  }

  private async sendNotification(
    method: string,
    params: any,
    sessionId?: string,
  ): Promise<void> {
    if (!this.connectionId) {
      await this.initialize();
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      [ACP_CONNECTION_HEADER]: this.connectionId,
    };
    if (sessionId) headers[ACP_SESSION_HEADER] = sessionId;
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        method,
        params,
      }),
    });
    if (response.status !== 202 && !response.ok) {
      throw new Error(`Goose ACP ${method} failed: ${response.status}`);
    }
    this.lastUsedAt = Date.now();
  }

  private waitForResponse(
    id: number,
    options: {
      firstActivityIndex?: number;
      firstActivityTimeoutMs?: number;
    } = {},
  ) {
    return new Promise<JsonRpcMessage>((resolve, reject) => {
      const fail = (error: Error) => {
        clearTimers();
        this.pending.delete(id);
        reject(error);
      };
      const timeout = setTimeout(() => {
        fail(new Error(`Goose ACP request ${id} timed out`));
      }, this.timeoutMs);
      const firstActivityTimeoutMs = options.firstActivityTimeoutMs || 0;
      const firstActivityIndex = options.firstActivityIndex;
      const firstActivityTimeout =
        firstActivityTimeoutMs > 0 && typeof firstActivityIndex === 'number'
          ? setTimeout(() => {
              if (!this.pending.has(id)) return;
              if (this.notifications.length > firstActivityIndex) return;
              fail(
                new Error(
                  `Goose ACP request ${id} had no activity within ${Math.round(
                    firstActivityTimeoutMs / 1000,
                  )}s`,
                ),
              );
            }, firstActivityTimeoutMs)
          : null;
      const clearTimers = () => {
        clearTimeout(timeout);
        if (firstActivityTimeout) clearTimeout(firstActivityTimeout);
      };
      this.pending.set(id, {
        resolve: (message) => {
          clearTimers();
          resolve(message);
        },
        reject: (error) => {
          clearTimers();
          reject(error);
        },
      });
    });
  }

  private openStream(sessionId?: string) {
    if (this.closed) return;
    const streamKey = sessionId || '__connection__';
    if (this.streamAborters.has(streamKey)) return;
    const aborter = new AbortController();
    this.streamAborters.set(streamKey, aborter);
    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
    };
    if (this.connectionId) headers[ACP_CONNECTION_HEADER] = this.connectionId;
    if (sessionId) headers[ACP_SESSION_HEADER] = sessionId;
    this.consumeStream(headers, aborter)
      .catch(() => undefined)
      .finally(() => {
        if (this.streamAborters.get(streamKey) === aborter) {
          this.streamAborters.delete(streamKey);
        }
      });
  }

  private async consumeStream(
    headers: Record<string, string>,
    aborter: AbortController,
  ) {
    await sleep(10);
    const response = await fetch(this.endpoint, {
      method: 'GET',
      headers,
      signal: aborter.signal,
    });
    if (!response.ok || !response.body) return;

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = '';
    while (!aborter.signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffered += decoder.decode(value, { stream: true });
      const events = parseSseChunk(buffered);
      const lastBoundary = buffered.lastIndexOf('\n\n');
      buffered =
        lastBoundary >= 0 ? buffered.slice(lastBoundary + 2) : buffered;
      events.forEach((event) => this.handleMessage(event));
    }
  }

  private handleMessage(raw: string) {
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof message.id === 'number' && !message.method) {
      const pending = this.pending.get(message.id);
      if (pending) {
        this.pending.delete(message.id);
        const error = message.error
          ? new Error(JSON.stringify(message.error))
          : null;
        if (error) pending.reject(error);
        else pending.resolve(message);
      }
      return;
    }
    if (message.method) {
      message._askoneReceivedAt = new Date().toISOString();
      this.notifications.push(message);
      this.onNotification?.(message);
    }
  }

  private rejectPending(id: number, error: Error) {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    pending.reject(error);
  }
}

const pruneAcpClientPool = () => {
  if (!acpClientPool.size) return;
  const now = Date.now();
  acpClientPool.forEach((entry, endpoint) => {
    if (now - entry.lastUsedAt > acpClientIdleMs) {
      entry.client.close();
      acpClientPool.delete(endpoint);
    }
  });
};

const getPooledAcpClient = (endpoint: string) => {
  pruneAcpClientPool();
  const key = normalizeEndpoint(endpoint);
  const existing = acpClientPool.get(key);
  if (existing) {
    existing.lastUsedAt = Date.now();
    return { client: existing.client, reused: true };
  }
  const client = new GooseAcpClient({ endpoint: key });
  acpClientPool.set(key, { client, lastUsedAt: Date.now() });
  return { client, reused: false };
};

const markPooledAcpClientUsed = (endpoint: string) => {
  const entry = acpClientPool.get(normalizeEndpoint(endpoint));
  if (entry) entry.lastUsedAt = Date.now();
};

const evictPooledAcpClient = (endpoint: string) => {
  const key = normalizeEndpoint(endpoint);
  const entry = acpClientPool.get(key);
  if (!entry) return;
  entry.client.close();
  acpClientPool.delete(key);
};

export const callGooseAcpCustomRequest = async ({
  endpoint,
  method,
  params = {},
  timeoutMs,
}: {
  endpoint: string;
  method: string;
  params?: Record<string, any>;
  timeoutMs?: number;
}) => {
  const client = new GooseAcpClient({ endpoint, timeoutMs });
  try {
    await client.initialize();
    return await client.customRequest(method, params);
  } finally {
    client.close();
  }
};

export const callGooseAcpOnce = async ({
  endpoint,
  sessionId,
  cwd,
  text,
  mcpServers,
  sessionMeta,
  timeoutMs,
  firstActivityTimeoutMs,
  onNotification,
  sessionSystemPrompts,
  toolListCheck = 'off',
}: {
  endpoint: string;
  sessionId?: string;
  cwd: string;
  text: GoosePromptText;
  mcpServers?: any[];
  sessionMeta?: Record<string, any>;
  timeoutMs?: number;
  firstActivityTimeoutMs?: number;
  onNotification?: (message: JsonRpcMessage) => void;
  sessionSystemPrompts?:
    | GooseSessionSystemPrompt[]
    | ((context: {
        sessionId: string;
        createdSession: boolean;
        loadedSession: boolean;
      }) => GooseSessionSystemPrompt[]);
  toolListCheck?: GooseToolListCheckMode;
}) => {
  const acpClientReuseEnabled = isAcpClientReuseEnabled();
  const pooled = acpClientReuseEnabled ? getPooledAcpClient(endpoint) : null;
  let shouldForwardPromptNotifications = false;
  const forwardPromptNotification = (message: JsonRpcMessage) => {
    if (shouldForwardPromptNotifications) onNotification?.(message);
  };
  const client =
    pooled?.client ||
    new GooseAcpClient({
      endpoint,
      timeoutMs,
      firstActivityTimeoutMs,
      onNotification: forwardPromptNotification,
    });
  if (pooled?.client) {
    client.setTimeouts({
      timeoutMs,
      firstActivityTimeoutMs,
      onNotification: forwardPromptNotification,
    });
  }
  try {
    await client.initialize();
    let activeSessionId = sessionId || '';
    let createdSession = false;
    let loadedSession = false;
    let loadError = '';
    await withSessionLifecycleLock(endpoint, async () => {
      if (activeSessionId) {
        try {
          await runSessionLifecycleRequestWithRetry<JsonRpcMessage>(() =>
            client.loadSession({
              sessionId: activeSessionId,
              cwd,
              mcpServers,
            }),
          );
          loadedSession = true;
        } catch (error: any) {
          if (isGooseAcpSessionDbBusyError(error)) throw error;
          loadError =
            error?.message || `failed to load Goose session ${activeSessionId}`;
          activeSessionId = '';
        }
      }
      if (!activeSessionId) {
        activeSessionId = (
          await runSessionLifecycleRequestWithRetry<JsonRpcMessage>(() =>
            client.newSession({ cwd, mcpServers, meta: sessionMeta }),
          )
        ).result?.sessionId;
        createdSession = true;
      }
    });
    if (!activeSessionId) throw new Error('Goose ACP did not return sessionId');
    let sessionSystemPromptApplied = false;
    let sessionSystemPromptError = '';
    const prompts =
      typeof sessionSystemPrompts === 'function'
        ? sessionSystemPrompts({
            sessionId: activeSessionId,
            createdSession,
            loadedSession,
          })
        : sessionSystemPrompts || [];
    const validPrompts = prompts.filter((prompt) =>
      String(prompt?.text || '').trim(),
    );
    if (validPrompts.length) {
      try {
        for (const prompt of validPrompts) {
          await client.setSessionSystemPrompt({
            sessionId: activeSessionId,
            key: prompt.key,
            mode: prompt.mode || 'append',
            text: prompt.text,
          });
        }
        sessionSystemPromptApplied = true;
      } catch (error: any) {
        sessionSystemPromptError =
          error?.message || 'failed to set Goose session system prompt';
      }
    }
    let toolList: any[] = [];
    let toolListError = '';
    const shouldListTools =
      toolListCheck === 'always' ||
      (toolListCheck === 'created-session' && createdSession);
    if (shouldListTools) {
      try {
        toolList = await client.listTools(activeSessionId);
      } catch (error: any) {
        toolListError = error?.message || 'failed to list Goose tools';
      }
    }
    const promptText =
      typeof text === 'function'
        ? text({
            sessionId: activeSessionId,
            createdSession,
            sessionSystemPromptApplied,
          })
        : text;
    let result: GoosePromptResult;
    shouldForwardPromptNotifications = true;
    try {
      result = await client.prompt({
        sessionId: activeSessionId,
        text: promptText,
        createdSession,
      });
    } finally {
      shouldForwardPromptNotifications = false;
    }
    return {
      ...result,
      requestedSessionId: sessionId,
      loadedSession,
      loadError: loadError || undefined,
      sessionSystemPromptApplied,
      sessionSystemPromptError: sessionSystemPromptError || undefined,
      toolList,
      toolListError: toolListError || undefined,
      acpConnectionReused: Boolean(pooled?.reused),
      acpConnectionPoolEnabled: acpClientReuseEnabled,
    };
  } catch (error) {
    if (acpClientReuseEnabled) evictPooledAcpClient(endpoint);
    throw error;
  } finally {
    if (acpClientReuseEnabled) markPooledAcpClientUsed(endpoint);
    else client.close();
  }
};
