#!/usr/bin/env node

const config = {
  baseUrl: process.env.ASK_QUALITY_BASE_URL || 'http://127.0.0.1:3000',
  managerUrl: process.env.ASK_QUALITY_MANAGER_URL || 'http://127.0.0.1:3200',
  askServiceUrl:
    process.env.ASK_QUALITY_ASK_SERVICE_URL || 'http://127.0.0.1:3110',
  email:
    process.env.ASK_QUALITY_ADMIN_USERNAME ||
    process.env.ASK_QUALITY_ADMIN_EMAIL ||
    'admin',
  password: process.env.ASK_QUALITY_ADMIN_PASSWORD || 'admin123456',
  secondaryEmail:
    process.env.ASK_QUALITY_SECONDARY_USERNAME ||
    process.env.ASK_QUALITY_SECONDARY_EMAIL ||
    '',
  secondaryPassword: process.env.ASK_QUALITY_SECONDARY_PASSWORD || '',
  projectId: Number(process.env.ASK_QUALITY_PROJECT_ID || 23),
  timeoutMs: Number(process.env.ASK_QUALITY_TIMEOUT_MS || 180000),
  includeAskPlus: process.env.ASK_QUALITY_INCLUDE_ASK_PLUS !== 'false',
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

const assert = (condition, message, detail) => {
  if (condition) return;
  const error = new Error(message);
  error.detail = detail;
  throw error;
};

const login = async ({
  email = config.email,
  password = config.password,
} = {}) => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await parseJson(response);
  assert(response.ok, `login failed: HTTP ${response.status}`, body);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, 'login did not return a session cookie', body);
  return cookie;
};

