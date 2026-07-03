import { getPlatformConfigValue } from '@/lib/platformConfig';

export const PROJECT_MCP_NAMESPACE = 'project_mcp';

export type ProjectMcpServer = {
  key: string;
  name: string;
  type: string;
  status: string;
  enabled: boolean;
  endpoint: string;
  transport: string;
  authType: string;
  secretRef: string;
  toolNames: string[];
  skillNames: string[];
  resourceCount: number;
  validationStatus: string;
  validationReport?: Record<string, any>;
  lastValidatedAt?: string;
  lastValidatedBy?: string;
  credentialStatus?: ProjectMcpCredentialStatus;
  description: string;
};

export type ProjectMcpCredentialStatus = {
  required: boolean;
  status:
    | 'not_required'
    | 'missing'
    | 'resolved'
    | 'unresolved'
    | 'unsupported';
  source: string;
  ref: string;
  envName?: string;
  message: string;
};

export type ProjectMcpRuntimeConfig = {
  projectId: number;
  servers: ProjectMcpServer[];
  enabledServers: ProjectMcpServer[];
  allowedToolNames: string[];
  askOneToolNames: string[];
  enabledSkills: string[];
  externalServers: ProjectMcpServer[];
  updatedAt?: string;
};

const statusOptions = new Set([
  'ready',
  'empty',
  'missing',
  'disabled',
  'testing',
  'error',
]);
const typeOptions = new Set([
  'metadata',
  'business_terms',
  'sql_pairs',
  'datasource',
  'skill',
  'toolkit',
  'external',
]);
const transportOptions = new Set(['internal', 'http', 'sse', 'stdio']);
const authOptions = new Set([
  'managed',
  'none',
  'bearer',
  'secretRef',
  'oauth',
]);
const validationOptions = new Set(['untested', 'passed', 'warning', 'failed']);
const callableValidationOptions = new Set(['passed', 'warning']);

export const SUPERSET_P0_TOOL_NAMES = [
  'superset.auth.exchange',
  'superset.dataset.resolve',
  'superset.sql.validate',
  'superset.chart.create',
  'superset.dashboard.create',
  'superset.dashboard.add_chart',
  'superset.dashboard.get',
];

const askOneInternalTools = new Set([
  'askdata.metadata',
  'askdata.business_terms',
  'askdata.sql_examples',
  'askdata.query',
  ...SUPERSET_P0_TOOL_NAMES,
]);
const credentialAuthTypes = new Set(['bearer', 'secretRef', 'oauth']);
export const ASKONE_BUILTIN_SKILLS = [
  {
    name: 'askone-intent-router',
    displayName: '意图路由 Skill',
    description:
      '先判断用户意图，区分问数、配置、产物生成、能力问答和澄清场景。',
  },
  {
    name: 'askone-metadata-grounding',
    displayName: '元数据对齐 Skill',
    description:
      '要求模型、字段、指标和 SQL 口径必须由项目 metadata、业务术语或 SQL 案例证明。',
  },
  {
    name: 'askone-data-analyst',
    displayName: '数据分析 Skill',
    description:
      '指导分析助手按项目 MCP 先查元数据、再执行受控查询并解释结果。',
  },
  {
    name: 'askone-sql-author',
    displayName: 'SQL 生成 Skill',
    description: '约束 SQL 生成、修正和安全边界，避免编造表字段或执行写操作。',
  },
  {
    name: 'askone-data-sampler',
    displayName: '数据预览 Skill',
    description:
      '处理 SELECT / LIMIT 等原始数据预览场景，避免把预览误判为分析结论。',
  },
  {
    name: 'askone-artifact-producer',
    displayName: '产物生成 Skill',
    description:
      '约束图表、Excel、Word、PPTX 等产物任务走文件产物闭环，而不是口头假完成。',
  },
];

export const ASKONE_BUILTIN_SKILL_NAMES = ASKONE_BUILTIN_SKILLS.map(
  (skill) => skill.name,
);

const compactText = (value: any, fallback = '', maxLength = 240) =>
  String(value ?? fallback)
    .trim()
    .slice(0, maxLength);

const optionValue = (value: any, options: Set<string>, fallback: string) => {
  const text = compactText(value);
  return options.has(text) ? text : fallback;
};

const normalizeKey = (value: any, fallback: string) => {
  const key = compactText(value, fallback, 120);
  return /^[a-zA-Z0-9_.:-]+$/.test(key) ? key : fallback;
};

const clamp = (value: any, fallback: number, min: number, max: number) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(number, min), max);
};

export const normalizeAskOneToolName = (tool: string) => {
  const value = compactText(tool);
  if (value.startsWith('askdata.')) return value;
  if (value === 'metadata') return 'askdata.metadata';
  if (value === 'query') return 'askdata.query';
  if (value === 'business_terms') return 'askdata.business_terms';
  if (value === 'sql_examples') return 'askdata.sql_examples';
  if (value === 'python') return 'askdata.python';
  if (value === 'deck' || value === 'presentation.deck') {
    return 'presentation.deck';
  }
  return value;
};

