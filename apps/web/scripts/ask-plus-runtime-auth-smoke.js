#!/usr/bin/env node

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3000',
  email: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  password: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  prompt:
    process.env.ASK_PLUS_AUTH_SMOKE_PROMPT ||
    '不要调用任何工具，只回答两个字：OK',
  timeoutMs: Number(process.env.ASK_PLUS_AUTH_SMOKE_TIMEOUT_MS || 180000),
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

const createSession = async (cookie) =>
  (
    await requestJson({
      cookie,
      path: '/api/ask-plus/sessions',
      method: 'POST',
      body: {
        projectId: config.projectId,
        title: `runtime-auth-smoke-${Date.now()}`,
      },
    })
  ).item;

const postMessage = async (cookie, sessionId) =>
  requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    method: 'POST',
    body: { content: config.prompt },
  });

const listMessages = async (cookie, sessionId) =>
  (
    await requestJson({
      cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    })
  ).items || [];

const deleteSession = async (cookie, sessionId) => {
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

const waitForAssistant = async (cookie, sessionId) => {
  const deadline = Date.now() + config.timeoutMs;
  let lastMessages = [];
  while (Date.now() < deadline) {
    lastMessages = await listMessages(cookie, sessionId);
    const assistant = [...lastMessages]
      .reverse()
      .find((item) => item.role === 'assistant');
    const artifacts = parseArtifacts(assistant?.artifacts);
    if (assistant && artifacts.status === 'FINISHED') return assistant;
    if (assistant && artifacts.status === 'FAILED') {
      throw Object.assign(new Error('assistant failed'), {
        detail: { assistant },
      });
    }
    await sleep(2000);
  }
  throw Object.assign(new Error('assistant timed out'), {
    detail: { messages: lastMessages },
  });
};

const main = async () => {
  const cookie = await login();
  const session = await createSession(cookie);

  try {
    await postMessage(cookie, session.id);
    const assistant = await waitForAssistant(cookie, session.id);
    const answer = String(assistant.content || '');
    assert(
      !/401|Unauthorized|Authorization|API secret key/i.test(answer),
      'assistant returned an auth error',
      {
        answer,
        session,
      },
    );
    assert(/OK/i.test(answer), 'assistant did not answer the smoke prompt', {
      answer,
      session,
    });
  } finally {
    await deleteSession(cookie, session.id);
  }

  console.log('[ok] Ask+ runtime auth smoke passed');
};

main().catch((error) => {
  console.error('[failed] Ask+ runtime auth smoke');
  console.error(error.message);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
