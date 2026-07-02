export type CapabilityLoadState = 'loadable' | 'blocked' | 'not_in_mode';

export type CapabilityKind =
  | 'result_product'
  | 'mcp'
  | 'skill'
  | 'runtime_tool';

export type CapabilityCenterMode = 'ask_lite' | 'deep_analysis';

export type CapabilityRecord = {
  id: string;
  kind: CapabilityKind;
  name: string;
  category: string;
  description?: string;
  loadState: CapabilityLoadState;
  blockedReason?: string;
  toolIds?: string[];
  skillIds?: string[];
};

export type CapabilityManifest = {
  allowedToolIds: string[];
  runtimeToolIds: string[];
  gooseSkillIds: string[];
  externalMcpServerKeys: string[];
  resultProductIds: string[];
  blockedCapabilityIds: string[];
  gooseBuiltinExtensions?: string[];
  optionalGooseBuiltinExtensions?: string[];
  blockedGooseBuiltinExtensions?: string[];
  pythonRuntimeProfileId?: string;
  gooseExtensions?: unknown[];
};

export type CapabilitySummary = {
  total: number;
  loadable: number;
  blocked: number;
  notInMode: number;
};

export type CapabilityCenterView = {
  projectId: number;
  mode: CapabilityCenterMode;
  capabilities: CapabilityRecord[];
  manifest: CapabilityManifest;
  summary: CapabilitySummary;
};

export type CapabilityRow = {
  id: string;
  kind: CapabilityKind;
  kindLabel: string;
  name: string;
  category: string;
  state: CapabilityLoadState;
  stateLabel: string;
  detail: string;
  toolIds: string[];
  skillIds: string[];
};

const kindLabels: Record<CapabilityKind, string> = {
  result_product: '结果产品',
  mcp: 'MCP',
  skill: 'Skill',
  runtime_tool: 'Runtime 工具',
};

const loadStateLabels: Record<CapabilityLoadState, string> = {
  loadable: '会加载',
  blocked: '已阻断',
  not_in_mode: '当前模式不加载',
};

const loadStateRank: Record<CapabilityLoadState, number> = {
  blocked: 0,
  loadable: 1,
  not_in_mode: 2,
};

const kindRank: Record<CapabilityKind, number> = {
  runtime_tool: 0,
  mcp: 1,
  skill: 2,
  result_product: 3,
};

export const capabilityKindLabel = (kind: string) =>
  kindLabels[kind as CapabilityKind] || kind || '-';

export const capabilityLoadStateLabel = (state: string) =>
  loadStateLabels[state as CapabilityLoadState] || state || '-';

const normalizeStringList = (value: unknown) =>
  Array.isArray(value)
    ? value.map((item) => String(item || '').trim()).filter(Boolean)
    : [];

export const buildCapabilityTableRows = (
  view?: Partial<CapabilityCenterView> | null,
): CapabilityRow[] =>
  (Array.isArray(view?.capabilities) ? view.capabilities : [])
    .map((item) => {
      const state = String(item.loadState || 'blocked') as CapabilityLoadState;
      const kind = String(item.kind || 'mcp') as CapabilityKind;
      return {
        id: String(item.id || ''),
        kind,
        kindLabel: capabilityKindLabel(item.kind),
        name: String(item.name || item.id || '-'),
        category: String(item.category || '-'),
        state,
        stateLabel: capabilityLoadStateLabel(state),
        detail:
          String(item.blockedReason || item.description || '').trim() || '-',
        toolIds: normalizeStringList(item.toolIds),
        skillIds: normalizeStringList(item.skillIds),
      };
    })
    .sort((left, right) => {
      const stateRank =
        (loadStateRank[left.state] ?? 9) - (loadStateRank[right.state] ?? 9);
      if (stateRank !== 0) return stateRank;
      const capabilityKindRank =
        (kindRank[left.kind] ?? 9) - (kindRank[right.kind] ?? 9);
      if (capabilityKindRank !== 0) return capabilityKindRank;
      return left.id.localeCompare(right.id);
    });

export const buildManifestTags = (
  manifest?: Partial<CapabilityManifest> | null,
) => [
  {
    label: '可调用工具',
    value: String((manifest?.allowedToolIds || []).length),
  },
  {
    label: 'Runtime 工具',
    value: String((manifest?.runtimeToolIds || []).length),
  },
  {
    label: 'Goose Skills',
    value: String((manifest?.gooseSkillIds || []).length),
  },
  {
    label: 'Goose 扩展',
    value: String((manifest?.gooseExtensions || []).length),
  },
  {
    label: 'Goose Builtins',
    value: String((manifest?.gooseBuiltinExtensions || []).length),
  },
  {
    label: 'Python Profile',
    value: String(manifest?.pythonRuntimeProfileId || 'none'),
  },
  {
    label: '外部 MCP',
    value: String((manifest?.externalMcpServerKeys || []).length),
  },
  {
    label: '结果产品',
    value: String((manifest?.resultProductIds || []).length),
  },
  {
    label: '阻断项',
    value: String((manifest?.blockedCapabilityIds || []).length),
  },
];
