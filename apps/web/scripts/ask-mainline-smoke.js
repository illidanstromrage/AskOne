#!/usr/bin/env node

const { Client } = require('pg');

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3020',
  pgUrl:
    process.env.ASK_SMOKE_PG_URL ||
    process.env.PG_URL ||
    'postgres://wren:wren@127.0.0.1:55432/wren',
  email: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  password:
    process.env.ASK_SMOKE_ADMIN_PASSWORD || 'dev-admin-password-change-me',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  table: process.env.ASK_SMOKE_TABLE || 'askdata_pg_stock_demo_daily_prices',
  internalMcpToken:
    process.env.ASK_SMOKE_INTERNAL_MCP_TOKEN ||
    process.env.INTERNAL_MCP_TOKEN ||
    'dev-internal-token-change-me',
};

const gqlPreviewSql = `
  mutation PreviewSQL($data: PreviewSQLDataInput!) {
    previewSql(data: $data)
  }
`;

const newId = (prefix) =>
  `${prefix}_smoke_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const readBody = async (response) => parseJson(await response.text());

const normalizeCookies = (setCookie) => {
  if (!setCookie) return '';
  const values = Array.isArray(setCookie) ? setCookie : [setCookie];
  return values
    .flatMap((value) => String(value).split(/,(?=\s*[^;,]+=)/))
    .map((value) => value.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
};

const assert = (condition, message, detail) => {
  if (condition) return;
  const error = new Error(message);
  error.detail = detail;
  throw error;
};

const step = async (name, fn) => {
  const startedAt = Date.now();
  const result = await fn();
  console.log(`[ok] ${name} (${Date.now() - startedAt}ms)`);
  return result;
};

const login = async () => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: config.email,
      password: config.password,
    }),
  });
  const body = await readBody(response);
  assert(response.ok, `login failed: HTTP ${response.status}`, body);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, 'login did not return a session cookie', body);
  assert(
    Number(body?.user?.currentProjectId || config.projectId) ===
      config.projectId,
    `login project mismatch: expected ${config.projectId}`,
    body,
  );
  return cookie;
};

const requestJson = async ({
  path,
  cookie,
  method = 'GET',
  headers = {},
  body,
  expectOk = true,
}) => {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await readBody(response);
  if (expectOk) {
    assert(response.ok, `${method} ${path} failed: HTTP ${response.status}`, {
      status: response.status,
      payload,
    });
  }
  return {
    ok: response.ok,
    status: response.status,
    body: payload,
  };
};

const requestPage = async ({ path, cookie }) => {
  const response = await fetch(`${config.baseUrl}${path}`, {
    headers: { cookie },
  });
  const text = await response.text();
  assert(response.ok, `GET ${path} failed: HTTP ${response.status}`, {
    status: response.status,
    body: text.slice(0, 500),
  });
  assert(
    !/Internal Server Error|Application error|This page could not be found/i.test(
      text,
    ),
    `GET ${path} returned an error page`,
    text.slice(0, 500),
  );
  return text;
};

const internalMcpHeaders = () => ({
  Authorization: `Bearer ${config.internalMcpToken}`,
  'x-askdata-user-id': 'local-admin',
  'x-askdata-user-email': config.email,
  'x-askdata-user-roles': 'admin',
});

const callGraphQL = async ({ cookie, query = gqlPreviewSql, variables }) => {
  const response = await fetch(`${config.baseUrl}/api/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie,
      'x-project-id': String(config.projectId),
    },
    body: JSON.stringify({
      query,
      variables,
    }),
  });
  const body = await readBody(response);
  assert(response.ok, `GraphQL HTTP failed: ${response.status}`, body);
  return body;
};

const checkShellPages = async (cookie) => {
  await requestPage({ cookie, path: '/home' });
  await requestPage({ cookie, path: '/home/dashboard' });
  await requestPage({ cookie, path: '/digital-employees' });
  await requestPage({ cookie, path: '/settings' });
  await requestPage({ cookie, path: '/app-center' });
};

