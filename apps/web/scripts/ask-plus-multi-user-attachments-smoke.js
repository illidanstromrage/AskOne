#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3000',
  metadataEndpoint:
    process.env.ASK_SMOKE_METADATA_ENDPOINT ||
    process.env.WREN_METADATA_ENDPOINT ||
    'http://127.0.0.1:8090',
  metadataToken:
    process.env.ASK_SMOKE_METADATA_TOKEN ||
    process.env.WREN_METADATA_SERVICE_TOKEN ||
    'local-dev-metadata-token',
  adminEmail: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  adminPassword: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  memberPassword:
    process.env.ASK_MULTI_ATTACHMENT_MEMBER_PASSWORD || 'MultiSmoke123!',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  timeoutMs: Number(process.env.ASK_MULTI_ATTACHMENT_TIMEOUT_MS || 420000),
};

const smokeUsers = [
  {
    email: `multi-attach-analyst-a-${config.projectId}@local.askone`,
    displayName: 'Multi Attach Analyst A',
    roles: ['analyst'],
  },
  {
    email: `multi-attach-analyst-b-${config.projectId}@local.askone`,
    displayName: 'Multi Attach Analyst B',
    roles: ['analyst'],
  },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

const step = async (name, fn) => {
  const startedAt = Date.now();
  const result = await fn();
  console.log(`[ok] ${name} (${Date.now() - startedAt}ms)`);
  return result;
};

const requestJson = async ({
  path: requestPath,
  cookie,
  method = 'GET',
  body,
  headers = {},
  expectOk = true,
}) => {
  const response = await fetch(`${config.baseUrl}${requestPath}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await parseJson(response);
  if (expectOk) {
    assert(
      response.ok,
      `${method} ${requestPath} failed: HTTP ${response.status}`,
      { status: response.status, payload },
    );
  }
  return { status: response.status, body: payload };
};

const metadataRequest = async ({ path: requestPath, method = 'GET', body }) => {
  const response = await fetch(
    `${config.metadataEndpoint.replace(/\/$/, '')}${requestPath}`,
    {
      method,
      headers: {
        'content-type': 'application/json',
        ...(config.metadataToken
          ? { Authorization: `Bearer ${config.metadataToken}` }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  return { status: response.status, body: await parseJson(response) };
};

const readMetadataConfig = async (namespace, key) => {
  const response = await metadataRequest({
    path: `/v1/config/${namespace}/${encodeURIComponent(key)}`,
  });
  if (response.status === 404) return { exists: false, value: {} };
  assert(
    response.status >= 200 && response.status < 300,
    'read config failed',
    {
      namespace,
      key,
      response,
    },
  );
  return { exists: true, value: response.body?.value || {} };
};

const writeMetadataConfig = async (namespace, key, value) => {
  const response = await metadataRequest({
    path: `/v1/config/${namespace}/${encodeURIComponent(key)}`,
    method: 'PUT',
    body: { namespace, key, value },
  });
  assert(
    response.status >= 200 && response.status < 300,
    'write config failed',
    { namespace, key, response },
  );
};

const deleteMetadataConfig = async (namespace, key) => {
  const response = await metadataRequest({
    path: `/v1/config/${namespace}/${encodeURIComponent(key)}`,
    method: 'DELETE',
  });
  assert(
    response.status >= 200 && response.status < 300,
    'delete config failed',
    { namespace, key, response },
  );
};

const restoreUserConfig = async (original) => {
  if (!original) return;
  if (original.exists) {
    await writeMetadataConfig('user', 'default', original.value);
  } else {
    await deleteMetadataConfig('user', 'default');
  }
};

const installSmokeUsers = async () => {
  const original = await readMetadataConfig('user', 'default');
  const members = Array.isArray(original.value.members)
    ? original.value.members
    : [];
  const smokeEmails = new Set(smokeUsers.map((user) => user.email));
  const nextMembers = members.filter(
    (member) => !smokeEmails.has(member.email),
  );
  smokeUsers.forEach((user) => {
    nextMembers.push({
      email: user.email,
      displayName: user.displayName,
      password: config.memberPassword,
      roles: user.roles,
      projectIds: [config.projectId],
      modelIds: [],
      projectPermissions: [
        {
          projectId: config.projectId,
          functionalModules: ['ask'],
          modelIds: [],
          llmProfile: 'default_generation',
        },
      ],
    });
  });
  await writeMetadataConfig('user', 'default', {
    ...original.value,
    defaultRole: original.value.defaultRole || 'analyst',
    members: nextMembers,
  });
  return original;
};

const login = async (email, password) => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const payload = await parseJson(response);
  assert(
    response.ok,
    `login ${email} failed: HTTP ${response.status}`,
    payload,
  );
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, `login ${email} did not return cookie`, payload);
  return { email, cookie, user: payload.user };
};

const createSession = async (identity, title) =>
  (
    await requestJson({
      cookie: identity.cookie,
      path: '/api/ask-plus/sessions',
      method: 'POST',
      body: { projectId: config.projectId, title },
    })
  ).body.item;

const pdfFixture = () => {
  const pdfPath = path.resolve(
    __dirname,
    '../../goose-runtime/vendor/pypdfium2-src/tests/resources/text.pdf',
  );
  return fs.readFileSync(pdfPath).toString('base64');
};

const csvFixture = (label) =>
  Buffer.from(
    ['metric,value', `${label}_alpha,1`, `${label}_beta,2`].join('\n'),
    'utf8',
  ).toString('base64');

const buildAttachments = (label) => [
  {
    id: `${label}-csv`,
    filename: `${label}_metrics.csv`,
    mimeType: 'text/csv',
    size: Buffer.byteLength(csvFixture(label), 'base64'),
    contentBase64: csvFixture(label),
    processingMode: 'goose',
  },
  {
    id: `${label}-pdf`,
    filename: `${label}_text.pdf`,
    mimeType: 'application/pdf',
    size: Buffer.byteLength(pdfFixture(), 'base64'),
    contentBase64: pdfFixture(),
    processingMode: 'goose',
  },
];

const postMessage = async (identity, session, label) =>
  requestJson({
    cookie: identity.cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}/messages`,
    method: 'POST',
    body: {
      content:
        '多用户多附件验收：请确认收到 CSV 和 PDF 两个附件，读取 CSV 的列名，并尝试用 Goose PDF 工具提取 PDF 首页文本。简要回答，不要查询数据库，不生成文件产物。',
      attachments: buildAttachments(label),
    },
  });

const listMessages = async (identity, session) =>
  (
    await requestJson({
      cookie: identity.cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}/messages`,
    })
  ).body.items || [];

const parseArtifacts = (value) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const waitForAssistant = async (identity, session) => {
  const deadline = Date.now() + config.timeoutMs;
  let lastMessages = [];
  while (Date.now() < deadline) {
    lastMessages = await listMessages(identity, session);
    const assistant = [...lastMessages]
      .reverse()
      .find((item) => item.role === 'assistant');
    const artifacts = parseArtifacts(assistant?.artifacts);
    if (assistant && artifacts.status === 'FINISHED') {
      return { assistant, artifacts };
    }
    if (assistant && artifacts.status === 'FAILED') {
      throw Object.assign(new Error('assistant failed'), {
        detail: { identity: identity.email, session, assistant, artifacts },
      });
    }
    await sleep(3000);
  }
  throw Object.assign(new Error('assistant timed out'), {
    detail: { identity: identity.email, session, messages: lastMessages },
  });
};

const deleteSession = async (identity, session) => {
  if (!session?.id) return;
  await requestJson({
    cookie: identity.cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}`,
    method: 'DELETE',
    expectOk: false,
  }).catch(() => undefined);
};

