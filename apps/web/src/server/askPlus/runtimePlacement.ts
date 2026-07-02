import { getPlatformConfigValue } from '@/lib/platformConfig';

export type RuntimeManagerNode = {
  key: string;
  label: string;
  endpoint: string;
  enabled: boolean;
  default?: boolean;
  description?: string;
  tags?: string[];
};

export type RuntimePlacementConfig = {
  mode?: 'auto' | 'node';
  nodeKey?: string;
};

export type RuntimePlacementResolution = {
  node: RuntimeManagerNode | null;
  nodes: RuntimeManagerNode[];
  requestedNodeKey: string;
  fallback: boolean;
  projectId?: number;
};

type EnvLike = Record<string, string | undefined>;

export const normalizeRuntimeManagerEndpoint = (endpoint?: string) =>
  String(endpoint || '')
    .trim()
    .replace(/\/+$/, '');

export const listRuntimeManagerNodesFromEnv = (
  env: EnvLike = process.env,
): RuntimeManagerNode[] => {
  const raw = String(
    env.GOOSE_MANAGER_ENDPOINTS || env.ASKONE_RUNTIME_MANAGER_NODES || '',
  ).trim();
  let nodes = legacyDefaultNode(env.GOOSE_MANAGER_ENDPOINT);
  if (raw) {
    try {
      nodes = parseRuntimeManagerNodes(raw);
    } catch {
      nodes = legacyDefaultNode(env.GOOSE_MANAGER_ENDPOINT);
    }
  }
  return markDefaultNode(dedupeRuntimeManagerNodes(nodes));
};

export const getRuntimeManagerNodes = () => listRuntimeManagerNodesFromEnv();

export const getDefaultRuntimeManagerNode = (
  nodes: RuntimeManagerNode[] = getRuntimeManagerNodes(),
) =>
  nodes.find((node) => node.enabled && node.default) ||
  nodes.find((node) => node.enabled) ||
  null;

export const getDefaultRuntimeManagerEndpoint = () =>
  getDefaultRuntimeManagerNode()?.endpoint || '';

export const findRuntimeManagerNode = (
  nodeKey?: string,
  nodes: RuntimeManagerNode[] = getRuntimeManagerNodes(),
) => {
  const key = String(nodeKey || '').trim();
  if (!key) return null;
  return nodes.find((node) => node.key === key && node.enabled) || null;
};

export const normalizeProjectRuntimePlacement = (
  value: any = {},
): RuntimePlacementConfig => {
  const placement = value?.runtimePlacement || value || {};
  const mode = placement.mode === 'node' ? 'node' : 'auto';
  const nodeKey = String(
    placement.nodeKey || value?.runtimeManagerNodeKey || '',
  ).trim();
  return {
    mode: nodeKey ? 'node' : mode,
    nodeKey,
  };
};

export const resolveProjectRuntimePlacement = async ({
  projectId,
  nodes = getRuntimeManagerNodes(),
  readProjectConfig = (id: number) =>
    getPlatformConfigValue('project', String(id)),
}: {
  projectId?: number;
  nodes?: RuntimeManagerNode[];
  readProjectConfig?: (projectId: number) => Promise<Record<string, any>>;
}): Promise<RuntimePlacementResolution> => {
  const defaultNode = getDefaultRuntimeManagerNode(nodes);
  if (!Number.isFinite(projectId)) {
    return {
      node: defaultNode,
      nodes,
      requestedNodeKey: '',
      fallback: false,
    };
  }

  const config = await readProjectConfig(Number(projectId)).catch(() => ({}));
  const placement = normalizeProjectRuntimePlacement(config);
  const requestedNodeKey =
    placement.mode === 'node' ? String(placement.nodeKey || '').trim() : '';
  const requestedNode = findRuntimeManagerNode(requestedNodeKey, nodes);
  return {
    node: requestedNode || defaultNode,
    nodes,
    requestedNodeKey,
    fallback: Boolean(requestedNodeKey && !requestedNode),
    projectId: Number(projectId),
  };
};

export const buildRuntimeManagerProxyEndpointForNode = ({
  runtimeKey,
  node,
  targetPort = 3100,
}: {
  runtimeKey?: string | null;
  node?: RuntimeManagerNode | null;
  targetPort?: number;
}) => {
  const endpoint = normalizeRuntimeManagerEndpoint(node?.endpoint);
  if (!runtimeKey || !endpoint) return '';
  return `${endpoint}/runtimes/${encodeURIComponent(
    runtimeKey,
  )}/proxy/${targetPort}`;
};

export const parseRuntimePlacementFromProjectConfig = (value: any = {}) =>
  normalizeProjectRuntimePlacement(value);

function legacyDefaultNode(endpoint?: string): RuntimeManagerNode[] {
  const normalizedEndpoint = normalizeRuntimeManagerEndpoint(endpoint);
  if (!normalizedEndpoint) return [];
  return [
    {
      key: 'default',
      label: '默认运行节点',
      endpoint: normalizedEndpoint,
      enabled: true,
      default: true,
    },
  ];
}

function parseRuntimeManagerNodes(raw: string): RuntimeManagerNode[] {
  if (!raw) return [];
  if (raw.startsWith('[') || raw.startsWith('{')) {
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : parsed.nodes || [];
    return items.map(normalizeRuntimeManagerNode).filter(Boolean);
  }
  return raw
    .split(/[;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const [keyPart, endpointPart] = item.includes('=')
        ? item.split(/=(.*)/s)
        : ['', item];
      const endpoint = normalizeRuntimeManagerEndpoint(endpointPart || keyPart);
      const key =
        keyPart && endpointPart ? keyPart : endpointToNodeKey(endpoint);
      return normalizeRuntimeManagerNode({ key, endpoint });
    })
    .filter(Boolean);
}

function normalizeRuntimeManagerNode(input: any): RuntimeManagerNode | null {
  const endpoint = normalizeRuntimeManagerEndpoint(
    input?.endpoint || input?.url,
  );
  if (!endpoint) return null;
  const key = sanitizeNodeKey(
    input?.key || input?.id || endpointToNodeKey(endpoint),
  );
  return {
    key,
    label: String(input?.label || input?.name || key).trim(),
    endpoint,
    enabled: input?.enabled !== false,
    default: Boolean(input?.default),
    description: String(input?.description || '').trim() || undefined,
    tags: Array.isArray(input?.tags)
      ? input.tags.map((tag: any) => String(tag || '').trim()).filter(Boolean)
      : undefined,
  };
}

function dedupeRuntimeManagerNodes(nodes: Array<RuntimeManagerNode | null>) {
  const seen = new Set<string>();
  return nodes.filter((node): node is RuntimeManagerNode => {
    if (!node || seen.has(node.key)) return false;
    seen.add(node.key);
    return true;
  });
}

function markDefaultNode(nodes: RuntimeManagerNode[]) {
  const hasDefaultEnabled = nodes.some((node) => node.enabled && node.default);
  let defaultAssigned = hasDefaultEnabled;
  return nodes.map((node) => {
    if (!hasDefaultEnabled && !defaultAssigned && node.enabled) {
      defaultAssigned = true;
      return { ...node, default: true };
    }
    return { ...node, default: Boolean(node.default && node.enabled) };
  });
}

function endpointToNodeKey(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return sanitizeNodeKey(url.hostname || 'default');
  } catch {
    return 'default';
  }
}

function sanitizeNodeKey(value: string) {
  return (
    String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'default'
  );
}