const checkProjectsAndConfigCenter = async (cookie) => {
  const me = await requestJson({ cookie, path: '/api/auth/me' });
  assert(
    Number(me.body?.user?.currentProjectId) === config.projectId,
    'auth/me should expose the current accessible project',
    me.body,
  );
  assert(
    me.body?.permissions?.modules?.includes('ask'),
    'auth/me should expose functional module permissions',
    me.body?.permissions,
  );

  const projects = await requestJson({ cookie, path: '/api/projects' });
  assert(
    projects.body?.items?.some((item) => Number(item.id) === config.projectId),
    `project ${config.projectId} should be visible`,
    projects.body,
  );
  assert(
    projects.body?.permissions?.modules?.includes('ask'),
    'current user should have ask module permission',
    projects.body?.permissions,
  );
  assert(
    projects.body?.permissions?.modules?.includes('settings'),
    'current user should have settings module permission',
    projects.body?.permissions,
  );

  const status = await requestJson({
    cookie,
    path: '/api/config-center/status',
  });
  assert(
    status.body && typeof status.body === 'object',
    'status payload empty',
  );

  const runtimeTools = await requestJson({
    cookie,
    path: '/api/config-center/runtime-tools',
  });
  assert(
    Array.isArray(runtimeTools.body?.items),
    'runtime tool registry should return items',
    runtimeTools.body,
  );

  const mcps = await requestJson({
    cookie,
    path: '/api/config-center/project-mcps',
  });
  const currentProjectMcp = (mcps.body?.items || []).find(
    (item) => Number(item.projectId) === config.projectId,
  );
  assert(
    currentProjectMcp,
    'project MCP config should include current project',
    {
      projectId: config.projectId,
      body: mcps.body,
    },
  );
  assert(
    Array.isArray(currentProjectMcp.servers) &&
      currentProjectMcp.servers.length > 0,
    'project MCP config should expose managed servers',
    currentProjectMcp,
  );

  const dataAccess = await requestJson({
    cookie,
    path: `/api/config-center/data-access-readiness?projectId=${config.projectId}`,
  });
  assert(
    Number(dataAccess.body?.summary?.total || 0) > 0,
    'data access readiness should include checks',
    dataAccess.body,
  );

  const projectReadiness = await requestJson({
    cookie,
    path: `/api/config-center/project-readiness?projectId=${config.projectId}`,
  });
  assert(
    Number(projectReadiness.body?.summary?.total || 0) > 0,
    'project readiness should include checks',
    projectReadiness.body,
  );
  assert(
    Array.isArray(projectReadiness.body?.nextActions),
    'project readiness should expose next actions',
    projectReadiness.body,
  );

  const runtimes = await requestJson({
    cookie,
    path: '/api/ask-plus/runtimes',
  });
  assert(
    Array.isArray(runtimes.body?.items),
    'runtime management should return an items array',
    runtimes.body,
  );
  if (runtimes.body?.manager) {
    assert(
      runtimes.body.manager.readinessSummary &&
        typeof runtimes.body.manager.readinessSummary === 'object',
      'runtime manager should expose readiness summary',
      runtimes.body.manager,
    );
  }
  if (runtimes.body?.items?.length) {
    assert(
      runtimes.body.items.every((item) => item.readiness?.status),
      'runtime items should expose readiness status',
      runtimes.body.items,
    );
  }
};

const checkInternalMcpPolicyAndQuery = async (validSql) => {
  const policy = await requestJson({
    path: '/api/internal/mcp/policy/check',
    method: 'POST',
    headers: internalMcpHeaders(),
    body: {
      tool: 'askdata.query',
      arguments: { context: { projectId: config.projectId } },
    },
  });
  assert(policy.body?.allowed === true, 'askdata.query policy should allow', {
    policy: policy.body,
  });
  assert(
    policy.body?.governance,
    'policy check should return a governance snapshot',
    policy.body,
  );

  const query = await requestJson({
    path: '/api/internal/mcp/tools/call',
    method: 'POST',
    headers: internalMcpHeaders(),
    body: {
      tool: 'askdata.query',
      arguments: {
        sql: validSql,
        limit: 3,
        context: { projectId: config.projectId },
      },
    },
  });
  expectPreviewShape(query.body, 'internal mcp askdata.query');
  assert(
    query.body?.dataAccess,
    'internal MCP query should include data access trace',
    query.body,
  );
};

