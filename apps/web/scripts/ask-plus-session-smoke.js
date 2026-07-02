#!/usr/bin/env node

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3020',
  email:
    process.env.ASK_SMOKE_ADMIN_USERNAME ||
    process.env.ASK_SMOKE_ADMIN_EMAIL ||
    'admin',
  password: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  userId: process.env.ASK_SMOKE_USER_ID || 'local-admin',
  runtimeScope: process.env.ASK_PLUS_RUNTIME_SCOPE || 'user_project',
  expectedRuntimeKey: process.env.ASK_SMOKE_EXPECTED_RUNTIME_KEY || '',
};

const assert = (condition, message, detail) => {
  if (condition) return;
  const error = new Error(message);
  error.detail = detail;
  throw error;
};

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
  const loginBody = await parseJson(response);
  assert(response.ok, `login failed: ${response.status}`, loginBody);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, 'login did not return cookie', loginBody);
  return cookie;
};

const listSessions = async (cookie) =>
  (await requestJson({ cookie, path: '/api/ask-plus/sessions' })).items || [];

const createSession = async (cookie, title) =>
  (
    await requestJson({
      cookie,
      path: '/api/ask-plus/sessions',
      method: 'POST',
      body: { title },
    })
  ).item;

const deleteSession = async (cookie, id) => {
  if (!id) return;
  await requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(id)}`,
    method: 'DELETE',
    expectOk: false,
  }).catch(() => undefined);
};

const main = async () => {
  const cookie = await login();
  const expectedRuntimeKey =
    config.expectedRuntimeKey ||
    (config.runtimeScope === 'project'
      ? `project-${config.projectId}`
      : `user-${config.userId}-project-${config.projectId}`);
  const created = [];

  try {
    const before = await listSessions(cookie);
    const first = await createSession(
      cookie,
      `smoke-empty-session-a-${Date.now()}`,
    );
    const second = await createSession(
      cookie,
      `smoke-empty-session-b-${Date.now()}`,
    );
    const third = await createSession(
      cookie,
      `smoke-empty-session-c-${Date.now()}`,
    );
    created.push(first, second, third);

    created.forEach((session, index) => {
      assert(
        session.goose_runtime_key === expectedRuntimeKey,
        `Ask+ session ${index + 1} should use project runtime key`,
        session,
      );
    });

    const afterCreate = await listSessions(cookie);
    const listedIds = new Set(afterCreate.map((item) => item.id));
    assert(
      created.every((item) => listedIds.has(item.id)),
      'new Ask+ sessions should remain visible so users can return to them',
      {
        beforeCount: before.length,
        afterCreateCount: afterCreate.length,
        createdIds: created.map((item) => item.id),
        listedIds: [...listedIds],
      },
    );
  } finally {
    await Promise.all(created.map((item) => deleteSession(cookie, item.id)));
  }

  console.log('[ok] Ask+ session smoke passed');
};

main().catch((error) => {
  console.error('[failed] Ask+ session smoke');
  console.error(error.message);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
