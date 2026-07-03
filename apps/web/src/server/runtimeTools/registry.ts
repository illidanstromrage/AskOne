import { getPlatformConfigValue } from '@/lib/platformConfig';

export type RuntimeToolStatus =
  | 'CANDIDATE'
  | 'TESTING'
  | 'ACTIVE'
  | 'DEPRECATED'
  | 'REMOVED';

export type RuntimeToolProvider = {
  id: string;
  toolId: string;
  toolApiVersion: string;
  provider: string;
  providerVersion: string;
  sourceType: string;
  sourceRef: string;
  sourceRevision: string;
  runtimeProfile: string;
  runtimeImage: string;
  runtimeImageVersion: string;
  adapter: string;
  validationSuite: string;
  status: RuntimeToolStatus;
};

export const DEFAULT_PROJECT_TOOL_TIMEOUT_MS = 15 * 60 * 1000;

export type RuntimeTool = {
  toolId: string;
  displayName: string;
  category: string;
  riskLevel: 'L0' | 'L1' | 'L2' | 'L3' | 'L4';
  defaultEnabled: boolean;
  status: RuntimeToolStatus;
  providers: RuntimeToolProvider[];
};

export type ProjectRuntimeToolPolicy = {
  toolId: string;
  displayName: string;
  category: string;
  riskLevel: RuntimeTool['riskLevel'];
  status: RuntimeToolStatus;
  enabled: boolean;
  requireConfirmation: boolean;
  timeoutMs: number;
  maxArtifactSizeMb: number;
  provider: {
    id: string;
    name: string;
    version: string;
    toolApiVersion: string;
    runtimeProfile: string;
    runtimeImage: string;
    runtimeImageVersion: string;
    adapter: string;
    status: RuntimeToolStatus;
  } | null;
};

const askoneMcpProvider = (
  toolId: string,
  validationSuite = `${toolId}.v1`,
): RuntimeToolProvider => ({
  id: `${toolId}:askone-mcp-server:0.1.0`,
  toolId,
  toolApiVersion: '1.0.0',
  provider: 'askone-mcp-server',
  providerVersion: '0.1.0',
  sourceType: 'workspace',
  sourceRef: 'apps/askone-mcp-server',
  sourceRevision: 'workspace',
  runtimeProfile: 'askone',
  runtimeImage: 'wren-askdata-askone-mcp-server',
  runtimeImageVersion: 'workspace',
  adapter: 'askone_mcp_adapter',
  validationSuite,
  status: 'ACTIVE',
});

const defaultPresentationDeckProvider: RuntimeToolProvider = {
  id: 'presentation.deck:ppt-master:2.7.0',
  toolId: 'presentation.deck',
  toolApiVersion: '1.0.0',
  provider: 'ppt-master',
  providerVersion: '2.7.0',
  sourceType: 'local_snapshot',
  sourceRef: 'apps/askone-mcp-server/vendor/ppt-master',
  sourceRevision: 'workspace',
  runtimeProfile: 'goose-project-container',
  runtimeImage: 'wren-askdata-goose',
  runtimeImageVersion: 'workspace',
  adapter: 'ppt_master_svg_runner',
  validationSuite: 'presentation.deck.v1',
  status: 'ACTIVE',
};

const supersetMcpTool = (
  toolId: string,
  displayName: string,
  riskLevel: RuntimeTool['riskLevel'] = 'L2',
): RuntimeTool => ({
  toolId,
  displayName,
  category: 'reporting',
  riskLevel,
  defaultEnabled: true,
  status: 'ACTIVE',
  providers: [askoneMcpProvider(toolId)],
});

