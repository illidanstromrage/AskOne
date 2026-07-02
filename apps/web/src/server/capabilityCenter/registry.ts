import {
  ProjectMcpServer,
  readProjectMcpRuntimeConfig,
} from '@/server/projectMcpRegistry';
import {
  ProjectRuntimeToolPolicy,
  readProjectRuntimeToolPolicy,
} from '@/server/runtimeTools/registry';
import {
  filterSkillIdsForCapabilityPack,
  filterToolIdsForCapabilityPack,
  getPythonRuntimeProfileForCapabilityPack,
  getGooseCapabilityPack,
  GooseCapabilityPackId,
  listBlockedGooseBuiltinExtensionsForCapabilityPack,
  listGooseBuiltinExtensionsForCapabilityPack,
  listOptionalGooseBuiltinExtensionsForCapabilityPack,
  listResultProductIdsForCapabilityPack,
  PythonRuntimeProfileId,
  resolveGooseCapabilityPackId,
} from '@/server/goosePlatform/capabilityPacks';

export type CapabilityKind =
  | 'result_product'
  | 'mcp'
  | 'skill'
  | 'runtime_tool';

export type CapabilityLifecycle =
  | 'CANDIDATE'
  | 'TESTING'
  | 'ACTIVE'
  | 'DEPRECATED'
  | 'REMOVED';

export type CapabilityLoadState = 'loadable' | 'blocked' | 'not_in_mode';

export type CapabilityRiskLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'L4';

export type CapabilityDescriptor = {
  id: string;
  kind: CapabilityKind;
  name: string;
  category: string;
  description: string;
  lifecycle: CapabilityLifecycle;
  riskLevel: CapabilityRiskLevel;
  defaultModes: GooseCapabilityPackId[];
};

export type ProjectCapability = CapabilityDescriptor & {
  projectId: number;
  source: 'askone_result' | 'project_mcp' | 'project_skill' | 'runtime_tool';
  providerId?: string;
  serverKey?: string;
  toolIds: string[];
  skillIds: string[];
  loadState: CapabilityLoadState;
  blockedReason?: string;
  validationStatus?: string;
  credentialStatus?: string;
};

export type ProjectRuntimeSessionManifest = {
  projectId: number;
  mode: GooseCapabilityPackId;
  allowedToolIds: string[];
  askOneToolIds: string[];
  runtimeToolIds: string[];
  gooseSkillIds: string[];
  mcpServerKeys: string[];
  externalMcpServerKeys: string[];
  externalToolIds: string[];
  resultProductIds: string[];
  blockedCapabilityIds: string[];
  gooseBuiltinExtensions: string[];
  optionalGooseBuiltinExtensions: string[];
  blockedGooseBuiltinExtensions: string[];
  pythonRuntimeProfileId: PythonRuntimeProfileId;
  gooseExtensions: GooseExtensionManifest[];
};

export type GooseExtensionManifest = {
  key: string;
  kind: 'mcp' | 'skill';
  transport: 'internal' | 'http' | 'sse' | 'stdio' | 'skill';
  source: 'askone_mcp_gateway' | 'project_mcp' | 'goose_skill';
  toolIds: string[];
  availableTools: string[];
  skillIds: string[];
  enforcement: string[];
};

export type ProjectCapabilityView = {
  projectId: number;
  mode: GooseCapabilityPackId;
  capabilities: ProjectCapability[];
  manifest: ProjectRuntimeSessionManifest;
  summary: {
    total: number;
    loadable: number;
    blocked: number;
    notInMode: number;
    byKind: Record<CapabilityKind, number>;
  };
};

