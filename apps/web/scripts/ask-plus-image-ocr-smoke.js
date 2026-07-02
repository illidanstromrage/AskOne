#!/usr/bin/env node

const fs = require('fs');

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3000',
  adminEmail: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  adminPassword: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  imagePath:
    process.env.ASK_IMAGE_OCR_SMOKE_PATH ||
    '/private/tmp/askone-goose-ocr-smoke.png',
  timeoutMs: Number(process.env.ASK_IMAGE_OCR_SMOKE_TIMEOUT_MS || 420000),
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
  return { status: response.status, body: payload };
};

const login = async () => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: config.adminEmail,
      password: config.adminPassword,
    }),
  });
  const payload = await parseJson(response);
  assert(response.ok, `login failed: HTTP ${response.status}`, payload);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, 'login did not return cookie', payload);
  return { cookie, user: payload.user };
};

const createSession = async (cookie) =>
  (
    await requestJson({
      cookie,
      path: '/api/ask-plus/sessions',
      method: 'POST',
      body: {
        projectId: config.projectId,
        title: `image-ocr-smoke-${Date.now()}`,
      },
    })
  ).body.item;

const parseArtifacts = (value) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const collectGeneratedArtifacts = (value, seen = new WeakSet()) => {
  if (!value || typeof value !== 'object') return [];
  if (seen.has(value)) return [];
  seen.add(value);
  const found = [];
  if (Array.isArray(value)) {
    value.forEach((item) => {
      found.push(...collectGeneratedArtifacts(item, seen));
    });
    return found;
  }
  if (
    (value.artifactId || value.id) &&
    (value.filename || value.mimeType || value.downloadUrl)
  ) {
    found.push(value);
  }
  Object.entries(value).forEach(([key, child]) => {
    if (key === 'attachments') return;
    found.push(...collectGeneratedArtifacts(child, seen));
  });
  return found;
};

const listMessages = async (cookie, sessionId) =>
  (
    await requestJson({
      cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    })
  ).body.items || [];

const waitForAssistant = async (cookie, sessionId) => {
  const deadline = Date.now() + config.timeoutMs;
  let lastMessages = [];
  while (Date.now() < deadline) {
    lastMessages = await listMessages(cookie, sessionId);
    const assistant = [...lastMessages]
      .reverse()
      .find((item) => item.role === 'assistant');
    const artifacts = parseArtifacts(assistant?.artifacts);
    if (assistant && artifacts.status === 'FINISHED') {
      return { assistant, artifacts };
    }
    if (assistant && artifacts.status === 'FAILED') {
      throw Object.assign(new Error('assistant failed'), {
        detail: { assistant, artifacts },
      });
    }
    await sleep(3000);
  }
  throw Object.assign(new Error('assistant timed out'), {
    detail: { messages: lastMessages },
  });
};

const deleteSession = async (cookie, sessionId) => {
  if (!sessionId) return;
  await requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}`,
    method: 'DELETE',
    expectOk: false,
  }).catch(() => undefined);
};

const main = async () => {
  console.log(`Ask+ image OCR smoke target: ${config.baseUrl}`);
  const image = fs.readFileSync(config.imagePath);
  const attachment = {
    id: `image-ocr-smoke-${Date.now()}`,
    filename: 'askone-goose-ocr-smoke.png',
    mimeType: 'image/png',
    size: image.length,
    contentBase64: image.toString('base64'),
    processingMode: 'goose',
  };
  const identity = await login();
  const session = await createSession(identity.cookie);
  try {
    await requestJson({
      cookie: identity.cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}/messages`,
      method: 'POST',
      body: {
        content:
          '请识别本轮图片附件里的文字并汇总。这个附件选择的是数据分析附件链路，请读取附件 localPath，用 Python OCR 识别图片文字。最终回答必须原样包含识别到的 “ASKONE OCR SMOKE 2468” 和 “DATA ATTACHMENT TEST”。',
        attachments: [attachment],
      },
    });

    const result = await waitForAssistant(identity.cookie, session.id);
    const answer = String(result.assistant.content || '');
    assert(/ASKONE OCR SMOKE 2468/i.test(answer), 'missing OCR smoke token', {
      answer,
      artifacts: result.artifacts,
    });
    assert(/DATA ATTACHMENT TEST/i.test(answer), 'missing attachment token', {
      answer,
      artifacts: result.artifacts,
    });
    const generatedArtifacts = collectGeneratedArtifacts(result.artifacts);
    const generatedImages = generatedArtifacts.filter((artifact) => {
      const filename = String(artifact.filename || '').toLowerCase();
      const mimeType = String(artifact.mimeType || '').toLowerCase();
      return (
        mimeType.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|tiff?)$/i.test(filename)
      );
    });
    assert(
      generatedImages.length === 0,
      'unexpected generated image artifact for read-only OCR task',
      { answer, generatedImages, artifacts: result.artifacts },
    );
    console.log(
      JSON.stringify(
        {
          ok: true,
          sessionId: session.id,
          gooseSessionId: result.artifacts.gooseSessionId,
          generatedArtifactCount: generatedArtifacts.length,
          answerPreview: answer.slice(0, 500),
        },
        null,
        2,
      ),
    );
  } finally {
    await deleteSession(identity.cookie, session.id);
  }
};

main().catch((error) => {
  console.error('[failed] Ask+ image OCR smoke');
  console.error(error.message);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
