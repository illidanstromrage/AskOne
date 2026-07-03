export type ProjectReadinessCheckStatus = 'PASS' | 'WARNING' | 'BLOCKED';

export type ProjectReadinessCheck = {
  key: string;
  label: string;
  status: ProjectReadinessCheckStatus;
  detail: string;
  action?: string;
  data?: Record<string, any>;
};

export type SecretRefReadiness = {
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

export type ProjectReadinessInput = {
  projectId: number;
  projectName?: string;
  datasource?: {
    key?: string;
    name?: string;
    status?: string;
    value?: Record<string, any>;
  } | null;
  supersetTarget?: {
    datasetId?: number;
    databaseId?: number;
    datasetName?: string;
    source?: string;
  } | null;
  llm?: {
    profile?: string;
    provider?: string;
    model?: string;
    secretRef?: string;
    secretStatus?: SecretRefReadiness;
  };
  functionalModules?: string[];
  totalModelCount?: number;
  visibleModelCount?: number;
  sqlPairCount?: number;
  instructionCount?: number;
  memberCount?: number;
  dataAccessSummary?: {
    total?: number;
    passed?: number;
    warnings?: number;
    missing?: number;
    ready?: boolean;
    status?: string;
    grade?: string;
  };
  mcp?: {
    allowedToolNames?: string[];
    servers?: Array<Record<string, any>>;
    enabledServers?: Array<Record<string, any>>;
  };
  toolAccess?: Array<{
    toolId: string;
    allowed: boolean;
    reason?: string;
    governance?: Record<string, any>;
  }>;
  executionSummary?: {
    total?: number;
    succeeded?: number;
    failed?: number;
    running?: number;
    fastAskCount?: number;
    analystCount?: number;
    toolLogCount?: number;
  };
  acceptanceSummary?: {
    total?: number;
    passed?: number;
    missing?: number;
    ready?: boolean;
    status?: string;
    grade?: string;
  };
};

const sensitiveKeyPattern =
  /(password|secret|token|credential|private.?key|client.?secret|api.?key|access.?key)/i;

const check = (
  key: string,
  label: string,
  status: ProjectReadinessCheckStatus,
  detail: string,
  action?: string,
  data: Record<string, any> = {},
): ProjectReadinessCheck => ({
  key,
  label,
  status,
  detail,
  action,
  data,
});

const compact = (value: any) => String(value || '').trim();

const isManagedSecretValue = (value: any) => {
  const text = compact(value);
  return (
    !text ||
    text === '[REDACTED]' ||
    text.startsWith('env://') ||
    text.startsWith('secret://') ||
    text.startsWith('vault://')
  );
};

export const findPlainSecretPaths = (value: any, prefix = ''): string[] => {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findPlainSecretPaths(item, `${prefix}[${index}]`),
    );
  }
  return Object.entries(value).flatMap(([key, item]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (item && typeof item === 'object') {
      return findPlainSecretPaths(item, path);
    }
    if (sensitiveKeyPattern.test(key) && !isManagedSecretValue(item)) {
      return [path];
    }
    return [];
  });
};

export const summarizeSecretRefReadiness = (
  secretRef?: string,
  required = false,
): SecretRefReadiness => {
  const ref = compact(secretRef);
  if (!required && !ref) {
    return {
      required: false,
      status: 'not_required',
      source: 'none',
      ref: '',
      message: '当前配置不需要密钥引用',
    };
  }
  if (!ref) {
    return {
      required: true,
      status: 'missing',
      source: '',
      ref: '',
      message: '需要密钥引用，但当前未配置',
    };
  }
  if (!ref.startsWith('env://')) {
    return {
      required: true,
      status: 'unsupported',
      source: 'unsupported',
      ref,
      message: '当前只支持 env://NAME 形式的密钥引用',
    };
  }
  const envName = ref.slice('env://'.length).trim();
  return {
    required: true,
    status: envName && process.env[envName] ? 'resolved' : 'unresolved',
    source: 'env',
    ref,
    envName,
    message:
      envName && process.env[envName]
        ? '密钥引用已解析'
        : `环境变量 ${envName || '-'} 未配置或为空`,
  };
};

const hasTool = (tools: string[], toolId: string) => tools.includes(toolId);

const toolBlocked = (toolAccess: ProjectReadinessInput['toolAccess']) =>
  (toolAccess || []).filter((item) => !item.allowed);

const toolWarnings = (toolAccess: ProjectReadinessInput['toolAccess']) =>
  (toolAccess || []).filter((item) => {
    const governance = item.governance || {};
    return (
      item.allowed &&
      (governance.requireConfirmation ||
        governance.toolStatus === 'DEPRECATED' ||
        governance.providerStatus === 'DEPRECATED')
    );
  });