const createAskPlusFixture = async (client) => {
  const sessionId = newId('apx');
  const messageId = newId('apm');
  const upgradeMessageId = newId('apm');
  const fastExecutionId = newId('aex_fast');
  const analystExecutionId = newId('aex_analyst');
  const toolLogId = newId('tel');
  await client.query(
    `
      insert into ask_plus_session (
        id,
        user_id,
        user_email,
        project_id,
        title,
        status,
        runtime_status,
        container_name,
        llm_profile,
        goose_session_id,
        goose_runtime_key,
        last_active_at,
        created_at,
        updated_at
      )
      values (
        $1,
        'local-admin',
        $2,
        $3,
        'Ask mainline smoke',
        'ACTIVE',
        'SMOKE',
        null,
        'default_generation',
        null,
        null,
        now(),
        now(),
        now()
      )
    `,
    [sessionId, config.email, config.projectId],
  );
  await client.query(
    `
      insert into ask_plus_message (
        id,
        session_id,
        role,
        content,
        artifacts,
        created_at,
        updated_at
      )
      values (
        $1,
        $2,
        'assistant',
        'Ask mainline smoke fixture',
        $3::jsonb,
        now(),
        now()
      )
    `,
    [
      messageId,
      sessionId,
      JSON.stringify({
        status: 'FINISHED',
        sql: `select * from "${config.table}" limit 3`,
        executionId: analystExecutionId,
      }),
    ],
  );
  await client.query(
    `
      insert into ask_plus_message (
        id,
        session_id,
        role,
        content,
        artifacts,
        created_at,
        updated_at
      )
      values (
        $1,
        $2,
        'user',
        '从快速问数升级到分析助手的冒烟验收消息',
        $3::jsonb,
        now(),
        now()
      )
    `,
    [
      upgradeMessageId,
      sessionId,
      JSON.stringify({
        upgradeContext: {
          source: 'fast_ask',
          sourceThreadId: 900001,
          sourceThreadTitle: 'Ask mainline smoke',
          latestResponse: {
            responseId: 900002,
            question: 'Ask mainline smoke',
            sql: `select * from "${config.table}" limit 3`,
          },
        },
      }),
    ],
  );
  await client.query(
    `
      insert into ask_execution (
        id,
        project_id,
        user_id,
        user_email,
        executor_type,
        status,
        trace_id,
        source_type,
        source_id,
        input_context,
        output_artifacts,
        latency_ms,
        started_at,
        finished_at,
        created_at,
        updated_at
      )
      values (
        $1,
        $2,
        'local-admin',
        $3,
        'FAST_ASK',
        'SUCCEEDED',
        $4,
        'smoke_fast_ask',
        $5,
        $6::jsonb,
        $7::jsonb,
        120,
        now(),
        now(),
        now(),
        now()
      )
    `,
    [
      fastExecutionId,
      config.projectId,
      config.email,
      `${fastExecutionId}_trace`,
      fastExecutionId,
      JSON.stringify({ question: 'Ask mainline smoke' }),
      JSON.stringify({
        sql: `select * from "${config.table}" limit 3`,
        sqlPersistence: {
          recommended: true,
          reason: 'smoke fixture validates SQL persistence readiness',
          isExploratory: false,
        },
      }),
    ],
  );
  await client.query(
    `
      insert into ask_execution (
        id,
        project_id,
        user_id,
        user_email,
        executor_type,
        status,
        trace_id,
        source_type,
        source_id,
        ask_plus_session_id,
        ask_plus_message_id,
        input_context,
        output_artifacts,
        latency_ms,
        started_at,
        finished_at,
        created_at,
        updated_at
      )
      values (
        $1,
        $2,
        'local-admin',
        $3,
        'ANALYST',
        'SUCCEEDED',
        $4,
        'smoke_analyst',
        $5,
        $6,
        $7,
        $8::jsonb,
        $9::jsonb,
        240,
        now(),
        now(),
        now(),
        now()
      )
    `,
    [
      analystExecutionId,
      config.projectId,
      config.email,
      `${analystExecutionId}_trace`,
      analystExecutionId,
      sessionId,
      messageId,
      JSON.stringify({ question: 'Ask mainline smoke analyst' }),
      JSON.stringify({
        sql: `select * from "${config.table}" limit 3`,
        artifactCount: 0,
        toolCalls: [{ name: 'askdata.query', status: 'SUCCEEDED' }],
      }),
    ],
  );
  await client.query(
    `
      insert into tool_execution_log (
        id,
        execution_id,
        project_id,
        user_id,
        user_email,
        tool_id,
        tool_name,
        provider_id,
        provider_version,
        status,
        latency_ms,
        arguments_summary,
        output_artifact_ids,
        error,
        created_at,
        updated_at
      )
      values (
        $1,
        $2,
        $3,
        'local-admin',
        $4,
        'askdata.query',
        'askdata.query',
        'askdata-query',
        'smoke',
        'SUCCEEDED',
        95,
        $5::jsonb,
        '[]'::jsonb,
        null,
        now(),
        now()
      )
    `,
    [
      toolLogId,
      analystExecutionId,
      config.projectId,
      config.email,
      JSON.stringify({
        sql: `select * from "${config.table}" limit 3`,
        _governance: {
          riskLevel: 'L2',
          toolStatus: 'ACTIVE',
          providerId: 'askdata-query',
          providerName: 'AskData Query',
          providerStatus: 'ACTIVE',
          requireConfirmation: false,
          timeoutMs: 120000,
          maxArtifactSizeMb: 16,
        },
      }),
    ],
  );
  return {
    sessionId,
    messageId,
    upgradeMessageId,
    fastExecutionId,
    analystExecutionId,
    toolLogId,
  };
};