export const toPublicAskOneToolName = (tool: string) => {
  const value = normalizeAskOneToolName(tool);
  if (value === 'askdata.metadata') return 'metadata';
  if (value === 'askdata.query') return 'query';
  if (value === 'askdata.business_terms') return 'business_terms';
  if (value === 'askdata.sql_examples') return 'sql_examples';
  if (value === 'askdata.python') return 'python';
  if (value === 'presentation.deck') return 'deck';
  return value;
};

const normalizeToolNames = (value: any) => {
  const values = Array.isArray(value)
    ? value
    : String(value || '')
        .split(',')
        .map((item) => item.trim());
  return Array.from(
    new Set(
      values
        .map((item) => normalizeAskOneToolName(String(item || '')))
        .filter((item) => /^[a-zA-Z0-9_.:-]+$/.test(item))
        .slice(0, 20),
    ),
  );
};

const normalizeSkillNames = (value: any) => {
  const values = Array.isArray(value)
    ? value
    : String(value || '')
        .split(',')
        .map((item) => item.trim());
  return Array.from(
    new Set(
      values
        .map((item) => compactText(item, '', 120))
        .filter((item) => /^[a-zA-Z0-9_.:-]+$/.test(item))
        .slice(0, 20),
    ),
  );
};

export const defaultProjectMcpServers = (
  projectId: number,
): ProjectMcpServer[] => [
  {
    key: `askdata-project-${projectId}-metadata`,
    name: '数据模型元数据 MCP',
    type: 'metadata',
    enabled: true,
    status: 'ready',
    endpoint: 'internal://askdata/metadata',
    transport: 'internal',
    authType: 'managed',
    secretRef: '',
    toolNames: ['askdata.metadata'],
    skillNames: [],
    resourceCount: 0,
    validationStatus: 'passed',
    validationReport: {},
    lastValidatedAt: '',
    lastValidatedBy: '',
    description:
      '向分析助手暴露当前项目内用户可见的数据模型、字段、物理表和关系。',
  },
  {
    key: `askdata-project-${projectId}-terms`,
    name: '业务术语 MCP',
    type: 'business_terms',
    enabled: true,
    status: 'ready',
    endpoint: 'internal://askdata/business-terms',
    transport: 'internal',
    authType: 'managed',
    secretRef: '',
    toolNames: ['askdata.business_terms'],
    skillNames: [],
    resourceCount: 0,
    validationStatus: 'passed',
    validationReport: {},
    lastValidatedAt: '',
    lastValidatedBy: '',
    description: '向分析助手暴露业务术语、业务规则和问法约束。',
  },
  {
    key: `askdata-project-${projectId}-sql-pairs`,
    name: '问题与 SQL 案例 MCP',
    type: 'sql_pairs',
    enabled: true,
    status: 'ready',
    endpoint: 'internal://askdata/sql-examples',
    transport: 'internal',
    authType: 'managed',
    secretRef: '',
    toolNames: ['askdata.sql_examples'],
    skillNames: [],
    resourceCount: 0,
    validationStatus: 'passed',
    validationReport: {},
    lastValidatedAt: '',
    lastValidatedBy: '',
    description: '向分析助手暴露人工确认过的问题与 SQL 案例。',
  },
  {
    key: `askdata-project-${projectId}-datasource`,
    name: '数据源查询 MCP',
    type: 'datasource',
    enabled: true,
    status: 'ready',
    endpoint: 'internal://askdata/query',
    transport: 'internal',
    authType: 'managed',
    secretRef: '',
    toolNames: ['askdata.query'],
    skillNames: [],
    resourceCount: 0,
    validationStatus: 'passed',
    validationReport: {},
    lastValidatedAt: '',
    lastValidatedBy: '',
    description: '向分析助手提供受控的只读查询工具。',
  },
  {
    key: `askdata-project-${projectId}-superset`,
    name: 'Superset 报表 MCP',
    type: 'toolkit',
    enabled: true,
    status: 'ready',
    endpoint: 'internal://superset/reporting',
    transport: 'internal',
    authType: 'managed',
    secretRef: '',
    toolNames: SUPERSET_P0_TOOL_NAMES,
    skillNames: [],
    resourceCount: 0,
    validationStatus: 'passed',
    validationReport: {},
    lastValidatedAt: '',
    lastValidatedBy: '',
    description:
      '向分析助手暴露 Superset 登录检查、SQL 校验、图表创建和 dashboard 创建/挂载能力。',
  },
  ...ASKONE_BUILTIN_SKILLS.map((skill) => ({
    key: `askdata-project-${projectId}-skill-${skill.name}`,
    name: skill.displayName,
    type: 'skill',
    enabled: true,
    status: 'ready',
    endpoint: `internal://askone/skills/${skill.name}`,
    transport: 'internal',
    authType: 'managed',
    secretRef: '',
    toolNames: [],
    skillNames: [skill.name],
    resourceCount: 1,
    validationStatus: 'passed',
    validationReport: {},
    lastValidatedAt: '',
    lastValidatedBy: '',
    description: skill.description,
  })),
];

