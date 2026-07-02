#!/usr/bin/env node

const config = {
  baseUrl: process.env.ASK_MATRIX_BASE_URL || 'http://127.0.0.1:3000',
  managerUrl: process.env.ASK_MATRIX_MANAGER_URL || 'http://127.0.0.1:3200',
  askServiceUrl: process.env.ASK_MATRIX_ASK_SERVICE_URL || 'http://127.0.0.1:3110',
  metadataEndpoint:
    process.env.ASK_MATRIX_METADATA_ENDPOINT || 'http://127.0.0.1:8090',
  metadataToken:
    process.env.ASK_MATRIX_METADATA_TOKEN || 'local-dev-metadata-token',
  adminEmail:
    process.env.ASK_MATRIX_ADMIN_USERNAME ||
    process.env.ASK_MATRIX_ADMIN_EMAIL ||
    'admin',
  adminPassword: process.env.ASK_MATRIX_ADMIN_PASSWORD || 'admin123456',
  memberPassword: process.env.ASK_MATRIX_MEMBER_PASSWORD || 'AskMatrix123!',
  projectIds: (process.env.ASK_MATRIX_PROJECT_IDS || '')
    .split(',')
    .map((item) => Number(item.trim()))
    .filter(Number.isFinite),
  dataProjectId: Number(process.env.ASK_MATRIX_DATA_PROJECT_ID || 23),
  concurrency: Math.max(2, Number(process.env.ASK_MATRIX_CONCURRENCY || 4)),
  timeoutMs: Number(process.env.ASK_MATRIX_TIMEOUT_MS || 180000),
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const normalizeCookies = (setCookie) =>
  String(setCookie || '')
    .split(/,(?=\s*[^;,]+=)/)
    .map((value) => value.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');

const readJson = async (response) => {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const assert = (condition, message, detail) => {
  if (condition) return;
  const error = new Error(message);
  error.detail = detail;
  throw error;
};

const login = async (email, password) => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await readJson(response);
  assert(response.ok, `login ${email} failed: HTTP ${response.status}`, body);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, `login ${email} did not return a cookie`, body);
  return cookie;
};

const requestJson = async ({ cookie, path, method = 'GET', body }) => {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await readJson(response);
  assert(response.ok, `${method} ${path} failed: HTTP ${response.status}`, {
    status: response.status,
    payload,
  });
  return payload;
};

const switchProject = async (cookie, projectId) => {
  const response = await fetch(`${config.baseUrl}/api/projects/switch`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie,
    },
    body: JSON.stringify({ projectId }),
  });
  const payload = await readJson(response);
  assert(response.ok, `switch project ${projectId} failed: HTTP ${response.status}`, {
    status: response.status,
    payload,
  });
  return normalizeCookies(response.headers.get('set-cookie')) || cookie;
};

