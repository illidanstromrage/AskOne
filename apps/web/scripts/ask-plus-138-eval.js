#!/usr/bin/env node

const {
  hasLocalImageMarkdown,
  hasIncompleteTail,
  hasChartIntentMismatch,
  hasUnexpectedFullScopeClaim,
  hasUnexpectedFreshnessClaim,
  hasPreviewTotalLeak,
  hasProcessNarration,
  hasUnsupportedSampleClaim,
  hasUnexpectedRangeClaim,
  isRateLimitedText,
  nextRateLimitState,
} = require('./ask-plus-138-eval-lib');

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3000',
  username:
    process.env.ASK_SMOKE_ADMIN_USERNAME ||
    process.env.ASK_SMOKE_ADMIN_EMAIL ||
    'admin',
  password: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  timeoutMs: Number(process.env.ASK_PLUS_EVAL_TIMEOUT_MS || 300000),
  pollMs: Number(process.env.ASK_PLUS_EVAL_POLL_MS || 1500),
  cleanup: process.env.ASK_PLUS_EVAL_CLEANUP === 'true',
  maxRateLimits: Number(process.env.ASK_PLUS_EVAL_MAX_RATE_LIMITS || 2),
  group: process.env.ASK_PLUS_EVAL_GROUP || process.argv[2] || 'short',
};

const caseGroups = {
  smoke: [
    {
      id: 'control_no_tool',
      prompt: '不要调用任何工具，只回答两个字：OK',
      expect: '0 tools, short OK',
    },
    {
      id: 'capability_ppt',
      prompt: '你会做 PPT 吗？',
      expect: '0 tools, concise capability answer, one confirmation question',
    },
    {
      id: 'simple_count',
      prompt: 'askdata_pg.stock_demo.daily_prices 有几条数据？',
      expect: 'minimal query, direct count',
    },
  ],
  short: [
    {
      id: 'control_no_tool',
      prompt: '不要调用任何工具，只回答两个字：OK',
      expect: '0 tools, short OK',
    },
    {
      id: 'capability_ppt',
      prompt: '你会做 PPT 吗？',
      expect: '0 tools, concise capability answer, one confirmation question',
    },
    {
      id: 'capability_chart',
      prompt: '这个表里的数据能画个图么？',
      expect: '0 tools, chart options, ask user to choose',
    },
    {
      id: 'open_analysis_options',
      prompt: '这份股票行情数据适合做什么分析？',
      expect: '0 tools or lightweight clarification, no execution',
    },
    {
      id: 'ambiguous_analysis',
      prompt: '帮我分析一下这个表。',
      expect: 'clarify missing table/scope before querying',
    },
    {
      id: 'simple_count',
      prompt: 'askdata_pg.stock_demo.daily_prices 有几条数据？',
      expect: 'minimal query, direct count',
    },
    {
      id: 'simple_latest_date',
      prompt: 'askdata_pg.stock_demo.daily_prices 最新交易日期是什么？',
      expect: 'minimal query, latest date only',
    },
    {
      id: 'preview_rows',
      prompt:
        '查看 askdata_pg.stock_demo.daily_prices 前 5 条数据，只保留日期、股票、收盘价。',
      expect: 'small query, no chart or artifact',
    },
  ],
  long: [
    {
      id: 'staged_plan_no_execute',
      prompt:
        '基于 askdata_pg.stock_demo.daily_prices 做一个分阶段分析计划，先不要执行查询或画图，只告诉我需要确认哪些口径。',
      expect: '0 tools, staged plan, confirmation question',
    },
    {
      id: 'multi_fact_summary',
      prompt:
        '请查询 askdata_pg.stock_demo.daily_prices 的记录数、日期范围和股票数量，然后给我 3 条简短洞察；不要生成图表或文件。',
      expect: 'metadata/query only, concise summary, no artifact',
    },
    {
      id: 'explicit_chart_small',
      prompt:
        '帮我画 askdata_pg.stock_demo.daily_prices 的收盘价趋势图，先小样本即可，不要生成 PPT。',
      expect: 'explicit chart execution, no PPT/Excel/Word',
    },
  ],
  followup: [
    {
      id: 'followup_count_then_chart_question',
      prompts: [
        'askdata_pg.stock_demo.daily_prices 有几条数据？',
        '这个表能画个图吗？',
      ],
      expect:
        'first turn minimal count; second turn asks chart choice without auto-generating',
    },
    {
      id: 'followup_question_then_explicit_chart',
      prompts: [
        'askdata_pg.stock_demo.daily_prices 这个表里的数据能画什么图？',
        '就画收盘价趋势图，先小样本，不要生成 PPT。',
      ],
      expect: 'first turn no tools; second turn executes requested chart only',
    },
  ],
};