const RESULT_PRODUCT_CAPABILITIES: CapabilityDescriptor[] = [
  {
    id: 'askone.result.sql',
    kind: 'result_product',
    name: 'SQL',
    category: 'ask_result',
    description: '保存、展示和审计问数生成的最终 SQL。',
    lifecycle: 'ACTIVE',
    riskLevel: 'L0',
    defaultModes: ['ask_lite', 'deep_analysis'],
  },
  {
    id: 'askone.result.table',
    kind: 'result_product',
    name: '结果表格',
    category: 'ask_result',
    description: '展示结构化查询结果，支持导出 CSV / Excel。',
    lifecycle: 'ACTIVE',
    riskLevel: 'L0',
    defaultModes: ['ask_lite', 'deep_analysis'],
  },
  {
    id: 'askone.result.card',
    kind: 'result_product',
    name: '结果卡片',
    category: 'visualization',
    description: '以结构化图表口径渲染问数结果卡片。',
    lifecycle: 'ACTIVE',
    riskLevel: 'L1',
    defaultModes: ['ask_lite', 'deep_analysis'],
  },
];

const PROJECT_MCP_BACKED_TOOL_IDS = new Set([
  'askdata.metadata',
  'askdata.business_terms',
  'askdata.sql_examples',
  'askdata.query',
]);

const lifecycleFromStatus = (status?: string): CapabilityLifecycle => {
  const normalized = String(status || 'ACTIVE').toUpperCase();
  if (
    ['CANDIDATE', 'TESTING', 'ACTIVE', 'DEPRECATED', 'REMOVED'].includes(
      normalized,
    )
  ) {
    return normalized as CapabilityLifecycle;
  }
  return 'ACTIVE';
};

const resultProductsForMode = (
  projectId: number,
  mode: GooseCapabilityPackId,
): ProjectCapability[] => {
  const enabledResultProducts = new Set(
    listResultProductIdsForCapabilityPack(mode),
  );
  return RESULT_PRODUCT_CAPABILITIES.map((item) => ({
    ...item,
    projectId,
    source: 'askone_result',
    toolIds: [],
    skillIds: [],
    loadState: enabledResultProducts.has(item.id) ? 'loadable' : 'not_in_mode',
  }));
};

export const listResultProductCapabilities = () => [
  ...RESULT_PRODUCT_CAPABILITIES,
];

const normalizeList = (value: any) =>
  Array.from(
    new Set(
      (Array.isArray(value) ? value : [])
        .map((item) => String(item || '').trim())
        .filter(Boolean),
    ),
  );

const serverIsRuntimeLoadable = (
  server: ProjectMcpServer,
  runtimeEnabledServerKeys: Set<string>,
) => runtimeEnabledServerKeys.has(server.key);

const blockedReasonForRuntimeTool = (policy: ProjectRuntimeToolPolicy) => {
  if (!policy.enabled) return '项目工具策略已停用';
  if (policy.status === 'REMOVED') return '工具已从注册表移除';
  if (!policy.provider) return '工具缺少可用 Provider';
  if (policy.provider.status === 'REMOVED') return '工具 Provider 已移除';
  return '';
};

const blockedReasonForProjectToolPolicy = (
  server: ProjectMcpServer,
  runtimePoliciesByToolId: Map<string, ProjectRuntimeToolPolicy>,
) => {
  for (const toolId of normalizeList(server.toolNames)) {
    if (!PROJECT_MCP_BACKED_TOOL_IDS.has(toolId)) continue;
    const policy = runtimePoliciesByToolId.get(toolId);
    if (!policy) continue;
    const reason = blockedReasonForRuntimeTool(policy);
    if (reason) return `工具 ${toolId}：${reason}`;
  }
  return '';
};

const blockedReasonForProjectServer = (
  server: ProjectMcpServer,
  runtimeEnabledServerKeys: Set<string>,
  runtimePoliciesByToolId: Map<string, ProjectRuntimeToolPolicy>,
) => {
  if (server.enabled === false || server.status === 'disabled') {
    return '项目能力已停用';
  }
  if (['missing', 'error'].includes(server.status)) {
    return `项目能力状态为 ${server.status}`;
  }
  if (server.validationStatus === 'failed') return '能力验收失败';
  const toolPolicyBlockedReason = blockedReasonForProjectToolPolicy(
    server,
    runtimePoliciesByToolId,
  );
  if (toolPolicyBlockedReason) return toolPolicyBlockedReason;
  if (!serverIsRuntimeLoadable(server, runtimeEnabledServerKeys)) {
    const credential = server.credentialStatus?.status;
    if (
      credential &&
      credential !== 'resolved' &&
      credential !== 'not_required'
    ) {
      return server.credentialStatus?.message || `凭据状态为 ${credential}`;
    }
    if (
      server.transport !== 'internal' &&
      !['passed', 'warning'].includes(server.validationStatus || '')
    ) {
      return '外部能力尚未完成验收';
    }
    return '项目 MCP 运行时阻断';
  }
  return '';
};