const gql = async (cookie, projectId, query, variables) => {
  const response = await fetch(`${config.baseUrl}/api/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie,
      'x-project-id': String(projectId),
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await readJson(response);
  assert(
    response.ok && !body.errors?.length,
    `GraphQL failed: HTTP ${response.status}`,
    body,
  );
  return body.data;
};

const metadataRequest = async ({ path, method = 'GET', body }) => {
  const response = await fetch(
    `${config.metadataEndpoint.replace(/\/$/, '')}${path}`,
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
  return { status: response.status, ok: response.ok, body: await readJson(response) };
};

const readMetadataConfig = async (namespace, key) => {
  const response = await metadataRequest({
    path: `/v1/config/${namespace}/${encodeURIComponent(key)}`,
  });
  if (response.status === 404) return { exists: false, value: {} };
  assert(response.ok, `read metadata ${namespace}/${key} failed`, response);
  return { exists: true, value: response.body?.value || {} };
};

const writeMetadataConfig = async (namespace, key, value) => {
  const response = await metadataRequest({
    path: `/v1/config/${namespace}/${encodeURIComponent(key)}`,
    method: 'PUT',
    body: { namespace, key, value },
  });
  assert(response.ok, `write metadata ${namespace}/${key} failed`, response);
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

const readText = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(readText).filter(Boolean).join('\n');
  if (typeof value === 'object') {
    return [
      value.content,
      value.text,
      value.answer,
      value.message,
      value.response,
      value.error?.message,
      value.error?.shortMessage,
    ]
      .map(readText)
      .filter(Boolean)
      .join('\n');
  }
  return String(value);
};

const firstSqlCandidate = (task) =>
  (task?.candidates || []).find((candidate) => candidate?.sql)?.sql || '';

const evaluate = (result, checks = {}) => {
  const failures = [];
  const warnings = [];
  const haystack = [
    result.answer,
    result.sql,
    result.errorText,
    result.gooseSessionId,
  ].join('\n');
  for (const pattern of checks.mustMatch || []) {
    if (!new RegExp(pattern, 'i').test(haystack)) failures.push(`missing /${pattern}/i`);
  }
  for (const pattern of checks.mustNotMatch || []) {
    if (new RegExp(pattern, 'i').test(haystack)) failures.push(`unexpected /${pattern}/i`);
  }
  if (checks.requireSql && !result.sql) failures.push('missing SQL');
  if (checks.requireToolCall && !result.toolCalls) failures.push('missing tool call');
  if (checks.projectId && !result.gooseSessionId.includes(`project-${checks.projectId}`)) {
    failures.push(`session id missing project-${checks.projectId}`);
  }
  if (checks.warnMs && result.elapsedMs > checks.warnMs) {
    warnings.push(`slow ${result.elapsedMs}ms > target ${checks.warnMs}ms`);
  }
  if (checks.maxMs && result.elapsedMs > checks.maxMs) {
    failures.push(`too slow ${result.elapsedMs}ms > ${checks.maxMs}ms`);
  }
  return { failures, warnings };
};

const runAsk = async ({ cookie, projectId, prompt, threadId, name, checks = {} }) => {
  const startedAt = Date.now();
  const create = await gql(
    cookie,
    projectId,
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
        question: prompt,
        mode: 'ask',
        ...(threadId ? { threadId } : {}),
      },
    },
  );
  const taskId = create.createAskingTask.id;
  let task = create.createAskingTask.askingTask;
  const terminal = new Set(['FINISHED', 'FAILED', 'STOPPED']);
  while ((!task || !terminal.has(task.status)) && Date.now() - startedAt < config.timeoutMs) {
    await sleep(2000);
    const polled = await gql(
      cookie,
      projectId,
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
  const sql = firstSqlCandidate(task) || askNative.sql || '';
  const result = {
    kind: 'ask',
    name,
    projectId,
    taskId,
    status: task?.status || 'MISSING',
    elapsedMs: Date.now() - startedAt,
    answer: readText(askNative) || readText(task?.candidates?.[0]?.sql),
    sql,
    toolCalls: askNative?.toolCalls?.length || askNative?.trace?.toolCalls?.length || 0,
    gooseSessionId:
      askNative?.trace?.requestedGooseSessionId || askNative?.trace?.gooseSessionId || '',
    errorText: readText(task?.error) || readText(askNative?.error),
  };
  const evaluation =
    result.status === 'FINISHED'
      ? evaluate(result, checks)
      : {
          failures: [`status=${result.status}`, result.errorText].filter(Boolean),
          warnings: [],
        };
  return {
    ...result,
    passed: evaluation.failures.length === 0,
    failures: evaluation.failures,
    warnings: evaluation.warnings,
  };
};

const createThread = async (cookie, projectId, taskId, question) => {
  const data = await gql(
    cookie,
    projectId,
    `mutation($data: CreateThreadInput!) {
      createThread(data: $data) { id }
    }`,
    { data: { taskId: String(taskId), question } },
  );
  return Number(data.createThread.id);
};

const runAskPlusMessage = async ({ cookie, sessionId, content }) => {
  const startedAt = Date.now();
  await requestJson({
    cookie,
    path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
    method: 'POST',
    body: { content },
  });
  let assistant;
  while (Date.now() - startedAt < config.timeoutMs) {
    const messages = (
      await requestJson({
        cookie,
        path: `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}/messages`,
      })
    ).items || [];
    assistant = [...messages].reverse().find((item) => item.role === 'assistant');
    const artifacts = parseArtifacts(assistant?.artifacts);
    if (assistant && ['FINISHED', 'FAILED', 'STOPPED'].includes(artifacts.status)) break;
    await sleep(2000);
  }
  const artifacts = parseArtifacts(assistant?.artifacts);
  return {
    status: artifacts.status || 'MISSING',
    elapsedMs: Date.now() - startedAt,
    answer: String(assistant?.content || ''),
    sql: artifacts.sql || artifacts.trace?.sql || artifacts.trace?.executedSql || '',
    toolCalls:
      artifacts.toolCalls?.length ||
      artifacts.trace?.toolCalls?.length ||
      artifacts.liveActivity?.toolCalls?.length ||
      0,
    errorText: readText(artifacts.error) || readText(artifacts),
    raw: artifacts,
  };
};

const runAskPlus = async ({ cookie, projectId, prompt, name, checks = {} }) => {
  const startedAt = Date.now();
  const projectCookie = await switchProject(cookie, projectId);
  const session = (
    await requestJson({
      cookie: projectCookie,
      path: '/api/ask-plus/sessions',
      method: 'POST',
      body: { projectId, title: `matrix-${name}-${Date.now()}` },
    })
  ).item;
  try {
    const result = await runAskPlusMessage({
      cookie: projectCookie,
      sessionId: session.id,
      content: prompt,
    });
    const full = {
      kind: 'ask+',
      name,
      projectId,
      sessionId: session.id,
      elapsedMs: Date.now() - startedAt,
      ...result,
    };
    const evaluation =
      full.status === 'FINISHED'
        ? evaluate(full, checks)
        : {
            failures: [`status=${full.status}`, full.errorText].filter(Boolean),
            warnings: [],
          };
    return {
      ...full,
      passed: evaluation.failures.length === 0,
      failures: evaluation.failures,
      warnings: evaluation.warnings,
    };
  } finally {
    await requestJson({
      cookie: projectCookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}`,
      method: 'DELETE',
    }).catch(() => undefined);
  }
};