const defaultRuntimeTools: RuntimeTool[] = [
  {
    toolId: 'askdata.metadata',
    displayName: '读取项目数据模型',
    category: 'data',
    riskLevel: 'L0',
    defaultEnabled: true,
    status: 'ACTIVE',
    providers: [askoneMcpProvider('askdata.metadata')],
  },
  {
    toolId: 'askdata.business_terms',
    displayName: '读取业务术语',
    category: 'knowledge',
    riskLevel: 'L0',
    defaultEnabled: true,
    status: 'ACTIVE',
    providers: [askoneMcpProvider('askdata.business_terms')],
  },
  {
    toolId: 'askdata.sql_examples',
    displayName: '读取 SQL 示例',
    category: 'knowledge',
    riskLevel: 'L0',
    defaultEnabled: true,
    status: 'ACTIVE',
    providers: [askoneMcpProvider('askdata.sql_examples')],
  },
  {
    toolId: 'askdata.query',
    displayName: '执行只读问数查询',
    category: 'data',
    riskLevel: 'L2',
    defaultEnabled: true,
    status: 'ACTIVE',
    providers: [askoneMcpProvider('askdata.query')],
  },
  {
    toolId: 'askdata.python',
    displayName: 'Python 数据科学沙箱',
    category: 'compute',
    riskLevel: 'L2',
    defaultEnabled: true,
    status: 'ACTIVE',
    providers: [askoneMcpProvider('askdata.python')],
  },
  {
    toolId: 'presentation.deck',
    displayName: '生成 PPT 演示文稿',
    category: 'office',
    riskLevel: 'L2',
    defaultEnabled: true,
    status: 'ACTIVE',
    providers: [defaultPresentationDeckProvider],
  },
  supersetMcpTool('superset.auth.exchange', '检查 Superset API 登录', 'L1'),
  supersetMcpTool('superset.dataset.resolve', '解析 Superset 数据集', 'L1'),
  supersetMcpTool('superset.sql.validate', '校验 Superset 只读 SQL', 'L1'),
  supersetMcpTool('superset.chart.create', '创建 Superset 图表'),
  supersetMcpTool('superset.dashboard.create', '创建 Superset 看板'),
  supersetMcpTool('superset.dashboard.add_chart', '挂载图表到 Superset 看板'),
  supersetMcpTool('superset.dashboard.get', '读取 Superset 看板', 'L1'),
];

const toolStatuses: RuntimeToolStatus[] = [
  'CANDIDATE',
  'TESTING',
  'ACTIVE',
  'DEPRECATED',
  'REMOVED',
];

const riskLevels: RuntimeTool['riskLevel'][] = ['L0', 'L1', 'L2', 'L3', 'L4'];

const compactText = (value: any, fallback = '') =>
  String(value || fallback).trim();

const normalizeStatus = (value: any, fallback: RuntimeToolStatus) =>
  toolStatuses.includes(value) ? value : fallback;

const normalizeRiskLevel = (
  value: any,
  fallback: RuntimeTool['riskLevel'] = 'L2',
) => (riskLevels.includes(value) ? value : fallback);

const normalizeProviders = (providers: any[]): RuntimeToolProvider[] =>
  providers
    .map((item) => {
      const toolId = compactText(item.toolId);
      const provider = compactText(item.provider);
      const providerVersion = compactText(item.providerVersion, '0.1.0');
      const id =
        compactText(item.id) ||
        [toolId, provider, providerVersion].filter(Boolean).join(':');
      return {
        id,
        toolId,
        toolApiVersion: compactText(item.toolApiVersion, '1.0.0'),
        provider,
        providerVersion,
        sourceType: compactText(item.sourceType, 'workspace'),
        sourceRef: compactText(item.sourceRef),
        sourceRevision: compactText(item.sourceRevision, 'workspace'),
        runtimeProfile: compactText(item.runtimeProfile, 'askone'),
        runtimeImage: compactText(item.runtimeImage),
        runtimeImageVersion: compactText(item.runtimeImageVersion, 'workspace'),
        adapter: compactText(item.adapter),
        validationSuite: compactText(item.validationSuite, `${toolId}.v1`),
        status: normalizeStatus(item.status, 'CANDIDATE'),
      };
    })
    .filter((item) => item.id && item.toolId && item.provider);

const normalizeTools = (tools: any[]): RuntimeTool[] =>
  tools
    .map((item) => {
      const toolId = compactText(item.toolId);
      return {
        toolId,
        displayName: compactText(item.displayName, toolId),
        category: compactText(item.category, 'custom'),
        riskLevel: normalizeRiskLevel(item.riskLevel),
        defaultEnabled: Boolean(item.defaultEnabled),
        status: normalizeStatus(item.status, 'CANDIDATE'),
        providers: normalizeProviders(item.providers || []).map((provider) => ({
          ...provider,
          toolId,
        })),
      };
    })
    .filter((item) => item.toolId);