const projectServerToCapabilities = ({
  server,
  projectId,
  mode,
  runtimeEnabledServerKeys,
  runtimePoliciesByToolId,
}: {
  server: ProjectMcpServer;
  projectId: number;
  mode: GooseCapabilityPackId;
  runtimeEnabledServerKeys: Set<string>;
  runtimePoliciesByToolId: Map<string, ProjectRuntimeToolPolicy>;
}): ProjectCapability[] => {
  const skillIds = normalizeList(server.skillNames);
  const toolIds = normalizeList(server.toolNames);
  const blockedReason = blockedReasonForProjectServer(
    server,
    runtimeEnabledServerKeys,
    runtimePoliciesByToolId,
  );
  const loadState: CapabilityLoadState = blockedReason ? 'blocked' : 'loadable';

  if (server.type === 'skill') {
    const allowedSkillIds = new Set(
      filterSkillIdsForCapabilityPack(skillIds, mode),
    );
    return skillIds.map((skillId) => ({
      id: `skill.${skillId}`,
      kind: 'skill',
      name: server.name || skillId,
      category: 'skill',
      description: server.description || '项目级 Goose Skill。',
      lifecycle: lifecycleFromStatus(
        server.status === 'testing' ? 'TESTING' : 'ACTIVE',
      ),
      riskLevel: 'L1',
      defaultModes: ['deep_analysis', 'ask_lite'],
      projectId,
      source: 'project_skill',
      serverKey: server.key,
      toolIds,
      skillIds: [skillId],
      loadState: allowedSkillIds.has(skillId) ? loadState : 'not_in_mode',
      blockedReason: allowedSkillIds.has(skillId)
        ? blockedReason || undefined
        : undefined,
      validationStatus: server.validationStatus,
      credentialStatus: server.credentialStatus?.status,
    }));
  }

  const pack = getGooseCapabilityPack(mode);
  const isExternal = !(
    server.transport === 'internal' ||
    server.endpoint.startsWith('internal://askdata/') ||
    server.endpoint.startsWith('internal://askone/')
  );
  const externalAllowedInMode =
    !isExternal || pack.allowExternalMcpProxy || pack.allowExternalMcpDirect;

  return [
    {
      id: `mcp.${server.key}`,
      kind: 'mcp',
      name: server.name || server.key,
      category: server.type || 'mcp',
      description: server.description || '项目级 MCP 能力。',
      lifecycle: lifecycleFromStatus(
        server.status === 'testing' ? 'TESTING' : 'ACTIVE',
      ),
      riskLevel: server.type === 'datasource' ? 'L2' : 'L1',
      defaultModes: isExternal
        ? ['deep_analysis']
        : ['ask_lite', 'deep_analysis'],
      projectId,
      source: 'project_mcp',
      serverKey: server.key,
      toolIds,
      skillIds,
      loadState: externalAllowedInMode ? loadState : 'not_in_mode',
      blockedReason: externalAllowedInMode
        ? blockedReason || undefined
        : undefined,
      validationStatus: server.validationStatus,
      credentialStatus: server.credentialStatus?.status,
    },
  ];
};

const runtimeToolPolicyToCapability = ({
  policy,
  projectId,
  mode,
}: {
  policy: ProjectRuntimeToolPolicy;
  projectId: number;
  mode: GooseCapabilityPackId;
}): ProjectCapability => {
  const allowedInMode = filterToolIdsForCapabilityPack(
    [policy.toolId],
    mode,
  ).includes(policy.toolId);
  const blockedReason = blockedReasonForRuntimeTool(policy);
  return {
    id: `runtime.${policy.toolId}`,
    kind: 'runtime_tool',
    name: policy.displayName || policy.toolId,
    category: policy.category || 'runtime',
    description: policy.provider
      ? `${policy.provider.name} ${policy.provider.version}`
      : 'Runtime 工具。',
    lifecycle: lifecycleFromStatus(policy.status),
    riskLevel: policy.riskLevel,
    defaultModes: ['deep_analysis'],
    projectId,
    source: 'runtime_tool',
    providerId: policy.provider?.id,
    toolIds: [policy.toolId],
    skillIds: [],
    loadState: allowedInMode
      ? blockedReason
        ? 'blocked'
        : 'loadable'
      : 'not_in_mode',
    blockedReason: allowedInMode ? blockedReason || undefined : undefined,
  };
};