const assertWebResponsive = async () => {
  const startedAt = Date.now();
  const response = await fetch(`${config.baseUrl}/login`);
  await response.text();
  const latencyMs = Date.now() - startedAt;
  assert(response.ok, 'web login page should respond while Ask+ is running', {
    status: response.status,
    latencyMs,
  });
  assert(
    latencyMs < 5000,
    'web response should not be blocked by attachments',
    {
      latencyMs,
    },
  );
  return latencyMs;
};

const main = async () => {
  console.log(`Ask+ multi-user attachment smoke target: ${config.baseUrl}`);
  console.log(`Project: ${config.projectId}`);
  let originalUserConfig = null;
  const sessions = [];
  const identities = [];
  try {
    originalUserConfig = await step('install temporary smoke users', () =>
      installSmokeUsers(),
    );
    identities.push(
      await step('login admin', () =>
        login(config.adminEmail, config.adminPassword),
      ),
    );
    for (const user of smokeUsers) {
      identities.push(
        await step(`login ${user.email}`, () =>
          login(user.email, config.memberPassword),
        ),
      );
    }

    const expectedRuntimeKey = `project-${config.projectId}`;
    for (const identity of identities) {
      const session = await step(`create session for ${identity.email}`, () =>
        createSession(identity, `multi-attach-${identity.email}-${Date.now()}`),
      );
      assert(
        session.goose_runtime_key === expectedRuntimeKey,
        'session should use project runtime key',
        { identity: identity.email, session },
      );
      sessions.push({ identity, session });
    }

    await step('post concurrent attachment messages', () =>
      Promise.all(
        sessions.map(({ identity, session }, index) =>
          postMessage(identity, session, `smoke_${index + 1}`),
        ),
      ),
    );
    await step('web remains responsive during attachment execution', () =>
      assertWebResponsive(),
    );

    const results = await step('wait for all assistants', () =>
      Promise.all(
        sessions.map(async ({ identity, session }) => ({
          identity,
          session,
          ...(await waitForAssistant(identity, session)),
        })),
      ),
    );
    const gooseSessionIds = results
      .map((result) => result.artifacts.gooseSessionId)
      .filter(Boolean);
    assert(
      new Set(gooseSessionIds).size === gooseSessionIds.length,
      'concurrent users should not share Goose session ids',
      gooseSessionIds,
    );
    assert(
      results.every(
        (result) =>
          result.artifacts.trace?.runtimeKey === expectedRuntimeKey ||
          result.artifacts.runtimeKey === expectedRuntimeKey,
      ),
      'all sessions should use the shared project runtime',
      results.map((result) => result.artifacts.trace || result.artifacts),
    );
    console.log('[ok] Ask+ multi-user attachment smoke passed');
  } finally {
    await Promise.all(
      sessions.map(({ identity, session }) => deleteSession(identity, session)),
    );
    await restoreUserConfig(originalUserConfig).catch((error) => {
      console.warn(
        `[warn] failed to restore temporary users: ${error.message}`,
      );
    });
  }
};

main().catch((error) => {
  console.error('[failed] Ask+ multi-user attachment smoke');
  console.error(error.message);
  if (error.stack) console.error(error.stack);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