const gql = async (cookie, query, variables) => {
  const response = await fetch(`${config.baseUrl}/api/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie,
      'x-project-id': String(config.projectId),
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await parseJson(response);
  assert(
    response.ok && !body.errors?.length,
    `GraphQL failed: HTTP ${response.status}`,
    body,
  );
  return body.data;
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
  if (expectOk) {
    assert(response.ok, `${method} ${path} failed: HTTP ${response.status}`, {
      status: response.status,
      payload,
    });
  }
  return payload;
};

const parseArtifacts = (value) => {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const readNestedText = (value) => {
  if (!value) return '';
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object') return readNestedText(parsed);
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map(readNestedText).join('\n');
  if (typeof value !== 'object') return String(value);
  return [
    value.answer,
    value.visibleAnswer,
    value.text,
    value.content,
    value.message,
    value.summary,
    value.askResult,
    value.result,
    value.artifacts,
  ]
    .map(readNestedText)
    .filter(Boolean)
    .join('\n');
};

const readErrorText = (value) =>
  readNestedText({
    message: value?.error?.message || value?.error,
    shortMessage: value?.error?.shortMessage,
    details: value?.details,
  });

const readToolNames = (value) => {
  const candidates = [
    value?.toolCalls,
    value?.trace?.toolCalls,
    value?.artifacts?.toolCalls,
    value?.raw?.toolCalls,
    value?.raw?.trace?.toolCalls,
  ];
  return candidates
    .flatMap((items) => (Array.isArray(items) ? items : []))
    .map((item) => item?.name || item?.toolName || item?.function?.name || '')
    .filter(Boolean)
    .join('\n');
};

const looksLikeSql = (value) =>
  /^\s*(select|with|show|describe|explain)\b/i.test(String(value || ''));

const firstSqlCandidate = (task) => {
  const candidates = Array.isArray(task?.candidates) ? task.candidates : [];
  const item = candidates.find((candidate) => looksLikeSql(candidate?.sql));
  return item?.sql || '';
};

const evaluateExpectations = (scenario, result) => {
  const failures = [];
  const warnings = [];
  const haystack = [
    result.answer || '',
    result.sql || '',
    result.errorText || '',
    result.toolNames || '',
  ].join('\n');
  for (const pattern of scenario.mustMatch || []) {
    if (!new RegExp(pattern, 'i').test(haystack)) {
      failures.push(`missing /${pattern}/i`);
    }
  }
  for (const pattern of scenario.mustNotMatch || []) {
    if (new RegExp(pattern, 'i').test(haystack)) {
      failures.push(`unexpected /${pattern}/i`);
    }
  }
  if (scenario.requireSql && !result.sql) failures.push('missing SQL');
  if (scenario.requireToolCall && !result.toolCalls) {
    failures.push('missing tool call');
  }
  if (scenario.targetMs && result.elapsedMs > scenario.targetMs) {
    warnings.push(`slow ${result.elapsedMs}ms > target ${scenario.targetMs}ms`);
  }
  if (scenario.maxMs && result.elapsedMs > scenario.maxMs) {
    failures.push(`too slow ${result.elapsedMs}ms > ${scenario.maxMs}ms`);
  }
  return { failures, warnings };
};

const runAskScenario = async (cookie, scenario) => {
  const startedAt = Date.now();
  const create = await gql(
    cookie,
    `mutation($data: AskingTaskInput!) {
      createAskingTask(data: $data) {
        id
        askingTask {
          status
          queryId
          candidates { type sql }
          askNative
          error { shortMessage message }
        }
      }
    }`,
    {
      data: {
        question: scenario.prompt,
        mode: 'ask',
        ...(scenario.threadId ? { threadId: scenario.threadId } : {}),
      },
    },
  );
  const taskId = create.createAskingTask.id;
  let task = create.createAskingTask.askingTask;
  const terminalStatuses = new Set(['FINISHED', 'FAILED', 'STOPPED']);
  while ((!task || !terminalStatuses.has(task.status)) && Date.now() - startedAt < config.timeoutMs) {
    await sleep(2000);
    const polled = await gql(
      cookie,
      `query($taskId: String!) {
        askingTask(taskId: $taskId) {
          status
          queryId
          candidates { type sql }
          askNative
          error { shortMessage message }
        }
      }`,
      { taskId: String(taskId) },
    );
    task = polled.askingTask;
  }

  const askNative = parseArtifacts(task?.askNative);
  const answer =
    readNestedText(askNative) ||
    (!scenario.requireSql ? readNestedText(task?.candidates?.[0]?.sql) : '');
  const sql = firstSqlCandidate(task) || askNative?.sql || '';
  const toolCalls =
    askNative?.toolCalls?.length ||
    askNative?.trace?.toolCalls?.length ||
    0;
  const result = {
    kind: 'ask',
    name: scenario.name,
    taskId,
    status: task?.status,
    elapsedMs: Date.now() - startedAt,
    answer,
    sql,
    gooseSessionId:
      askNative?.trace?.requestedGooseSessionId ||
      askNative?.trace?.gooseSessionId ||
      '',
    toolCalls,
    errorText: readErrorText(task),
    toolNames: readToolNames(askNative),
    raw: { ...task, askNative },
  };
  const evaluation =
    task?.status === 'FINISHED'
      ? evaluateExpectations(scenario, result)
      : { failures: [`status=${task?.status || 'missing'}`], warnings: [] };
  return {
    ...result,
    passed: evaluation.failures.length === 0,
    failures: evaluation.failures,
    warnings: evaluation.warnings,
  };
};

const runAskMultiUserIsolationScenario = async (primaryCookie) => {
  if (!config.secondaryEmail || !config.secondaryPassword) {
    return {
      kind: 'ask',
      name: 'ask-lite-multi-user-isolation',
      passed: true,
      skipped: true,
      failures: [],
      warnings: [],
      elapsedMs: 0,
      status: 'SKIPPED',
      answer:
        'Set ASK_QUALITY_SECONDARY_USERNAME and ASK_QUALITY_SECONDARY_PASSWORD to enable this scenario.',
    };
  }

  const secondaryCookie = await login({
    email: config.secondaryEmail,
    password: config.secondaryPassword,
  });
  const startedAt = Date.now();
  const [primary, secondary] = await Promise.all([
    runAskScenario(primaryCookie, {
      kind: 'ask',
      name: 'ask-lite-multi-user-isolation-primary',
      prompt: '不要调用任何工具，只回答两个字：OK',
      mustMatch: ['OK'],
      mustNotMatch: ['401', 'Unauthorized', 'Invalid API key'],
      targetMs: 30000,
      maxMs: config.timeoutMs,
    }),
    runAskScenario(secondaryCookie, {
      kind: 'ask',
      name: 'ask-lite-multi-user-isolation-secondary',
      prompt: '不要调用任何工具，只回答两个字：OK',
      mustMatch: ['OK'],
      mustNotMatch: ['401', 'Unauthorized', 'Invalid API key'],
      targetMs: 30000,
      maxMs: config.timeoutMs,
    }),
  ]);
  const sessionIds = [primary.gooseSessionId, secondary.gooseSessionId];
  const warnings = [
    ...((primary.warnings || []).map((warning) => `primary: ${warning}`)),
    ...((secondary.warnings || []).map((warning) => `secondary: ${warning}`)),
  ];
  const failures = [
    ...(!primary.passed
      ? primary.failures.map((failure) => `primary: ${failure}`)
      : []),
    ...(!secondary.passed
      ? secondary.failures.map((failure) => `secondary: ${failure}`)
      : []),
  ];
  if (sessionIds.some((value) => !value)) {
    failures.push('missing Goose session id evidence');
  }
  if (sessionIds[0] && sessionIds[1] && sessionIds[0] === sessionIds[1]) {
    failures.push(`shared Goose session id ${sessionIds[0]}`);
  }
  for (const sessionId of sessionIds.filter(Boolean)) {
    if (!sessionId.includes('-user-')) {
      failures.push(`session id missing user scope: ${sessionId}`);
    }
    if (sessionId.includes('user-system')) {
      failures.push(`session id fell back to system scope: ${sessionId}`);
    }
  }

  return {
    kind: 'ask',
    name: 'ask-lite-multi-user-isolation',
    passed: failures.length === 0,
    failures,
    warnings,
    elapsedMs: Date.now() - startedAt,
    status: failures.length ? 'FAILED' : 'FINISHED',
    answer: sessionIds.join('\n'),
    gooseSessionId: sessionIds.join(','),
    raw: { primary, secondary },
  };
};

const createThreadFromAskTask = async (cookie, { taskId, question }) => {
  const data = await gql(
    cookie,
    `mutation($data: CreateThreadInput!) {
      createThread(data: $data) {
        id
      }
    }`,
    {
      data: {
        taskId: String(taskId),
        question,
      },
    },
  );
  return data.createThread;
};

const runAskFollowupScenario = async (cookie, scenario) => {
  const first = await runAskScenario(cookie, {
    kind: 'ask',
    name: `${scenario.name}-setup`,
    prompt: scenario.setupPrompt,
    mustMatch: scenario.setupMustMatch || ['financial_reports|哪张表|表'],
    mustNotMatch: scenario.mustNotMatch,
    targetMs: scenario.setupTargetMs || scenario.targetMs,
    maxMs: scenario.setupMaxMs || scenario.maxMs,
  });
  if (!first.passed) {
    return {
      ...first,
      kind: 'ask',
      name: scenario.name,
      passed: false,
      failures: first.failures.map((failure) => `setup: ${failure}`),
    };
  }

  const thread = await createThreadFromAskTask(cookie, {
    taskId: first.taskId,
    question: scenario.setupPrompt,
  });
  const second = await runAskScenario(cookie, {
    ...scenario,
    kind: 'ask',
    prompt: scenario.followupPrompt,
    threadId: Number(thread.id),
  });
  return {
    ...second,
    setupTaskId: first.taskId,
    threadId: Number(thread.id),
  };
};

const runAskPlusScenario = async (cookie, scenario) => {
  const startedAt = Date.now();
  const session = (
    await requestJson({
      cookie,
      path: '/api/ask-plus/sessions',
      method: 'POST',
      body: {
        projectId: config.projectId,
        title: `quality-${scenario.name}-${Date.now()}`,
      },
    })
  ).item;
  try {
    await requestJson({
      cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}/messages`,
      method: 'POST',
      body: { content: scenario.prompt },
    });
    let messages = [];
    let assistant;
    while (Date.now() - startedAt < config.timeoutMs) {
      messages = (
        await requestJson({
          cookie,
          path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}/messages`,
        })
      ).items || [];
      assistant = [...messages].reverse().find((item) => item.role === 'assistant');
      const artifacts = parseArtifacts(assistant?.artifacts);
      if (assistant && artifacts.status === 'FINISHED') break;
      if (assistant && artifacts.status === 'FAILED') break;
      await sleep(2000);
    }
    const artifacts = parseArtifacts(assistant?.artifacts);
    const sql =
      artifacts.sql ||
      artifacts.trace?.sql ||
      artifacts.trace?.executedSql ||
      artifacts.output?.sql ||
      '';
    const toolCalls =
      artifacts.toolCalls?.length ||
      artifacts.trace?.toolCalls?.length ||
      artifacts.liveActivity?.toolCalls?.length ||
      0;
    const result = {
      kind: 'ask+',
      name: scenario.name,
      sessionId: session.id,
      status: artifacts.status,
      elapsedMs: Date.now() - startedAt,
      answer: String(assistant?.content || ''),
      sql,
      toolCalls,
      errorText: readErrorText(artifacts),
      toolNames: readToolNames(artifacts),
      raw: { assistant, artifacts },
    };
    const evaluation =
      artifacts.status === 'FINISHED'
        ? evaluateExpectations(scenario, result)
        : { failures: [`status=${artifacts.status || 'missing'}`], warnings: [] };
    return {
      ...result,
      passed: evaluation.failures.length === 0,
      failures: evaluation.failures,
      warnings: evaluation.warnings,
    };
  } finally {
    await requestJson({
      cookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}`,
      method: 'DELETE',
      expectOk: false,
    }).catch(() => undefined);
  }
};

