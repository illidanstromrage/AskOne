#!/usr/bin/env node

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3000',
  email: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  password: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 29),
  timeoutMs: Number(process.env.ASK_PLUS_LIVE_PROGRESS_TIMEOUT_MS || 240000),
  pollMs: Number(process.env.ASK_PLUS_LIVE_PROGRESS_POLL_MS || 1000),
};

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

const parseArtifacts = (value) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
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
  const payload = await parseJson(response);
  assert(response.ok, `login failed: ${response.status}`, payload);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, 'login did not return cookie', payload);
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
        title: `live-progress-smoke-${Date.now()}`,
      },
    })
  ).item;

const postMessage = async (cookie, sessionId) =>
  (
    await requestJson({
      cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
      method: 'POST',
      body: {
        content:
          'Ask+ 执行过程自测：请读取当前项目可用的数据模型和语义资产，围绕统计周期、维度、指标各给一个业务推荐问题。不需要查数，不要生成文件，回答尽量简短。',
      },
    })
  ).item;

const listMessages = async (cookie, sessionId) =>
  (
    await requestJson({
      cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    })
  ).items || [];

const deleteSession = async (cookie, sessionId) => {
  if (
    !sessionId ||
    process.env.ASK_PLUS_LIVE_PROGRESS_KEEP_SESSION === 'true'
  ) {
    return;
  }
  await requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}`,
    method: 'DELETE',
    expectOk: false,
  }).catch(() => undefined);
};

const compactSample = (assistant, artifacts) => ({
  status: artifacts.status,
  processing: Boolean(artifacts.processing),
  currentActivity: artifacts.liveActivity?.currentActivity || '',
  eventCount: Number(artifacts.liveActivity?.eventCount || 0),
  textChunkCount: Number(artifacts.liveActivity?.textChunkCount || 0),
  toolEventCount: Number(artifacts.liveActivity?.toolEventCount || 0),
  toolCalls: Array.isArray(artifacts.toolCalls)
    ? artifacts.toolCalls.length
    : 0,
  contentLength: String(assistant?.content || '').length,
  artifactBytes: Buffer.byteLength(JSON.stringify(artifacts || {})),
});

const waitForProgressAndFinish = async (cookie, sessionId, assistantId) => {
  const deadline = Date.now() + config.timeoutMs;
  const samples = [];
  let sawLiveActivity = false;
  let sawToolCalls = false;
  let lastAssistant = null;
  let lastArtifacts = null;

  while (Date.now() < deadline) {
    const messages = await listMessages(cookie, sessionId);
    lastAssistant =
      messages.find((item) => item.id === assistantId) ||
      [...messages].reverse().find((item) => item.role === 'assistant');
    lastArtifacts = parseArtifacts(lastAssistant?.artifacts);
    const sample = compactSample(lastAssistant, lastArtifacts);
    samples.push({ at: new Date().toISOString(), ...sample });
    if (sample.eventCount > 0 || sample.textChunkCount > 0) {
      sawLiveActivity = true;
    }
    if (sample.toolCalls > 0 || sample.toolEventCount > 0) {
      sawToolCalls = true;
    }
    if (sample.status === 'FINISHED') {
      return {
        assistant: lastAssistant,
        artifacts: lastArtifacts,
        samples,
        sawLiveActivity,
        sawToolCalls,
      };
    }
    if (sample.status === 'FAILED') {
      throw Object.assign(new Error('assistant failed'), {
        detail: { samples, lastAssistant, lastArtifacts },
      });
    }
    await sleep(config.pollMs);
  }

  throw Object.assign(new Error('assistant timed out'), {
    detail: { samples, lastAssistant, lastArtifacts },
  });
};

const main = async () => {
  const cookie = await login();
  const session = await createSession(cookie);
  try {
    const assistant = await postMessage(cookie, session.id);
    const result = await waitForProgressAndFinish(
      cookie,
      session.id,
      assistant.id,
    );
    assert(
      result.sawLiveActivity || result.sawToolCalls,
      'running message never exposed live Goose activity or tool calls',
      result.samples,
    );
    assert(
      result.samples.some((sample) => sample.status === 'RUNNING'),
      'smoke did not observe an in-flight RUNNING state',
      result.samples,
    );
    assert(
      Math.max(...result.samples.map((sample) => sample.artifactBytes)) <
        300000,
      'progress artifacts are too large for smooth polling',
      result.samples,
    );

    console.log('[ok] Ask+ live progress smoke passed');
    console.log(
      JSON.stringify(
        {
          sessionId: session.id,
          assistantId: assistant.id,
          sawLiveActivity: result.sawLiveActivity,
          sawToolCalls: result.sawToolCalls,
          samples: result.samples.slice(0, 3).concat(result.samples.slice(-3)),
          finalStatus: result.artifacts.status,
          finalContentLength: String(result.assistant.content || '').length,
        },
        null,
        2,
      ),
    );
  } finally {
    await deleteSession(cookie, session.id);
  }
};

main().catch((error) => {
  console.error('[failed] Ask+ live progress smoke');
  console.error(error.message);
  if (error.stack) console.error(error.stack);
  if (error.cause) console.error('cause:', error.cause);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