const cleanupAskPlusFixture = async (client, fixture) => {
  if (!fixture?.sessionId) return;
  const executionIds = [
    fixture.fastExecutionId,
    fixture.analystExecutionId,
  ].filter(Boolean);
  if (executionIds.length) {
    await client.query(
      'delete from tool_execution_log where execution_id = any($1)',
      [executionIds],
    );
    await client.query('delete from ask_execution where id = any($1)', [
      executionIds,
    ]);
  }
  await client.query('delete from ask_plus_session where id = $1', [
    fixture.sessionId,
  ]);
};

const callAskPlusResult = async ({ cookie, fixture, body }) => {
  const response = await fetch(
    `${config.baseUrl}/api/ask-plus/sessions/${encodeURIComponent(
      fixture.sessionId,
    )}/message-result`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie,
      },
      body: JSON.stringify({
        messageId: fixture.messageId,
        ...body,
      }),
    },
  );
  return {
    ok: response.ok,
    status: response.status,
    body: await readBody(response),
  };
};

const expectPreviewShape = (payload, path) => {
  assert(Array.isArray(payload?.columns), `${path}.columns must be an array`, {
    payload,
  });
  assert(
    Array.isArray(payload?.data) || Array.isArray(payload?.records),
    `${path}.data or ${path}.records must be an array`,
    { payload },
  );
};