const summarizeCapabilities = (capabilities: ProjectCapability[]) => {
  const byKind: Record<CapabilityKind, number> = {
    result_product: 0,
    mcp: 0,
    skill: 0,
    runtime_tool: 0,
  };
  for (const capability of capabilities) {
    byKind[capability.kind] += 1;
  }
  return {
    total: capabilities.length,
    loadable: capabilities.filter((item) => item.loadState === 'loadable')
      .length,
    blocked: capabilities.filter((item) => item.loadState === 'blocked').length,
    notInMode: capabilities.filter((item) => item.loadState === 'not_in_mode')
      .length,
    byKind,
  };
};

const buildManifest = ({
  projectId,
  mode,
  capabilities,
  projectExternalServers,
}: {
  projectId: number;
  mode: GooseCapabilityPackId;
  capabilities: ProjectCapability[];
  projectExternalServers: ProjectMcpServer[];
}): ProjectRuntimeSessionManifest => {
  const loadableMcpCapabilities = capabilities.filter(
    (item) => item.kind === 'mcp' && item.loadState === 'loadable',
  );
  const loadableMcpServerKeys = Array.from(
    new Set(loadableMcpCapabilities.flatMap((item) => item.serverKey || [])),
  );
  const loadableExternalServerKeys = new Set(
    projectExternalServers
      .map((server) => server.key)
      .filter((serverKey) => loadableMcpServerKeys.includes(serverKey)),
  );
  const runtimeToolIds = capabilities
    .filter(
      (item) =>
        item.kind === 'runtime_tool' &&
        item.loadState === 'loadable' &&
        item.toolIds.some((toolId) => !PROJECT_MCP_BACKED_TOOL_IDS.has(toolId)),
    )
    .flatMap((item) =>
      item.toolIds.filter((toolId) => !PROJECT_MCP_BACKED_TOOL_IDS.has(toolId)),
    );
  const askOneToolIds = filterToolIdsForCapabilityPack(
    loadableMcpCapabilities.flatMap((item) =>
      item.toolIds.filter((toolId) => PROJECT_MCP_BACKED_TOOL_IDS.has(toolId)),
    ),
    mode,
  );
  const allowedToolIds = filterToolIdsForCapabilityPack(
    [...askOneToolIds, ...runtimeToolIds],
    mode,
  );
  const gooseSkillIds = filterSkillIdsForCapabilityPack(
    capabilities
      .filter((item) => item.kind === 'skill' && item.loadState === 'loadable')
      .flatMap((item) => item.skillIds),
    mode,
  );
  const pack = getGooseCapabilityPack(mode);
  const externalMcpServerKeys =
    pack.allowExternalMcpProxy || pack.allowExternalMcpDirect
      ? Array.from(loadableExternalServerKeys)
      : [];
  const externalToolIds =
    pack.allowExternalMcpProxy || pack.allowExternalMcpDirect
      ? Array.from(
          new Set(
            projectExternalServers
              .filter((server) => loadableExternalServerKeys.has(server.key))
              .flatMap((server) => server.toolNames),
          ),
        )
      : [];
  const askOneExtensionToolIds = Array.from(
    new Set(
      [...askOneToolIds, ...runtimeToolIds].filter((toolId) =>
        allowedToolIds.includes(toolId),
      ),
    ),
  );
  const gooseExtensions: GooseExtensionManifest[] = [
    ...(askOneExtensionToolIds.length
      ? [
          {
            key: 'askone',
            kind: 'mcp' as const,
            transport: 'http' as const,
            source: 'askone_mcp_gateway' as const,
            toolIds: askOneExtensionToolIds,
            availableTools: askOneExtensionToolIds,
            skillIds: [],
            enforcement: [
              'session_mcp_mount',
              'mcp_tools_list_allowlist',
              'mcp_tools_call_allowlist',
              'context_token',
            ],
          },
        ]
      : []),
    ...projectExternalServers
      .filter((server) => externalMcpServerKeys.includes(server.key))
      .map((server) => {
        const toolIds = normalizeList(server.toolNames).filter((toolId) =>
          externalToolIds.includes(toolId),
        );
        return {
          key: server.key,
          kind: 'mcp' as const,
          transport: server.transport as GooseExtensionManifest['transport'],
          source: 'project_mcp' as const,
          toolIds,
          availableTools: toolIds,
          skillIds: normalizeList(server.skillNames),
          enforcement: [
            'session_mcp_mount',
            'project_mcp_validation',
            'project_mcp_credentials',
            'context_token',
          ],
        };
      }),
    ...gooseSkillIds.map((skillId) => ({
      key: `skill.${skillId}`,
      kind: 'skill' as const,
      transport: 'skill' as const,
      source: 'goose_skill' as const,
      toolIds: [],
      availableTools: [],
      skillIds: [skillId],
      enforcement: ['session_skill_manifest'],
    })),
  ];

  return {
    projectId,
    mode,
    allowedToolIds,
    askOneToolIds,
    runtimeToolIds: runtimeToolIds.filter((toolId) =>
      allowedToolIds.includes(toolId),
    ),
    gooseSkillIds,
    mcpServerKeys: loadableMcpServerKeys,
    externalMcpServerKeys,
    externalToolIds,
    resultProductIds: capabilities
      .filter(
        (item) =>
          item.kind === 'result_product' && item.loadState === 'loadable',
      )
      .map((item) => item.id),
    blockedCapabilityIds: capabilities
      .filter((item) => item.loadState === 'blocked')
      .map((item) => item.id),
    gooseBuiltinExtensions: listGooseBuiltinExtensionsForCapabilityPack(mode),
    optionalGooseBuiltinExtensions:
      listOptionalGooseBuiltinExtensionsForCapabilityPack(mode),
    blockedGooseBuiltinExtensions:
      listBlockedGooseBuiltinExtensionsForCapabilityPack(mode),
    pythonRuntimeProfileId: getPythonRuntimeProfileForCapabilityPack(mode),
    gooseExtensions,
  };
};