const installSmokeUser = async (projectIds) => {
  const original = await readMetadataConfig('user', 'default');
  const email = `ask-matrix-user-${Date.now()}@local.askone`;
  const members = Array.isArray(original.value.members) ? original.value.members : [];
  const nextMembers = members.filter((member) => member.email !== email);
  nextMembers.push({
    email,
    displayName: 'Ask Matrix Smoke User',
    password: config.memberPassword,
    roles: ['analyst'],
    projectIds,
    projectPermissions: projectIds.map((projectId) => ({
      projectId,
      functionalModules: ['ask', 'runtime', 'knowledge'],
      modelIds: [],
      llmProfile: 'default_generation',
    })),
  });
  await writeMetadataConfig('user', 'default', {
    ...original.value,
    defaultRole: original.value.defaultRole || 'analyst',
    members: nextMembers,
  });
  return { original, email };
};

const restoreSmokeUserConfig = async (original) => {
  if (!original) return;
  await writeMetadataConfig('user', 'default', original.exists ? original.value : {});
};

const readProjects = async (cookie) => {
  const body = await requestJson({ cookie, path: '/api/projects' });
  return body.items || [];
};

const runStep = async (name, fn, results) => {
  const result = await fn();
  results.push(result);
  console.log(
    `[${result.passed ? 'ok' : 'failed'}] ${result.kind} ${name} ${result.elapsedMs}ms`,
  );
  if (!result.passed) console.log(`  ${result.failures.join('; ')}`);
  if (result.warnings?.length) console.log(`  warn: ${result.warnings.join('; ')}`);
  return result;
};