const main = async () => {
  console.log(`Ask smoke target: ${config.baseUrl}`);
  console.log(`Project/table: ${config.projectId}/${config.table}`);

  const cookie = await step('login', login);

  const validSql =
    process.env.ASK_SMOKE_SQL || `select * from "${config.table}" limit 3`;
  await step('shell pages render', () => checkShellPages(cookie));
  await step('projects and config center APIs are reachable', () =>
    checkProjectsAndConfigCenter(cookie),
  );
  await step('internal MCP policy and query are executable', () =>
    checkInternalMcpPolicyAndQuery(validSql),
  );

  await step('Ask GraphQL previewSql succeeds', async () => {
    const body = await callGraphQL({
      cookie,
      variables: {
        data: {
          projectId: String(config.projectId),
          sql: validSql,
          limit: 3,
        },
      },
    });
    assert(!body.errors?.length, 'previewSql returned GraphQL errors', body);
    expectPreviewShape(body.data?.previewSql, 'data.previewSql');
  });

  await step('Ask GraphQL previewSql returns structured errors', async () => {
    const body = await callGraphQL({
      cookie,
      variables: {
        data: {
          projectId: String(config.projectId),
          sql: 'select * from "__ask_smoke_missing_model__" limit 1',
          limit: 1,
        },
      },
    });
    const error = body.errors?.[0];
    assert(error, 'missing-model SQL should return a GraphQL error', body);
    const other = error.extensions?.other || {};
    assert(
      error.message || other.detail,
      'GraphQL error should include a readable message',
      error,
    );
    assert(
      other.httpStatus || other.code || error.extensions?.code,
      'GraphQL error should keep structured diagnostics',
      error,
    );
  });

  const client = new Client({ connectionString: config.pgUrl });
  let fixture = null;
  await client.connect();
  try {
    fixture = await step('create Ask+ result fixture', () =>
      createAskPlusFixture(client),
    );

    await step(
      'config center ask acceptance reaches READY with fixture',
      async () => {
        const acceptance = await requestJson({
          cookie,
          path: `/api/config-center/ask-acceptance?projectId=${config.projectId}`,
        });
        assert(
          acceptance.body?.summary?.ready === true,
          'ask acceptance should be READY with smoke fixture',
          acceptance.body,
        );
        assert(
          acceptance.body?.checks?.every((item) => item.status === 'PASS'),
          'all ask acceptance checks should pass with smoke fixture',
          acceptance.body,
        );
      },
    );

    await step('config center executions expose analyst trace', async () => {
      const executions = await requestJson({
        cookie,
        path: `/api/config-center/executions?projectId=${config.projectId}&limit=10`,
      });
      assert(
        executions.body?.items?.some(
          (item) => item.id === fixture.analystExecutionId,
        ),
        'executions should include smoke analyst execution',
        executions.body,
      );
      assert(
        executions.body?.toolLogs?.some(
          (item) => item.executionId === fixture.analystExecutionId,
        ),
        'executions should include smoke tool execution log',
        executions.body,
      );
    });

    await step('Ask+ draft SQL preview succeeds', async () => {
      const result = await callAskPlusResult({
        cookie,
        fixture,
        body: {
          action: 'preview-draft-sql',
          sql: validSql,
          limit: 3,
        },
      });
      assert(result.ok, `preview-draft-sql failed: HTTP ${result.status}`, {
        result,
      });
      expectPreviewShape(result.body?.previewData, 'previewData');
    });

    await step('Ask+ SQL guard persists structured result errors', async () => {
      const result = await callAskPlusResult({
        cookie,
        fixture,
        body: {
          action: 'preview-sql',
          sql: 'delete from forbidden_table',
          limit: 3,
        },
      });
      assert(!result.ok, 'preview-sql delete guard should fail', result);
      const artifacts =
        typeof result.body?.item?.artifacts === 'string'
          ? parseJson(result.body.item.artifacts)
          : result.body?.item?.artifacts;
      const sqlResultError = artifacts?.sqlResultError;
      assert(sqlResultError, 'Ask+ failure should persist sqlResultError', {
        result,
        artifacts,
      });
      assert(
        sqlResultError.code && sqlResultError.message && sqlResultError.sql,
        'sqlResultError should include code, message, and SQL snapshot',
        sqlResultError,
      );
      assert(
        Number(sqlResultError.httpStatus || sqlResultError.statusCode) >= 400,
        'sqlResultError should include an HTTP/status code',
        sqlResultError,
      );
    });
  } finally {
    await cleanupAskPlusFixture(client, fixture).catch((error) => {
      console.warn(`[warn] fixture cleanup failed: ${error.message}`);
    });
    await client.end();
  }
};

main().catch((error) => {
  console.error('[fail] Ask mainline smoke failed');
  console.error(error.message);
  if (error.detail) {
    console.error(JSON.stringify(error.detail, null, 2));
  }
  process.exitCode = 1;
});