export const summarizeProjectReadiness = (input: ProjectReadinessInput) => {
  const datasource = input.datasource || null;
  const supersetTarget = input.supersetTarget || null;
  const datasourceConfigured = Boolean(
    datasource?.key || datasource?.name || datasource?.status,
  );
  const supersetConfigured = Boolean(
    supersetTarget?.datasetId || supersetTarget?.databaseId,
  );
  const llmSecret =
    input.llm?.secretStatus ||
    summarizeSecretRefReadiness(input.llm?.secretRef, Boolean(input.llm));
  const modules = input.functionalModules || [];
  const dataAccess = input.dataAccessSummary || {};
  const allowedToolNames = input.mcp?.allowedToolNames || [];
  const enabledServers = input.mcp?.enabledServers || [];
  const servers = input.mcp?.servers || [];
  const blockedServers = servers.filter((server) => {
    if (server.enabled === false || server.status === 'disabled') return false;
    return !enabledServers.some((item) => item.key === server.key);
  });
  const blockedTools = toolBlocked(input.toolAccess);
  const warningTools = toolWarnings(input.toolAccess);
  const plainSecretPaths = findPlainSecretPaths(datasource?.value || {});
  const execution = input.executionSummary || {};
  const acceptance = input.acceptanceSummary || {};

  const checks: ProjectReadinessCheck[] = [
    check(
      'datasource_binding',
      '项目数据源',
      datasourceConfigured && datasource?.status !== 'missing'
        ? 'PASS'
        : 'BLOCKED',
      datasourceConfigured
        ? `${datasource?.name || datasource?.key || '数据源'} · ${
            datasource?.status || 'active'
          }`
        : '当前项目还没有绑定数据源',
      '在配置中心绑定项目数据源，并完成连接信息验收。',
      {
        datasourceKey: datasource?.key || '',
        datasourceStatus: datasource?.status || 'missing',
      },
    ),
    check(
      'llm_profile',
      '项目大模型',
      input.llm?.model && llmSecret.status !== 'unresolved'
        ? llmSecret.status === 'resolved' || llmSecret.status === 'not_required'
          ? 'PASS'
          : 'WARNING'
        : 'BLOCKED',
      input.llm?.model
        ? `${input.llm.profile || 'default_generation'} · ${
            input.llm.provider || '-'
          }/${input.llm.model} · ${llmSecret.message}`
        : '当前项目没有可用的大模型 profile',
      '在配置中心配置项目大模型，并确认 secretRef 能解析到真实密钥。',
      {
        profile: input.llm?.profile || '',
        model: input.llm?.model || '',
        secretStatus: llmSecret.status,
      },
    ),
    check(
      'functional_modules',
      '功能入口',
      modules.includes('ask')
        ? modules.includes('settings')
          ? 'PASS'
          : 'WARNING'
        : 'BLOCKED',
      modules.length
        ? `当前用户可访问 ${modules.length} 个模块：${modules.join(', ')}`
        : '当前项目没有开放任何功能入口',
      '确认项目成员至少具备 ask 入口，项目管理员具备 settings 入口。',
      { modules },
    ),
    check(
      'model_visibility',
      '可问数模型',
      Number(input.visibleModelCount || 0) > 0 ? 'PASS' : 'BLOCKED',
      `${input.visibleModelCount || 0}/${input.totalModelCount || 0} 个模型对当前策略可见`,
      '完成建模并在权限配置中授权至少一个可问数模型。',
      {
        visibleModelCount: input.visibleModelCount || 0,
        totalModelCount: input.totalModelCount || 0,
      },
    ),
    check(
      'knowledge_assets',
      '问数知识',
      Number(input.sqlPairCount || 0) + Number(input.instructionCount || 0) > 0
        ? 'PASS'
        : 'WARNING',
      `${input.sqlPairCount || 0} 个问题与 SQL / ${
        input.instructionCount || 0
      } 条业务术语`,
      '沉淀高频问题与 SQL 和业务术语，提升问数稳定性。',
      {
        sqlPairCount: input.sqlPairCount || 0,
        instructionCount: input.instructionCount || 0,
      },
    ),
    check(
      'data_access_policy',
      '数据权限策略',
      Number(dataAccess.missing || 0) > 0
        ? 'BLOCKED'
        : Number(dataAccess.warnings || 0) > 0
          ? 'WARNING'
          : 'PASS',
      dataAccess.total
        ? `${dataAccess.passed || 0}/${dataAccess.total} 通过，${
            dataAccess.warnings || 0
          } 个风险，${dataAccess.missing || 0} 个阻断`
        : '尚未生成数据权限验收结果',
      '补齐模型白名单、行级过滤、字段脱敏和过滤条件安全检查。',
      { summary: dataAccess },
    ),
    check(
      'secret_storage',
      '密钥存储',
      plainSecretPaths.length ? 'WARNING' : 'PASS',
      plainSecretPaths.length
        ? `发现 ${plainSecretPaths.length} 个疑似明文密钥字段`
        : '未发现疑似明文密钥字段',
      '将数据源、LLM、外部 MCP 凭据改为 env://、secret:// 或专用密钥服务引用。',
      { plainSecretPaths },
    ),
    check(
      'superset_target',
      'Superset 报表目标',
      supersetConfigured ? 'PASS' : 'WARNING',
      supersetConfigured
        ? `dataset ${supersetTarget?.datasetId || '-'} / database ${
            supersetTarget?.databaseId || '-'
          }${
            supersetTarget?.source
              ? ` · 来源 ${String(supersetTarget.source).replace(/_/g, ' ')}`
              : ''
          }`
        : '当前项目还没有 Superset dataset/database 目标，智能报表 create 将回退到环境变量或不可用',
      '在项目运行绑定中补齐 Superset dataset/database 目标，用于智能报表 create。',
      {
        datasetId: supersetTarget?.datasetId,
        databaseId: supersetTarget?.databaseId,
        datasetName: supersetTarget?.datasetName || '',
        source: supersetTarget?.source || 'none',
      },
    ),
    check(
      'mcp_runtime',
      'MCP/Skill 运行时清单',
      hasTool(allowedToolNames, 'askdata.metadata') &&
        hasTool(allowedToolNames, 'askdata.query')
        ? blockedServers.length
          ? 'WARNING'
          : 'PASS'
        : 'BLOCKED',
      `${enabledServers.length}/${servers.length || 0} 个 MCP 可被 Runtime 加载`,
      '启用内置 metadata/query MCP，并完成外部 MCP 验收和凭据解析。',
      {
        allowedToolNames,
        blockedServers: blockedServers.map((server) => ({
          key: server.key,
          name: server.name,
          validationStatus: server.validationStatus,
          credentialStatus: server.credentialStatus?.status,
        })),
      },
    ),
    check(
      'runtime_tool_policy',
      '项目工具策略',
      blockedTools.length
        ? 'BLOCKED'
        : warningTools.length
          ? 'WARNING'
          : 'PASS',
      blockedTools.length
        ? `${blockedTools.length} 个工具被项目策略阻断`
        : warningTools.length
          ? `${warningTools.length} 个工具需要确认或处于废弃期`
          : '核心问数工具策略允许执行',
      '在项目工具策略中启用核心 AskData 工具，并确认提供方处于可用状态。',
      {
        blockedTools,
        warningTools,
      },
    ),
    check(
      'execution_trace',
      '执行追踪',
      Number(execution.succeeded || 0) > 0 ? 'PASS' : 'WARNING',
      execution.total
        ? `${execution.succeeded || 0}/${execution.total} 成功，${
            execution.failed || 0
          } 失败，${execution.running || 0} 运行中`
        : '当前项目还没有问数执行记录',
      '完成一次通用问数和一次分析助手追问，确认执行记录、工具日志和产物可追踪。',
      execution,
    ),
    check(
      'ask_acceptance',
      '问数验收流',
      acceptance.ready
        ? 'PASS'
        : Number(acceptance.passed || 0) > 0
          ? 'WARNING'
          : 'WARNING',
      acceptance.total
        ? `${acceptance.passed || 0}/${acceptance.total} 通过 · 等级 ${
            acceptance.grade || '-'
          }`
        : '尚未开始问数验收',
      '按通用问数、升级上下文、分析助手执行、工具与产物、配置中心追踪完成验收。',
      acceptance,
    ),
    check(
      'project_members',
      '项目成员',
      Number(input.memberCount || 0) > 0 ? 'PASS' : 'WARNING',
      `${input.memberCount || 0} 个成员已登记`,
      '配置至少一个非管理员成员，用于验证项目级授权和真实使用路径。',
      { memberCount: input.memberCount || 0 },
    ),
  ];

  const passed = checks.filter((item) => item.status === 'PASS').length;
  const warnings = checks.filter((item) => item.status === 'WARNING').length;
  const blockers = checks.filter((item) => item.status === 'BLOCKED').length;
  const total = checks.length;
  const score = Math.round(((passed + warnings * 0.5) / total) * 100);

  return {
    projectId: input.projectId,
    projectName: input.projectName || `项目 ${input.projectId}`,
    generatedAt: new Date().toISOString(),
    summary: {
      total,
      passed,
      warnings,
      blockers,
      ready: blockers === 0,
      status:
        blockers > 0
          ? 'BLOCKED'
          : warnings > 0
            ? 'READY_WITH_WARNINGS'
            : 'READY',
      grade: blockers > 0 ? 'C' : warnings > 0 ? 'B' : 'A',
      score,
    },
    checks,
    nextActions: checks
      .filter((item) => item.status !== 'PASS')
      .map((item) => ({
        key: item.key,
        label: item.label,
        severity: item.status,
        action: item.action || item.detail,
      })),
  };
};