export const normalizeProjectMcpServer = (
  server: any,
  index: number,
  projectId: number,
): ProjectMcpServer => {
  const fallbackKey = `askdata-project-${projectId}-external-${index + 1}`;
  const enabled =
    server?.status === 'disabled' ? false : server?.enabled !== false;
  const status = enabled
    ? optionValue(server?.status, statusOptions, 'testing')
    : 'disabled';
  return {
    key: normalizeKey(server?.key, fallbackKey),
    name: compactText(server?.name, '自定义 MCP', 80),
    type: optionValue(server?.type, typeOptions, 'external'),
    status,
    enabled,
    endpoint: compactText(server?.endpoint, '', 260),
    transport: optionValue(server?.transport, transportOptions, 'http'),
    authType: optionValue(server?.authType, authOptions, 'secretRef'),
    secretRef: compactText(server?.secretRef, '', 160),
    toolNames: normalizeToolNames(server?.toolNames),
    skillNames: normalizeSkillNames(
      server?.skillNames || (server?.type === 'skill' ? server?.toolNames : []),
    ),
    resourceCount: clamp(server?.resourceCount, 0, 0, 1_000_000),
    validationStatus: optionValue(
      server?.validationStatus,
      validationOptions,
      'untested',
    ),
    validationReport:
      server?.validationReport &&
      typeof server.validationReport === 'object' &&
      !Array.isArray(server.validationReport)
        ? server.validationReport
        : {},
    lastValidatedAt: compactText(server?.lastValidatedAt, '', 40),
    lastValidatedBy: compactText(server?.lastValidatedBy, '', 160),
    description: compactText(server?.description, '', 4000),
  };
};

export const normalizeProjectMcpConfig = (
  projectId: number,
  value: any = {},
) => ({
  projectId,
  servers: (Array.isArray(value?.servers) ? value.servers : [])
    .map((server: any, index: number) =>
      normalizeProjectMcpServer(server, index, projectId),
    )
    .filter((server: ProjectMcpServer) => server.key && server.name),
  updatedAt: value?.updatedAt,
  updatedBy: value?.updatedBy,
});

export const mergeProjectMcpServers = (
  projectId: number,
  savedValue: any = {},
): ProjectMcpServer[] => {
  const savedServers = normalizeProjectMcpConfig(projectId, savedValue).servers;
  const savedByKey = new Map<string, ProjectMcpServer>(
    savedServers.map((server) => [server.key, server]),
  );
  const baseServers = defaultProjectMcpServers(projectId);
  const mergedBase = baseServers.map((baseServer) => {
    const savedServer = savedByKey.get(baseServer.key);
    if (!savedServer) return baseServer;
    const enabled = savedServer.enabled !== false;
    return {
      ...baseServer,
      ...savedServer,
      name: savedServer.name || baseServer.name,
      endpoint: savedServer.endpoint || baseServer.endpoint,
      transport: savedServer.transport || baseServer.transport,
      authType: savedServer.authType || baseServer.authType,
      toolNames: savedServer.toolNames.length
        ? savedServer.toolNames
        : baseServer.toolNames,
      skillNames: savedServer.skillNames.length
        ? savedServer.skillNames
        : baseServer.skillNames,
      description: savedServer.description || baseServer.description,
      enabled,
      status: enabled
        ? savedServer.status === 'disabled'
          ? baseServer.status
          : savedServer.status
        : 'disabled',
      resourceCount:
        savedServer.resourceCount || savedServer.resourceCount === 0
          ? savedServer.resourceCount
          : baseServer.resourceCount,
      validationStatus:
        savedServer.validationStatus || baseServer.validationStatus,
      validationReport:
        savedServer.validationReport || baseServer.validationReport || {},
      lastValidatedAt:
        savedServer.lastValidatedAt || baseServer.lastValidatedAt || '',
      lastValidatedBy:
        savedServer.lastValidatedBy || baseServer.lastValidatedBy || '',
    };
  });
  const baseKeys = new Set(baseServers.map((server) => server.key));
  return [
    ...mergedBase,
    ...savedServers.filter((server) => !baseKeys.has(server.key)),
  ];
};