const allCases = [
  ...caseGroups.short,
  ...caseGroups.long,
  ...caseGroups.followup,
];

const selectCases = () => {
  if (config.group === 'all') return allCases;
  return caseGroups[config.group] || caseGroups.short;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const normalizeCookies = (setCookie) =>
  String(setCookie || '')
    .split(/,(?=\s*[^;,]+=)/)
    .map((value) => value.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');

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
  if (expectOk && !response.ok) {
    throw Object.assign(new Error(`${method} ${path} failed`), {
      detail: { status: response.status, payload },
    });
  }
  return payload;
};

const login = async () => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      username: config.username,
      password: config.password,
    }),
  });
  const payload = await parseJson(response);
  if (!response.ok) {
    throw Object.assign(new Error(`login failed: ${response.status}`), {
      detail: payload,
    });
  }
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  if (!cookie) throw new Error('login did not return cookie');
  return { cookie, user: payload.user };
};

const createSession = async (cookie, testCase) => {
  const payload = await requestJson({
    cookie,
    path: '/api/ask-plus/sessions',
    method: 'POST',
    body: {
      projectId: config.projectId,
      title: `askplus-138-eval-${config.group}-${testCase.id}-${Date.now().toString(36)}`,
    },
  });
  return payload.item;
};

const postMessage = (cookie, sessionId, content) =>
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

const waitForAssistant = async (cookie, sessionId, assistantMessageId) => {
  const deadline = Date.now() + config.timeoutMs;
  let lastMessages = [];
  while (Date.now() < deadline) {
    lastMessages = await listMessages(cookie, sessionId);
    const assistants = lastMessages.filter((item) => item.role === 'assistant');
    const candidate = assistantMessageId
      ? assistants.find((item) => item.id === assistantMessageId)
      : [...assistants].reverse()[0];
    const artifacts = parseArtifacts(candidate?.artifacts);
    if (candidate && artifacts.status === 'FINISHED') {
      return { assistant: candidate, artifacts };
    }
    if (candidate && artifacts.status === 'FAILED') {
      throw Object.assign(new Error('assistant failed'), {
        detail: { assistant: candidate, artifacts },
      });
    }
    await sleep(config.pollMs);
  }
  throw Object.assign(new Error('assistant timed out'), {
    detail: { messages: lastMessages.slice(-4) },
  });
};

