#!/usr/bin/env node

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3000',
  email:
    process.env.ASK_SMOKE_ADMIN_USERNAME ||
    process.env.ASK_SMOKE_ADMIN_EMAIL ||
    'admin',
  password: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  userId: process.env.ASK_SMOKE_USER_ID || 'local-admin',
  runtimeScope: process.env.ASK_PLUS_RUNTIME_SCOPE || 'user_project',
  expectedRuntimeKey: process.env.ASK_SMOKE_EXPECTED_RUNTIME_KEY || '',
  timeoutMs: Number(process.env.ASK_PLUS_CONCURRENT_TIMEOUT_MS || 360000),
};

const assert = (condition, message, detail) => {
  if (condition) return;
  const error = new Error(message);
  error.detail = detail;
  throw error;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const parseJson = async (response) => {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const normalizeCookies = (setCookie) =>
  String(setCookie || '')
    .split(/,(?=\s*[^;,]+=)/)
    .map((value) => value.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');

const requestJson = async ({
  path,
  cookie,
  method = 'GET',
  body,
  expectOk = true,
}) => {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await parseJson(response);
  if (expectOk) {
    assert(response.ok, `${method} ${path} failed: HTTP ${response.status}`, {
      status: response.status,
      payload,
    });
  }
  return payload;
};

const login = async () => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: config.email, password: config.password }),
  });
  const body = await parseJson(response);
  assert(response.ok, `login failed: ${response.status}`, body);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, 'login did not return cookie', body);
  return cookie;
};

const createSession = async (cookie, title) =>
  (
    await requestJson({
      cookie,
      path: '/api/ask-plus/sessions',
      method: 'POST',
      body: { projectId: config.projectId, title },
    })
  ).item;

const postMessage = async (cookie, sessionId, content) =>
  requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    method: 'POST',
    body: { content },
  });

const listMessages = async (cookie, sessionId) =>
  (
    await requestJson({
      cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    })
  ).items || [];

const deleteSession = async (cookie, sessionId) => {
  if (!sessionId) return;
  await requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}`,
    method: 'DELETE',
    expectOk: false,
  }).catch(() => undefined);
};

const parseArtifacts = (value) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const waitForAssistant = async (cookie, session) => {
  const deadline = Date.now() + config.timeoutMs;
  let lastMessages = [];
  while (Date.now() < deadline) {
    lastMessages = await listMessages(cookie, session.id);
    const assistant = [...lastMessages]
      .reverse()
      .find((item) => item.role === 'assistant');
    const artifacts = parseArtifacts(assistant?.artifacts);
    if (assistant && artifacts.status === 'FINISHED') {
      return { session, assistant, artifacts };
    }
    if (assistant && artifacts.status === 'FAILED') {
      throw Object.assign(new Error('assistant failed'), {
        detail: { session, assistant, artifacts },
      });
    }
    await sleep(3000);
  }
  throw Object.assign(new Error('assistant timed out'), {
    detail: { session, messages: lastMessages },
  });
};

const main = async () => {
  const cookie = await login();
  const expectedRuntimeKey =
    config.expectedRuntimeKey ||
    (config.runtimeScope === 'project'
      ? `project-${config.projectId}`
      : `user-${config.userId}-project-${config.projectId}`);
  const sessions = [];

  try {
    const prompts = [
      '并发验收 A：查看 askdata_pg.stock_demo.daily_prices 的前 1 条数据，回答里保留表名和 close_price。',
      '并发验收 B：查看 askdata_pg.stock_demo.stocks 的前 1 条数据，回答里保留表名和 ticker。',
    ];
    for (const index of [0, 1]) {
      const session = await createSession(
        cookie,
        `concurrent-smoke-${index + 1}-${Date.now()}`,
      );
      sessions.push(session);
      assert(
        session.goose_runtime_key === expectedRuntimeKey,
        'session should use project runtime key',
        session,
      );
    }

    await Promise.all(
      sessions.map((session, index) =>
        postMessage(cookie, session.id, prompts[index]),
      ),
    );

    const results = await Promise.all(
      sessions.map((session) => waitForAssistant(cookie, session)),
    );
    const gooseSessionIds = results
      .map((result) => result.artifacts.gooseSessionId)
      .filter(Boolean);

    assert(results.length === 2, 'expected two completed sessions', results);
    assert(
      results.every(
        (result) =>
          result.artifacts.trace?.runtimeKey === expectedRuntimeKey ||
          result.artifacts.runtimeKey === expectedRuntimeKey,
      ),
      'both executions should use the project runtime',
      results.map((result) => result.artifacts.trace || result.artifacts),
    );
    assert(
      new Set(gooseSessionIds).size === gooseSessionIds.length,
      'concurrent sessions should not share Goose session ids',
      gooseSessionIds,
    );
    const contents = results.map((result) =>
      String(result.assistant.content || ''),
    );
    assert(
      contents.every((content) => content.trim().length > 0),
      'answers should not be empty',
      contents,
    );
    assert(
      !contents[0].includes('并发验收 B') &&
        !contents[1].includes('并发验收 A'),
      'answers should not cross session markers',
      contents,
    );
  } finally {
    await Promise.all(
      sessions.map((session) => deleteSession(cookie, session.id)),
    );
  }

  console.log('[ok] Ask+ concurrent smoke passed');
};

main().catch((error) => {
  console.error('[failed] Ask+ concurrent smoke');
  console.error(error.message);
  if (error.stack) console.error(error.stack);
  if (error.cause) console.error('cause:', error.cause);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