const runAskLongChain = async (cookie, projectId, results) => {
  const setupPrompt = '看下这个表的数据';
  const setup = await runStep(
    'long-chain-ask-setup',
    () =>
      runAsk({
        cookie,
        projectId,
        prompt: setupPrompt,
        name: 'long-chain-ask-setup',
        checks: { mustNotMatch: ['401|Invalid API key'] },
      }),
    results,
  );
  if (!setup.passed) return;
  const threadId = await createThread(cookie, projectId, setup.taskId, setupPrompt);
  await runStep(
    'long-chain-ask-table',
    () =>
      runAsk({
        cookie,
        projectId,
        threadId,
        prompt: 'financial_reports 这个吧',
        name: 'long-chain-ask-table',
        checks: {
          requireSql: true,
          requireToolCall: true,
          mustMatch: ['financial_reports'],
          mustNotMatch: ['请问您想查询这个表的什么信息', '401|Invalid API key'],
        },
      }),
    results,
  );
  await runStep(
    'long-chain-ask-filter',
    () =>
      runAsk({
        cookie,
        projectId,
        threadId,
        prompt: '只看 2026 年 Q1，按净利润最高列前 3 条',
        name: 'long-chain-ask-filter',
        checks: {
          requireSql: true,
          requireToolCall: true,
          mustMatch: ['2026|Q1|net_profit|净利润'],
          mustNotMatch: ['401|Invalid API key'],
        },
      }),
    results,
  );
};

const runAskPlusLongChain = async (cookie, projectId, results) => {
  const projectCookie = await switchProject(cookie, projectId);
  const session = (
    await requestJson({
      cookie: projectCookie,
      path: '/api/ask-plus/sessions',
      method: 'POST',
      body: { projectId, title: `matrix-long-chain-${Date.now()}` },
    })
  ).item;
  try {
    const first = await runAskPlusMessage({
      cookie: projectCookie,
      sessionId: session.id,
      content: '看下 financial_reports 表的数据',
    });
    results.push({
      kind: 'ask+',
      name: 'long-chain-ask-plus-table',
      projectId,
      sessionId: session.id,
      ...first,
      passed: first.status === 'FINISHED' && Boolean(first.sql || first.toolCalls),
      warnings: [],
      failures:
        first.status === 'FINISHED' && (first.sql || first.toolCalls)
          ? []
          : [`status=${first.status}`, 'missing SQL/tool evidence'],
    });
    console.log(
      `[${results.at(-1).passed ? 'ok' : 'failed'}] ask+ long-chain-ask-plus-table ${first.elapsedMs}ms`,
    );
    const second = await runAskPlusMessage({
      cookie: projectCookie,
      sessionId: session.id,
      content: '只看 2026 年 Q1，按净利润最高列前 3 条',
    });
    const passed =
      second.status === 'FINISHED' &&
      /2026|Q1|net_profit|净利润/i.test([second.answer, second.sql].join('\n'));
    results.push({
      kind: 'ask+',
      name: 'long-chain-ask-plus-filter',
      projectId,
      sessionId: session.id,
      ...second,
      passed,
      warnings: [],
      failures: passed ? [] : [`status=${second.status}`, 'missing filter evidence'],
    });
    console.log(
      `[${passed ? 'ok' : 'failed'}] ask+ long-chain-ask-plus-filter ${second.elapsedMs}ms`,
    );
  } finally {
    await requestJson({
      cookie: projectCookie,
      path: `/api/ask-plus/sessions/${encodeURIComponent(session.id)}`,
      method: 'DELETE',
    }).catch(() => undefined);
  }
};