const isCallableServer = (server: ProjectMcpServer) => {
  if (
    server.enabled === false ||
    ['disabled', 'missing', 'error'].includes(server.status)
  ) {
    return false;
  }
  if (server.validationStatus === 'failed') return false;
  if (
    !isInternalAskOneServer(server) &&
    !callableValidationOptions.has(server.validationStatus)
  ) {
    return false;
  }
  const credential = summarizeMcpServerCredential(server);
  return !credential.required || credential.status === 'resolved';
};

const isInternalAskOneServer = (server: ProjectMcpServer) =>
  server.transport === 'internal' ||
  server.endpoint.startsWith('internal://askdata/') ||
  server.endpoint.startsWith('internal://askone/');

export const readProjectMcpRuntimeConfig = async (
  projectId: number,
): Promise<ProjectMcpRuntimeConfig> => {
  const savedValue = (await getPlatformConfigValue(
    PROJECT_MCP_NAMESPACE,
    String(projectId),
  ).catch(() => ({}))) as Record<string, any>;
  const servers = mergeProjectMcpServers(projectId, savedValue).map(
    (server) => ({
      ...server,
      credentialStatus: summarizeMcpServerCredential(server),
    }),
  );
  const enabledServers = servers.filter(isCallableServer);
  const allowedToolNames = Array.from(
    new Set(enabledServers.flatMap((server) => server.toolNames)),
  );
  const askOneToolNames = allowedToolNames.filter((tool) =>
    askOneInternalTools.has(tool),
  );
  const enabledSkills = Array.from(
    new Set(enabledServers.flatMap((server) => server.skillNames || [])),
  );
  return {
    projectId,
    servers,
    enabledServers,
    allowedToolNames,
    askOneToolNames,
    enabledSkills,
    externalServers: enabledServers.filter(
      (server) => !isInternalAskOneServer(server),
    ),
    updatedAt: savedValue?.updatedAt,
  };
};

export const assertProjectMcpToolAllowed = async ({
  projectId,
  tool,
}: {
  projectId: number;
  tool: string;
}) => {
  const toolId = normalizeAskOneToolName(tool);
  const config = await readProjectMcpRuntimeConfig(projectId);
  if (!config.allowedToolNames.includes(toolId)) {
    const error = new Error(
      `项目 ${projectId} 的 MCP/Skill 清单未启用工具 ${toolId}，请在配置中心启用后再使用`,
    ) as Error & { statusCode?: number };
    error.statusCode = 403;
    throw error;
  }
  return { toolId, config };
};

const resolveSecretRefDetail = (secretRef: string) => {
  const value = compactText(secretRef);
  if (!value) {
    return {
      value: '',
      source: '',
      envName: '',
      supported: false,
      present: false,
    };
  }
  if (value.startsWith('env://')) {
    const envName = value.slice('env://'.length).trim();
    const resolvedValue = envName ? process.env[envName] || '' : '';
    return {
      value: resolvedValue,
      source: 'env',
      envName,
      supported: Boolean(envName),
      present: Boolean(resolvedValue),
    };
  }
  return {
    value: '',
    source: 'unsupported',
    envName: '',
    supported: false,
    present: false,
  };
};

export const summarizeMcpServerCredential = (
  server: Pick<ProjectMcpServer, 'authType' | 'secretRef'>,
): ProjectMcpCredentialStatus => {
  const authType = compactText(server.authType);
  const secretRef = compactText(server.secretRef);
  const required = credentialAuthTypes.has(authType);
  if (!required) {
    return {
      required: false,
      status: 'not_required',
      source: authType || 'none',
      ref: '',
      message: '当前认证模式不需要凭据引用',
    };
  }
  if (!secretRef) {
    return {
      required: true,
      status: 'missing',
      source: '',
      ref: '',
      message: '认证模式需要 secretRef，但当前未配置',
    };
  }
  const resolved = resolveSecretRefDetail(secretRef);
  if (!resolved.supported) {
    return {
      required: true,
      status: 'unsupported',
      source: resolved.source || 'unsupported',
      ref: secretRef,
      message: '当前只支持 env://NAME 形式的密钥引用',
    };
  }
  if (!resolved.present) {
    return {
      required: true,
      status: 'unresolved',
      source: resolved.source,
      ref: secretRef,
      envName: resolved.envName,
      message: `环境变量 ${resolved.envName || '-'} 未配置或为空`,
    };
  }
  return {
    required: true,
    status: 'resolved',
    source: resolved.source,
    ref: secretRef,
    envName: resolved.envName,
    message: '密钥引用已解析',
  };
};

const resolveSecretRef = (secretRef: string) => {
  return resolveSecretRefDetail(secretRef).value;
};

export const buildMcpServerAuthHeaders = (server: ProjectMcpServer) => {
  if (!['bearer', 'secretRef'].includes(server.authType)) return [];
  const token = resolveSecretRef(server.secretRef);
  return token ? [{ name: 'Authorization', value: `Bearer ${token}` }] : [];
};