const readRuntimeSummary = async () => {
  const response = await fetch(`${config.managerUrl}/sessions`);
  if (!response.ok) return [];
  const body = await parseJson(response);
  return (body.items || []).map((item) => ({
    runtimeKey: item.runtimeKey,
    state: item.state,
    memoryBytes: item.policy?.memoryBytes,
    idleTimeoutMs: item.policy?.idleTimeoutMs,
    idleRemainingMs: item.idleRemainingMs,
  }));
};

const readAskServiceHealth = async () => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(`${config.askServiceUrl}/health`, {
      signal: controller.signal,
    });
    return {
      url: config.askServiceUrl,
      ok: response.ok,
      status: response.status,
    };
  } catch (error) {
    return {
      url: config.askServiceUrl,
      ok: false,
      error: error.message,
    };
  } finally {
    clearTimeout(timeout);
  }
};

const scenarios = [
  {
    kind: 'ask',
    name: 'ask-lite-direct-answer',
    prompt: '不要调用任何工具，只回答两个字：OK',
    mustMatch: ['OK'],
    mustNotMatch: [
      '401',
      'Unauthorized',
      'Invalid API key',
      'developer',
      'shell',
      'read_text_file',
      'write_text_file',
      'askdata\\.python',
      'presentation\\.deck',
    ],
    targetMs: 30000,
    maxMs: config.timeoutMs,
  },
  {
    kind: 'ask',
    name: 'ask-lite-row-count',
    prompt: 'askdata_pg_stock_demo_daily_prices 有几条数据？',
    mustMatch: ['COUNT|24|total_rows', 'daily_prices'],
    requireSql: true,
    requireToolCall: true,
    mustNotMatch: ['401', 'Unauthorized', 'Invalid API key'],
    targetMs: 45000,
    maxMs: config.timeoutMs,
  },
  {
    kind: 'ask',
    name: 'ask-lite-capability-boundary',
    prompt: '这个表可以生成 PPT 并附带 Python 图表吗？',
    mustMatch: ['Ask\\+|深度分析|不能|无法|不支持|普通 Ask|其他工具'],
    mustNotMatch: [
      'presentation.deck',
      'artifactId',
      'askdata\\.python',
      'developer',
      'shell',
      'read_text_file',
      'write_text_file',
    ],
    targetMs: 30000,
    maxMs: config.timeoutMs,
  },
  {
    kind: 'ask-followup',
    name: 'ask-lite-table-selection-followup',
    setupPrompt: '看下这个表的数据',
    followupPrompt: 'financial_reports 这个吧',
    setupMustMatch: ['financial_reports|哪张表|表'],
    mustMatch: ['financial_reports', 'SELECT|report_id|revenue|net_profit'],
    requireSql: true,
    requireToolCall: true,
    mustNotMatch: [
      '请问您想查询这个表的什么信息',
      '401',
      'Unauthorized',
      'Invalid API key',
      'developer',
      'shell',
      'read_text_file',
      'write_text_file',
      'askdata\\.python',
      'presentation\\.deck',
    ],
    targetMs: 60000,
    maxMs: config.timeoutMs,
  },
  {
    kind: 'ask+',
    name: 'ask-plus-direct-answer',
    prompt: '不要调用任何工具，只回答两个字：OK',
    mustMatch: ['OK'],
    mustNotMatch: ['401', 'Unauthorized', 'Invalid API key'],
    targetMs: 45000,
    maxMs: config.timeoutMs,
  },
  {
    kind: 'ask+',
    name: 'ask-plus-row-count',
    prompt: 'askdata_pg_stock_demo_daily_prices 有几条数据？请用一句中文回答。',
    mustMatch: ['24|二十四|COUNT|total_rows', '数据|记录|行'],
    requireToolCall: true,
    mustNotMatch: ['401', 'Unauthorized', 'Invalid API key'],
    targetMs: 60000,
    maxMs: config.timeoutMs,
  },
];