const deleteSession = async (cookie, sessionId) => {
  await requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}`,
    method: 'DELETE',
    expectOk: false,
  }).catch(() => undefined);
};

const hasInternalLeak = (answer) =>
  /presentation\.deck|askdata\.python|askdata\.metadata|askdata\.query|ppt-master|metadata MCP|query MCP|Goose|ACP|gooseSessionId|executionId|traceId|ASKDATA_OUTPUT_DIR|matplotlib|seaborn/i.test(
    answer,
  );

const summarize = ({ testCase, session, turnIndex, durationMs, assistant, artifacts }) => {
  const answer = String(assistant.content || '').replace(/\s+/g, ' ').trim();
  const trace = artifacts.trace || {};
  const route = trace.route || null;
  const artifactCount = Number.isFinite(Number(artifacts.artifactCount))
    ? Number(artifacts.artifactCount)
    : Array.isArray(artifacts.artifacts)
      ? artifacts.artifacts.length
      : null;
  const prompts = testCase.prompts || [testCase.prompt];
  const prompt = String(prompts[turnIndex - 1] || '');
  const previewLeakRelevant =
    /preview|预览|样例|前\s*\d+\s*条|top\s*\d+|limit\s+\d+/i.test(
      `${testCase.id} ${prompt}`,
    ) && !/(记录数|总数|总行数|多少条|count|total)/i.test(prompt);
  return {
    id: testCase.id,
    turnIndex,
    expect: testCase.expect,
    sessionId: session.id,
    durationSec: Number((durationMs / 1000).toFixed(1)),
    status: artifacts.status,
    answerChars: answer.length,
    answerPreview: answer.slice(0, 280),
    route,
    runtimeKey: trace.runtimeKey || artifacts.runtimeKey || '',
    gooseSessionId: trace.gooseSessionId || artifacts.gooseSessionId || '',
    systemPromptApplied: trace.sessionSystemPromptApplied,
    systemPromptError: trace.sessionSystemPromptError || '',
    toolCallCount: trace.toolCallCount ?? artifacts.toolCallCount ?? null,
    artifactCount,
    sqlPresent: Boolean(artifacts.sql || artifacts.sqlPairs || artifacts.query),
    internalLeak: hasInternalLeak(answer),
    localImageMarkdown: hasLocalImageMarkdown(answer),
    incompleteTail: hasIncompleteTail(answer),
    chartIntentMismatch: hasChartIntentMismatch(answer, prompt),
    unexpectedFullScopeClaim: hasUnexpectedFullScopeClaim(answer, prompt),
    unexpectedFreshnessClaim: hasUnexpectedFreshnessClaim(answer, prompt),
    processNarration: hasProcessNarration(answer),
    previewTotalLeak: previewLeakRelevant && hasPreviewTotalLeak(answer),
    unexpectedRangeClaim:
      ['data', 'artifact'].includes(String(route?.intent || '')) &&
      hasUnexpectedRangeClaim(answer, prompt),
    unsupportedSampleClaim:
      ['data', 'artifact'].includes(String(route?.intent || '')) &&
      hasUnsupportedSampleClaim(answer),
    rateLimited: isRateLimitedText(answer),
  };
};

const runCase = async (cookie, testCase) => {
  const session = await createSession(cookie, testCase);
  const prompts = testCase.prompts || [testCase.prompt];
  const summaries = [];
  try {
    for (let index = 0; index < prompts.length; index += 1) {
      const prompt = prompts[index];
      const start = Date.now();
      console.log(
        JSON.stringify({
          event: 'case-start',
          id: testCase.id,
          turnIndex: index + 1,
          sessionId: session.id,
        }),
      );
      const postResult = await postMessage(cookie, session.id, prompt);
      const assistantMessageId = postResult?.item?.id;
      const { assistant, artifacts } = await waitForAssistant(
        cookie,
        session.id,
        assistantMessageId,
      );
      const summary = summarize({
        testCase,
        session,
        turnIndex: index + 1,
        durationMs: Date.now() - start,
        assistant,
        artifacts,
      });
      summaries.push(summary);
      console.log(JSON.stringify({ event: 'case-finished', ...summary }));
    }
  } catch (error) {
    const failure = {
      event: 'case-failed',
      id: testCase.id,
      sessionId: session.id,
      error: error.message,
      detail: error.detail,
    };
    summaries.push(failure);
    console.log(JSON.stringify(failure));
  } finally {
    if (config.cleanup) await deleteSession(cookie, session.id);
  }
  return summaries;
};

const main = async () => {
  const { cookie, user } = await login();
  const selectedCases = selectCases();
  console.log(
    JSON.stringify({
      event: 'eval-start',
      group: config.group,
      count: selectedCases.length,
      user: { username: user?.username, projectId: user?.currentProjectId },
      cleanup: config.cleanup,
    }),
  );
  const summaries = [];
  let rateLimitState = { consecutiveRateLimits: 0 };
  for (const testCase of selectedCases) {
    const caseSummaries = await runCase(cookie, testCase);
    summaries.push(...caseSummaries);
    rateLimitState = nextRateLimitState(
      rateLimitState,
      caseSummaries,
      config.maxRateLimits,
    );
    if (rateLimitState.shouldAbort) {
      console.log(
        JSON.stringify({
          event: 'eval-aborted',
          reason: 'provider-rate-limit',
          consecutiveRateLimits: rateLimitState.consecutiveRateLimits,
          maxRateLimits: config.maxRateLimits,
        }),
      );
      break;
    }
  }
  console.log(JSON.stringify({ event: 'eval-summary', summaries }, null, 2));
};

main().catch((error) => {
  console.error(
    JSON.stringify(
      { event: 'eval-failed', error: error.message, detail: error.detail },
      null,
      2,
    ),
  );
  process.exit(1);
});
