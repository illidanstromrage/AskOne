#!/usr/bin/env node

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3000',
  email: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  password: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 29),
  timeoutMs: Number(process.env.ASK_PLUS_WAREHOUSE_TIMEOUT_MS || 900000),
};

const steps = [
  {
    id: 'data_overview',
    prompt:
      '我有哪些数据可以用？请概览当前数仓项目的数据模型，按主题分组；如果数据很多，请给总量和代表性表名，不要把样例数量误说成总数。',
    expect: [/数据|模型|表|数仓/, /总|代表|主题|分类/],
  },
  {
    id: 'trade_related',
    prompt:
      '交易相关数据在不在？请查找证券交易、成交、委托、账户、资金、客户或流水相关数据，说明可用表、关键字段、中文名或业务含义；没有注释也要说明是元数据缺失而不是数据不存在。',
    expect: [/交易|成交|委托|账户|资金|客户|流水/, /表|字段|数据/],
  },
  {
    id: 'ml_candidates',
    prompt:
      '有什么数据可以用来机器学习？请结合上面的数据资产，按回归、分类、异常检测、时间序列、客户分群列出候选任务、目标变量、特征字段、样本口径和风险。',
    expect: [/机器学习|回归|分类|异常|时间序列|分群/, /目标|特征|样本|风险/],
  },
  {
    id: 'ml_trial',
    prompt:
      '那尝试一下：选择一个当前数据最适合的小样本机器学习实验，可以是回归、分类、聚类或异常检测；请真实查询数据，用 Python/机器学习能力跑一个原型，输出指标、样本量、特征、结论和局限。',
    expect: [
      /模型|回归|分类|聚类|异常|指标|样本/,
      /Python|特征|结论|局限|准确|R2|MAE|AUC|轮廓/,
    ],
  },
  {
    id: 'leadership_report',
    prompt:
      '按照以上思路给我写一个 PPT 或 Word，给领导汇报。优先生成 PPTX；如果更适合 Word 也可以生成 DOCX。内容必须包括：数仓数据资产概览、交易相关数据核验、可做的机器学习方向、刚才试验的结果、结论与下一步计划。最终给出可下载 artifact。',
    expect: [/PPT|PPTX|Word|DOCX|汇报|领导/, /下载|artifact|生成/],
  },
];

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
  path: requestPath,
  cookie,
  method = 'GET',
  body,
  expectOk = true,
}) => {
  const response = await fetch(`${config.baseUrl}${requestPath}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await parseJson(response);
  if (expectOk) {
    assert(
      response.ok,
      `${method} ${requestPath} failed: HTTP ${response.status}`,
      {
        status: response.status,
        payload,
      },
    );
  }
  return payload;
};

const requestBuffer = async ({ path: requestPath, cookie }) => {
  const response = await fetch(`${config.baseUrl}${requestPath}`, {
    headers: { ...(cookie ? { cookie } : {}) },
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
        title: `warehouse-long-smoke-${Date.now()}`,
      },
    })
  ).item;

const postMessage = async (cookie, sessionId, content) =>
  requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    method: 'POST',
    body: { content, pptEngine: 'ppt-master' },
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

const waitForNextAssistant = async (cookie, sessionId, afterMessageId) => {
  const deadline = Date.now() + config.timeoutMs;
  let lastMessages = [];
  while (Date.now() < deadline) {
    lastMessages = await listMessages(cookie, sessionId);
    const afterIndex = afterMessageId
      ? lastMessages.findIndex((item) => item.id === afterMessageId)
      : -1;
    const candidates = lastMessages.slice(afterIndex + 1);
    const assistant = candidates.find((item) => item.role === 'assistant');
    const artifacts = parseArtifacts(assistant?.artifacts);
    if (assistant && artifacts.status === 'FINISHED') {
      return { assistant, artifacts, messages: lastMessages };
    }
    if (assistant && artifacts.status === 'FAILED') {
      throw Object.assign(new Error('assistant failed'), {
        detail: { assistant, artifacts },
      });
    }
    await sleep(3000);
  }
  throw Object.assign(new Error('assistant timed out'), {
    detail: { afterMessageId, messages: lastMessages },
  });
};

const artifactDownloadPath = (artifact) => {
  if (artifact.downloadUrl) return artifact.downloadUrl;
  const artifactId = artifact.artifactId || artifact.id;
  assert(artifactId, 'artifact missing download id', artifact);
  return `/api/artifacts/${encodeURIComponent(artifactId)}`;
};

const extractOfficeStats = async ({ buffer, filename }) => {
  const tempDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'askplus-warehouse-'),
  );
  const filePath = path.join(tempDir, filename || 'artifact.bin');
  await fs.writeFile(filePath, buffer);
  const script = [
    'import json, sys, zipfile, xml.etree.ElementTree as ET',
    'file_path = sys.argv[1]',
    'is_docx = file_path.lower().endswith(".docx")',
    'texts = []',
    'with zipfile.ZipFile(file_path) as z:',
    '    names = sorted(z.namelist())',
    '    if is_docx:',
    '        targets = [n for n in names if n.startswith("word/") and n.endswith(".xml")]',
    '    else:',
    '        targets = [n for n in names if n.startswith("ppt/slides/slide") and n.endswith(".xml")]',
    '    for name in targets:',
    '        try:',
    '            root = ET.fromstring(z.read(name))',
    '        except Exception:',
    '            continue',
    '        for node in root.iter():',
    '            if node.tag.endswith("}t") and node.text:',
    '                texts.append(node.text)',
    'text = "\\n".join(texts)',
    'print(json.dumps({"parts": len(targets), "chars": len(text), "text": text[:12000]}, ensure_ascii=False))',
  ].join('\n');
  const { stdout } = await execFileAsync('python3', ['-c', script, filePath], {
    maxBuffer: 1024 * 1024 * 2,
  });
  return JSON.parse(stdout);
};

const assertReportArtifact = async ({ cookie, artifacts }) => {
  const outputArtifacts = artifacts.artifacts || [];
  const report = outputArtifacts.find((item) =>
    /\.(pptx|docx)$/i.test(String(item.filename || '')),
  );
  assert(report, 'missing leadership report artifact', outputArtifacts);
  const buffer = await requestBuffer({
    cookie,
    path: artifactDownloadPath(report),
  });
  assert(buffer.length > 1000, 'report artifact is too small', report);
  const stats = await extractOfficeStats({
    buffer,
    filename: report.filename || 'report.pptx',
  });
  const text = stats.text;
  ['数仓', '交易', '机器学习'].forEach((token) => {
    assert(text.includes(token), `report missing ${token}`, { report, stats });
  });
  assert(stats.parts >= 1 && stats.chars >= 500, 'report content too thin', {
    report,
    stats,
  });
  return { report, stats };
};

const main = async () => {
  const cookie = await login();
  const session = await createSession(cookie);
  const transcript = [];
  let lastAssistantId = '';

  try {
    assert(
      session.goose_runtime_key === `project-${config.projectId}`,
      'warehouse session should use project runtime key',
      session,
    );

    for (const step of steps) {
      await postMessage(cookie, session.id, step.prompt);
      const { assistant, artifacts } = await waitForNextAssistant(
        cookie,
        session.id,
        lastAssistantId,
      );
      lastAssistantId = assistant.id;
      const answer = String(assistant.content || '');
      step.expect.forEach((pattern) => {
        assert(
          pattern.test(answer),
          `step ${step.id} answer missing ${pattern}`,
          {
            answer,
            artifacts,
          },
        );
      });
      transcript.push({
        step: step.id,
        assistantId: assistant.id,
        toolCallCount: artifacts.toolCalls?.length || 0,
        artifactCount: artifacts.artifacts?.length || 0,
        answerPreview: answer.slice(0, 500),
        artifacts,
      });
    }

    const finalArtifacts = transcript[transcript.length - 1].artifacts;
    const report = await assertReportArtifact({
      cookie,
      artifacts: finalArtifacts,
    });
    console.log(
      JSON.stringify(
        {
          ok: true,
          sessionId: session.id,
          projectId: config.projectId,
          steps: transcript.map((item) => ({
            step: item.step,
            toolCallCount: item.toolCallCount,
            artifactCount: item.artifactCount,
            answerPreview: item.answerPreview,
          })),
          report: {
            filename: report.report.filename,
            kind: report.report.kind,
            size: report.report.size,
            parts: report.stats.parts,
            chars: report.stats.chars,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    if (process.env.ASK_PLUS_KEEP_SESSION !== 'true') {
      await deleteSession(cookie, session.id);
    }
  }

  console.log('[ok] Ask+ warehouse long smoke passed');
};

main().catch((error) => {
  console.error('[failed] Ask+ warehouse long smoke');
  console.error(error.message);
  if (error.stack) console.error(error.stack);
  if (error.cause) console.error('cause:', error.cause);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