const main = async () => {
  console.log(`Ask matrix target: ${config.baseUrl}`);
  const adminCookie = await login(config.adminEmail, config.adminPassword);
  const projects = await readProjects(adminCookie);
  const projectIds = config.projectIds.length
    ? config.projectIds
    : projects.slice(0, 2).map((project) => Number(project.id)).filter(Number.isFinite);
  assert(projectIds.length >= 2, 'matrix smoke needs at least two projects', projects);
  assert(
    projectIds.includes(config.dataProjectId),
    `data project ${config.dataProjectId} must be included`,
    { projectIds },
  );
  console.log(`Projects: ${projectIds.join(', ')}`);
  let smokeUser;
  const results = [];
  try {
    smokeUser = await installSmokeUser(projectIds);
    const memberCookie = await login(smokeUser.email, config.memberPassword);

    for (const projectId of projectIds.slice(0, 2)) {
      await runStep(
        `multi-project-ask-${projectId}`,
        () =>
          runAsk({
            cookie: adminCookie,
            projectId,
            prompt: '当前项目可用的数据表有哪些？',
            name: `multi-project-ask-${projectId}`,
            checks: {
              projectId,
              mustNotMatch: ['401|Unauthorized|Invalid API key'],
              warnMs: 90000,
              maxMs: config.timeoutMs,
            },
          }),
        results,
      );
      await runStep(
        `multi-project-ask-plus-${projectId}`,
        () =>
          runAskPlus({
            cookie: adminCookie,
            projectId,
            prompt: '不要调用任何工具，只回答两个字：OK',
            name: `multi-project-ask-plus-${projectId}`,
            checks: {
              mustMatch: ['OK'],
              mustNotMatch: ['401|Unauthorized|Invalid API key'],
              warnMs: 60000,
              maxMs: config.timeoutMs,
            },
          }),
        results,
      );
    }

    await runStep(
      'multi-user-ask-admin',
      () =>
        runAsk({
          cookie: adminCookie,
          projectId: config.dataProjectId,
          prompt: '当前项目可用的数据表有哪些？',
          name: 'multi-user-ask-admin',
          checks: {
            projectId: config.dataProjectId,
            mustNotMatch: ['401|Unauthorized|Invalid API key'],
          },
        }),
      results,
    );
    await runStep(
      'multi-user-ask-member',
      () =>
        runAsk({
          cookie: memberCookie,
          projectId: config.dataProjectId,
          prompt: '当前项目可用的数据表有哪些？',
          name: 'multi-user-ask-member',
          checks: {
            projectId: config.dataProjectId,
            mustNotMatch: ['401|Unauthorized|Invalid API key'],
          },
        }),
      results,
    );

    const concurrencyPrompts = Array.from({ length: config.concurrency }, (_, index) => ({
      cookie: index % 2 === 0 ? adminCookie : memberCookie,
      projectId: config.dataProjectId,
      prompt: 'askdata_pg_stock_demo_daily_prices 有几条数据？',
      name: `concurrent-ask-${index + 1}`,
      checks: {
        requireSql: true,
        requireToolCall: true,
        mustMatch: ['24|COUNT|daily_prices'],
        mustNotMatch: ['401|Unauthorized|Invalid API key'],
        warnMs: 120000,
        maxMs: config.timeoutMs,
      },
    }));
    const concurrent = await Promise.all(concurrencyPrompts.map(runAsk));
    concurrent.forEach((result) => {
      results.push(result);
      console.log(
        `[${result.passed ? 'ok' : 'failed'}] ask ${result.name} ${result.elapsedMs}ms`,
      );
      if (!result.passed) console.log(`  ${result.failures.join('; ')}`);
      if (result.warnings?.length) console.log(`  warn: ${result.warnings.join('; ')}`);
    });

    await runAskLongChain(adminCookie, config.dataProjectId, results);
    await runAskPlusLongChain(adminCookie, config.dataProjectId, results);
  } finally {
    await restoreSmokeUserConfig(smokeUser?.original).catch((error) => {
      console.warn(`[warn] failed to restore smoke user config: ${error.message}`);
    });
  }

  const failed = results.filter((result) => !result.passed);
  const warned = results.filter((result) => result.warnings?.length);
  const summary = {
    passed: failed.length === 0,
    total: results.length,
    failed: failed.length,
    warned: warned.length,
    results: results.map((result) => ({
      kind: result.kind,
      name: result.name,
      projectId: result.projectId,
      passed: result.passed,
      failures: result.failures,
      warnings: result.warnings || [],
      elapsedMs: result.elapsedMs,
      status: result.status,
      gooseSessionId: result.gooseSessionId || '',
      sql: result.sql ? result.sql.slice(0, 240) : '',
      answerPreview: result.answer ? result.answer.slice(0, 240) : '',
    })),
  };
  console.log(JSON.stringify(summary, null, 2));
  if (failed.length) process.exit(1);
};

main().catch((error) => {
  console.error('[failed] Ask matrix smoke');
  console.error(error.message);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