export const normalizeRuntimeToolRegistry = (value: any = {}) => ({
  tools: normalizeTools(Array.isArray(value.tools) ? value.tools : []),
});

export const listRuntimeTools = async (): Promise<RuntimeTool[]> => {
  const config = await getPlatformConfigValue('runtime_tools', 'registry');
  const configuredTools = Array.isArray(config.tools)
    ? normalizeTools(config.tools)
    : [];

  if (!configuredTools.length) return defaultRuntimeTools;

  const byToolId = new Map(
    defaultRuntimeTools.map((tool) => [tool.toolId, tool]),
  );
  configuredTools.forEach((tool) => {
    const existing = byToolId.get(tool.toolId);
    byToolId.set(tool.toolId, {
      ...(existing || tool),
      ...tool,
      providers: tool.providers?.length
        ? tool.providers
        : existing?.providers || [],
    });
  });
  return [...byToolId.values()];
};

export const listRuntimeToolProviders = async () =>
  (await listRuntimeTools()).flatMap((tool) => tool.providers);

export const getRuntimeToolProvider = async (providerId: string) =>
  (await listRuntimeToolProviders()).find((item) => item.id === providerId) ||
  null;

export const getDefaultProviderForTool = async (toolId: string) => {
  const tool = (await listRuntimeTools()).find(
    (item) => item.toolId === toolId,
  );
  if (!tool) return null;
  return (
    tool.providers.find((item) => item.status === 'ACTIVE') ||
    tool.providers.find((item) => item.status === 'TESTING') ||
    tool.providers.find((item) => item.status === 'CANDIDATE') ||
    null
  );
};

export const readProjectRuntimeToolPolicy = async (
  projectId: number,
): Promise<ProjectRuntimeToolPolicy[]> => {
  const [registry, policyValue] = await Promise.all([
    listRuntimeTools().catch(() => []),
    getPlatformConfigValue('project_tool_policy', String(projectId)).catch(
      () => ({}),
    ),
  ]);
  const savedPolicies = (policyValue as any).policies || {};
  return registry.map((tool) => {
    const defaultProvider =
      tool.providers.find((provider) => provider.status === 'ACTIVE') ||
      tool.providers.find((provider) => provider.status === 'TESTING') ||
      tool.providers[0];
    const policy = {
      toolId: tool.toolId,
      providerId: defaultProvider?.id || '',
      enabled: tool.defaultEnabled,
      requireConfirmation: false,
      timeoutMs: DEFAULT_PROJECT_TOOL_TIMEOUT_MS,
      maxArtifactSizeMb: 16,
      ...(savedPolicies[tool.toolId] || {}),
    };
    const provider =
      tool.providers.find((item) => item.id === policy.providerId) ||
      defaultProvider;
    return {
      toolId: tool.toolId,
      displayName: tool.displayName,
      category: tool.category,
      riskLevel: tool.riskLevel,
      status: tool.status,
      enabled: Boolean(policy.enabled),
      requireConfirmation: false,
      timeoutMs: Number(policy.timeoutMs || DEFAULT_PROJECT_TOOL_TIMEOUT_MS),
      maxArtifactSizeMb: Number(policy.maxArtifactSizeMb || 16),
      provider: provider
        ? {
            id: provider.id,
            name: provider.provider,
            version: provider.providerVersion,
            toolApiVersion: provider.toolApiVersion,
            runtimeProfile: provider.runtimeProfile,
            runtimeImage: provider.runtimeImage,
            runtimeImageVersion: provider.runtimeImageVersion,
            adapter: provider.adapter,
            status: provider.status,
          }
        : null,
    };
  });
};

export const getProjectRuntimeToolPolicy = async (
  projectId: number,
  toolId: string,
) =>
  (await readProjectRuntimeToolPolicy(projectId)).find(
    (item) => item.toolId === toolId,
  ) || null;