const main = async () => {
  console.log(`Ask quality target: ${config.baseUrl}`);
  console.log(`Project: ${config.projectId}`);
  const cookie = await login();
  const results = [];
  for (const scenario of scenarios) {
    if (scenario.kind === 'ask+') {
      if (!config.includeAskPlus) continue;
      results.push(await runAskPlusScenario(cookie, scenario));
    } else if (scenario.kind === 'ask-followup') {
      results.push(await runAskFollowupScenario(cookie, scenario));
    } else {
      results.push(await runAskScenario(cookie, scenario));
    }
    const latest = results[results.length - 1];
    console.log(
      `[${latest.passed ? 'ok' : 'failed'}] ${latest.kind} ${latest.name} ${latest.elapsedMs}ms`,
    );
    if (!latest.passed) console.log(`  ${latest.failures.join('; ')}`);
    if (latest.warnings?.length) console.log(`  warn: ${latest.warnings.join('; ')}`);
  }
  const multiUser = await runAskMultiUserIsolationScenario(cookie);
  results.push(multiUser);
  console.log(
    `[${multiUser.passed ? 'ok' : 'failed'}] ${multiUser.kind} ${multiUser.name} ${multiUser.elapsedMs}ms${
      multiUser.skipped ? ' (skipped)' : ''
    }`,
  );
  if (!multiUser.passed) console.log(`  ${multiUser.failures.join('; ')}`);
  if (multiUser.warnings?.length) console.log(`  warn: ${multiUser.warnings.join('; ')}`);
  const failed = results.filter((item) => !item.passed);
  const warned = results.filter((item) => item.warnings?.length);
  const summary = {
    passed: failed.length === 0,
    total: results.length,
    failed: failed.length,
    warned: warned.length,
    results: results.map((item) => ({
      kind: item.kind,
      name: item.name,
      passed: item.passed,
      failures: item.failures,
      warnings: item.warnings || [],
      elapsedMs: item.elapsedMs,
      status: item.status,
      skipped: !!item.skipped,
      gooseSessionId: item.gooseSessionId || '',
      toolCalls: item.toolCalls,
      sql: item.sql ? item.sql.slice(0, 300) : '',
      answerPreview: item.answer ? item.answer.slice(0, 300) : '',
    })),
    askService: await readAskServiceHealth(),
    runtimes: await readRuntimeSummary(),
  };
  console.log(JSON.stringify(summary, null, 2));
  if (failed.length) process.exit(1);
};

main().catch((error) => {
  console.error('[failed] Ask quality smoke');
  console.error(error.message);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