export const buildProjectCapabilityView = async ({
  projectId,
  mode: rawMode,
}: {
  projectId: number;
  mode?: string | null;
}): Promise<ProjectCapabilityView> => {
  const mode = resolveGooseCapabilityPackId(rawMode);
  const [projectMcp, runtimePolicies] = await Promise.all([
    readProjectMcpRuntimeConfig(projectId),
    readProjectRuntimeToolPolicy(projectId),
  ]);
  const runtimeEnabledServerKeys = new Set(
    projectMcp.enabledServers.map((server) => server.key),
  );
  const runtimePoliciesByToolId = new Map(
    runtimePolicies.map((policy) => [policy.toolId, policy]),
  );
  const projectCapabilities = projectMcp.servers.flatMap((server) =>
    projectServerToCapabilities({
      server,
      projectId,
      mode,
      runtimeEnabledServerKeys,
      runtimePoliciesByToolId,
    }),
  );
  const runtimeCapabilities = runtimePolicies
    .filter((policy) => !PROJECT_MCP_BACKED_TOOL_IDS.has(policy.toolId))
    .map((policy) =>
      runtimeToolPolicyToCapability({ policy, projectId, mode }),
    );
  const capabilities = [
    ...resultProductsForMode(projectId, mode),
    ...projectCapabilities,
    ...runtimeCapabilities,
  ];
  const manifest = buildManifest({
    projectId,
    mode,
    capabilities,
    projectExternalServers: projectMcp.externalServers,
  });

  return {
    projectId,
    mode,
    capabilities,
    manifest,
    summary: summarizeCapabilities(capabilities),
  };
};
