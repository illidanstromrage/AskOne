#!/usr/bin/env node

const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3000',
  email: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  password: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  timeoutMs: Number(process.env.ASK_PLUS_LONG_SMOKE_TIMEOUT_MS || 600000),
};

const prompt =
  process.env.ASK_PLUS_LONG_SMOKE_PROMPT ||
  [
    '这是一次 Ask+ 长链路验收。',
    '请先使用当前项目的数据工具查询 askdata_pg.stock_demo.daily_prices 的前 5 条数据，至少保留日期、股票代码和收盘价。',
    '注意：daily_prices 表如果只有 stock_id，必须关联 askdata_pg.stock_demo.stocks 获取 ticker 股票代码；Word 和 PPT 里都必须出现 AAPL 或 MSFT，不能只输出 stock_id。',
    '然后根据用户意图组织必要的会话上下文、表名、查询样例、关键结论和各产物表达重点。',
    '最后同时生成 Word 报告和 PPTX 演示文稿；两个文件都必须包含表名、查询结果样例和关键结论，但可以按各自载体采用不同结构。',
    '最终回答只需要简要说明已生成哪些可下载 artifact。',
  ].join('\n');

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

const requestBuffer = async ({ path: requestPath, cookie }) => {
  const response = await fetch(`${config.baseUrl}${requestPath}`, {
    headers: {
      ...(cookie ? { cookie } : {}),
    },
  });
  const payload = Buffer.from(await response.arrayBuffer());
  assert(response.ok, `GET ${requestPath} failed: HTTP ${response.status}`, {
    status: response.status,
    body: payload.toString('utf8').slice(0, 500),
  });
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
        title: `long-artifact-smoke-${Date.now()}`,
      },
    })
  ).item;

const postMessage = async (cookie, sessionId) =>
  requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    method: 'POST',
    body: { content: prompt, pptEngine: 'ppt-master' },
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

const artifactDownloadPath = (artifact) => {
  if (artifact.downloadUrl) return artifact.downloadUrl;
  const artifactId = artifact.artifactId || artifact.id;
  assert(artifactId, 'artifact missing download id', artifact);
  return `/api/artifacts/${encodeURIComponent(artifactId)}`;
};

const extractOfficeStats = async ({ buffer, filename }) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'askplus-artifact-'));
  const filePath = path.join(tempDir, filename || 'artifact.bin');
  await fs.writeFile(filePath, buffer);
  const script = [
    'import json, sys, zipfile, xml.etree.ElementTree as ET',
    'file_path = sys.argv[1]',
    'is_docx = file_path.lower().endswith(".docx")',
    'texts = []',
    'with zipfile.ZipFile(file_path) as z:',
    '    names = sorted(z.namelist())',
    '    chart_parts = []',
    '    if is_docx:',
    '        targets = [n for n in names if n.startswith("word/") and n.endswith(".xml")]',
    '    else:',
    '        targets = [n for n in names if n.startswith("ppt/slides/slide") and n.endswith(".xml")]',
    '        chart_parts = [n for n in names if n.startswith("ppt/charts/chart") and n.endswith(".xml")]',
    '    for name in targets:',
    '        try:',
    '            root = ET.fromstring(z.read(name))',
    '        except Exception:',
    '            continue',
    '        for node in root.iter():',
    '            if node.tag.endswith("}t") and node.text:',
    '                texts.append(node.text)',
    'text = "\\n".join(texts)',
    'print(json.dumps({"parts": len(targets), "charts": len(chart_parts), "chars": len(text), "text": text[:8000]}, ensure_ascii=False))',
  ].join('\n');
  const { stdout } = await execFileAsync('python3', ['-c', script, filePath], {
    maxBuffer: 1024 * 1024 * 2,
  });
  return JSON.parse(stdout);
};

const assertArtifactContent = async ({ cookie, docxArtifact, pptxArtifact }) => {
  const [docxBuffer, pptxBuffer] = await Promise.all([
    requestBuffer({
      cookie,
      path: artifactDownloadPath(docxArtifact),
    }),
    requestBuffer({
      cookie,
      path: artifactDownloadPath(pptxArtifact),
    }),
  ]);
  const [docxStats, pptxStats] = await Promise.all([
    extractOfficeStats({
      buffer: docxBuffer,
      filename: docxArtifact.filename || 'report.docx',
    }),
    extractOfficeStats({
      buffer: pptxBuffer,
      filename: pptxArtifact.filename || 'deck.pptx',
    }),
  ]);
  const requiredTokens = [
    'askdata_pg.stock_demo.daily_prices',
    'AAPL',
    'close_price',
    '查询结果样例',
    '关键结论',
  ];
  requiredTokens.forEach((token) => {
    assert(docxStats.text.includes(token), `docx missing ${token}`, {
      docxStats,
    });
    assert(pptxStats.text.includes(token), `pptx missing ${token}`, {
      pptxStats,
    });
  });
  assert(pptxStats.parts >= 6, 'pptx is too thin: expected at least 6 slides', {
    pptxStats,
  });
  assert(
    pptxStats.charts >= 1 || pptxStats.text.includes('关键指标可视化'),
    'pptx missing chart or PPT Master visual chart slide',
    { pptxStats },
  );
  assert(
    pptxStats.chars >= 700,
    'pptx is too thin: expected shared brief content',
    { pptxStats },
  );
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

const main = async () => {
  const cookie = await login();
  const session = await createSession(cookie);

  try {
    await postMessage(cookie, session.id);
    const { assistant, artifacts } = await waitForAssistant(cookie, session.id);
    const answer = String(assistant.content || '');
    assert(!/401|Unauthorized|API secret key/i.test(answer), 'auth error', {
      answer,
      artifacts,
    });

    const outputArtifacts = artifacts.artifacts || [];
    const kinds = outputArtifacts.map((item) =>
      String(item.kind || item.filename || '').toLowerCase(),
    );
    assert(kinds.some((item) => item.includes('docx')), 'missing docx artifact', {
      answer,
      outputArtifacts,
      toolCalls: artifacts.toolCalls,
    });
    assert(kinds.some((item) => item.includes('pptx')), 'missing pptx artifact', {
      answer,
      outputArtifacts,
      toolCalls: artifacts.toolCalls,
    });
    assert(
      JSON.stringify(artifacts.toolCalls || '').includes('presentation.deck') ||
        JSON.stringify(artifacts.toolCalls || '').includes('deck'),
      'missing deck tool evidence',
      { toolCalls: artifacts.toolCalls },
    );
    assert(
      JSON.stringify(artifacts.toolCalls || '').includes('python'),
      'missing python tool evidence',
      { toolCalls: artifacts.toolCalls },
    );
    const docxArtifact = outputArtifacts.find((item) =>
      String(item.kind || item.filename || '').toLowerCase().includes('docx'),
    );
    const pptxArtifact = outputArtifacts.find((item) =>
      String(item.kind || item.filename || '').toLowerCase().includes('pptx'),
    );
    await assertArtifactContent({ cookie, docxArtifact, pptxArtifact });
  } finally {
    await deleteSession(cookie, session.id);
  }

  console.log('[ok] Ask+ long artifact smoke passed');
};

main().catch((error) => {
  console.error('[failed] Ask+ long artifact smoke');
  console.error(error.message);
  if (error.stack) console.error(error.stack);
  if (error.cause) console.error('cause:', error.cause);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
