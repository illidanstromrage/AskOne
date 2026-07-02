#!/usr/bin/env node

const config = {
  baseUrl:
    process.env.ASK_PERMISSION_SMOKE_BASE_URL ||
    process.env.ASK_SMOKE_BASE_URL ||
    'http://localhost:3000',
  metadataEndpoint:
    process.env.ASK_PERMISSION_SMOKE_METADATA_ENDPOINT ||
    process.env.WREN_METADATA_ENDPOINT ||
    'http://localhost:8090',
  metadataToken:
    process.env.ASK_PERMISSION_SMOKE_METADATA_TOKEN ||
    process.env.WREN_METADATA_SERVICE_TOKEN ||
    'local-dev-metadata-token',
  internalMcpToken:
    process.env.ASK_PERMISSION_SMOKE_INTERNAL_MCP_TOKEN ||
    process.env.ASK_SMOKE_INTERNAL_MCP_TOKEN ||
    process.env.INTERNAL_MCP_TOKEN ||
    'local-dev-mcp-token',
  adminEmail: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  adminPassword: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  memberPassword:
    process.env.ASK_PERMISSION_SMOKE_MEMBER_PASSWORD ||
    'PermissionSmoke123!',
  projectId: Number(
    process.env.ASK_PERMISSION_SMOKE_PROJECT_ID ||
      process.env.ASK_SMOKE_PROJECT_ID ||
      23,
  ),
};

const analyst = {
  email: `permission-smoke-analyst-${config.projectId}@local.wren`,
  role: 'analyst',
};

const projectAdmin = {
  email: `permission-smoke-project-admin-${config.projectId}@local.wren`,
  role: 'project_admin',
};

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

const metadataHeaders = () => ({
  'content-type': 'application/json',
  ...(config.metadataToken
    ? { Authorization: `Bearer ${config.metadataToken}` }
    : {}),
});

const metadataRequest = async ({ path, method = 'GET', body }) => {
  const response = await fetch(
    `${config.metadataEndpoint.replace(/\/$/, '')}${path}`,
    {
      method,
      headers: metadataHeaders(),
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  const payload = await readBody(response);
  return {
    ok: response.ok,
    status: response.status,
    body: payload,
  };
};

const readMetadataConfig = async (namespace, key) => {
  const response = await metadataRequest({
    path: `/v1/config/${namespace}/${encodeURIComponent(key)}`,
  });
  if (response.status === 404) {
    return { exists: false, value: {} };
  }
  assert(
    response.ok,
    `metadata config ${namespace}/${key} failed: HTTP ${response.status}`,
    response.body,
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
    response.ok,
    `metadata config ${namespace}/${key} write failed: HTTP ${response.status}`,
    response.body,
  );
};

const deleteMetadataConfig = async (namespace, key) => {
  const response = await metadataRequest({
    path: `/v1/config/${namespace}/${encodeURIComponent(key)}`,
    method: 'DELETE',
  });
  assert(
    response.ok,
    `metadata config ${namespace}/${key} delete failed: HTTP ${response.status}`,
    response.body,
  );
};

const loginWithFetch = async (email, password) => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await readBody(response);
  assert(response.ok, `login ${email} failed: HTTP ${response.status}`, body);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, `login ${email} did not return session cookie`, body);
  return { body, cookie };
};

const internalMcpHeaders = (user) => ({
  Authorization: `Bearer ${config.internalMcpToken}`,
  'x-askdata-user-id': `member-${user.email}`,
  'x-askdata-user-email': user.email,
  'x-askdata-user-roles': user.role,
});

const getAdminModel = async () => {
  const { cookie } = await loginWithFetch(config.adminEmail, config.adminPassword);
  const knowledge = await requestJson({
    cookie,
    path: `/api/config-center/project-knowledge?projectId=${config.projectId}`,
  });
  const groups = knowledge.body?.groups || [];
  const model = (groups.find((group) => group.key === 'data_models')?.items || [])[0];
  return {
    id: model?.id ? String(model.id) : '',
    referenceName: model?.referenceName || model?.name || '',
  };
};

const installSmokeMembers = async (model) => {
  const original = await readMetadataConfig('user', 'default');
  const members = Array.isArray(original.value.members)
    ? original.value.members
    : [];
  const nextMembers = members.filter(
    (member) =>
      member.email !== analyst.email && member.email !== projectAdmin.email,
  );
  const scopedModelIds = model.id ? [model.id] : [];
  nextMembers.push(
    {
      email: analyst.email,
      displayName: 'Permission Smoke Analyst',
      password: config.memberPassword,
      roles: ['analyst'],
      projectIds: [config.projectId],
      modelIds: scopedModelIds,
      projectPermissions: [
        {
          projectId: config.projectId,
          functionalModules: ['ask'],
          modelIds: scopedModelIds,
          llmProfile: 'default_generation',
        },
      ],
    },
    {
      email: projectAdmin.email,
      displayName: 'Permission Smoke Project Admin',
      password: config.memberPassword,
      roles: ['project_admin'],
      projectIds: [config.projectId],
      modelIds: scopedModelIds,
      projectPermissions: [
        {
          projectId: config.projectId,
          functionalModules: ['ask', 'settings', 'runtime', 'knowledge'],
          modelIds: scopedModelIds,
          llmProfile: 'default_generation',
        },
      ],
    },
  );
  await writeMetadataConfig('user', 'default', {
    ...original.value,
    defaultRole: original.value.defaultRole || 'analyst',
    members: nextMembers,
  });
  return original;
};

const restoreSmokeMembers = async (original) => {
  if (!original) return;
  if (original.exists) {
    await writeMetadataConfig('user', 'default', original.value);
    return;
  }
  await deleteMetadataConfig('user', 'default');
};

const checkAnalyst = async (cookie, model) => {
  const me = await requestJson({ cookie, path: '/api/auth/me' });
  assert(
    Number(me.body?.user?.currentProjectId) === config.projectId,
    'analyst current project mismatch',
    me.body,
  );
  assert(
    me.body?.permissions?.modules?.includes('ask'),
    'analyst should have ask module',
    me.body?.permissions,
  );
  assert(
    !me.body?.permissions?.modules?.includes('settings'),
    'analyst should not have settings module',
    me.body?.permissions,
  );

  const projects = await requestJson({ cookie, path: '/api/projects' });
  assert(
    projects.body?.items?.length === 1 &&
      Number(projects.body.items[0].id) === config.projectId,
    'analyst should only see the scoped project',
    projects.body,
  );

  const settingsStatus = await requestJson({
    cookie,
    path: '/api/config-center/status',
    expectOk: false,
  });
  assert(
    settingsStatus.status === 403,
    'analyst should be blocked from config center status',
    settingsStatus,
  );

  const policy = await requestJson({
    path: '/api/internal/mcp/policy/check',
    method: 'POST',
    headers: internalMcpHeaders(analyst),
    body: {
      tool: 'askdata.query',
      arguments: { context: { projectId: config.projectId } },
    },
  });
  assert(policy.body?.allowed === true, 'analyst askdata.query should allow', {
    policy: policy.body,
  });

  const metadata = await requestJson({
    path: '/api/internal/mcp/tools/call',
    method: 'POST',
    headers: internalMcpHeaders(analyst),
    body: {
      tool: 'askdata.metadata',
      arguments: {
        compact: true,
        limit: 5,
        context: { projectId: config.projectId },
      },
    },
  });
  assert(
    Array.isArray(metadata.body?.models),
    'analyst metadata should return visible models',
    metadata.body,
  );
  if (model.id) {
    assert(
      metadata.body.models.length <= 1 &&
        metadata.body.models.some((item) => String(item.id) === model.id),
      'analyst metadata should be limited by project model allowlist',
      { model, metadata: metadata.body },
    );
  }
};

const checkProjectAdmin = async (cookie) => {
  const me = await requestJson({ cookie, path: '/api/auth/me' });
  assert(
    me.body?.permissions?.modules?.includes('settings'),
    'project admin should have settings module in scoped project',
    me.body?.permissions,
  );
  assert(
    me.body?.permissions?.modules?.includes('runtime'),
    'project admin should have runtime module in scoped project',
    me.body?.permissions,
  );

  await requestJson({
    cookie,
    path: `/api/config-center/project/${config.projectId}`,
  });
  await requestJson({ cookie, path: '/api/ask-plus/runtimes' });

  const systemUserConfig = await requestJson({
    cookie,
    path: '/api/config-center/user/default',
    expectOk: false,
  });
  assert(
    systemUserConfig.status === 403,
    'project admin should not read system user config',
    systemUserConfig,
  );
};

const main = async () => {
  console.log(`Permission smoke target: ${config.baseUrl}`);
  console.log(`Project: ${config.projectId}`);
  let originalUserConfig = null;
  try {
    const model = await step('read admin-visible project model', getAdminModel);
    originalUserConfig = await step('install smoke members', () =>
      installSmokeMembers(model),
    );
    const analystLogin = await step('login restricted analyst', () =>
      loginWithFetch(analyst.email, config.memberPassword),
    );
    await step('restricted analyst permissions are enforced', () =>
      checkAnalyst(analystLogin.cookie, model),
    );

    const projectAdminLogin = await step('login scoped project admin', () =>
      loginWithFetch(projectAdmin.email, config.memberPassword),
    );
    await step('project admin permissions are scoped', () =>
      checkProjectAdmin(projectAdminLogin.cookie),
    );
  } finally {
    await restoreSmokeMembers(originalUserConfig).catch((error) => {
      console.warn(`[warn] failed to restore smoke members: ${error.message}`);
    });
  }
};

main().catch((error) => {
  console.error('[fail] Non-admin permission smoke failed');
  console.error(error.message);
  if (error.detail) {
    console.error(JSON.stringify(error.detail, null, 2));
  }
  process.exitCode = 1;
});
