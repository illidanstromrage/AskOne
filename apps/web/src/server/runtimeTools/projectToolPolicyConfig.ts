import { listRuntimeTools, RuntimeTool } from './registry';
import { DEFAULT_PROJECT_TOOL_TIMEOUT_MS } from './registry';

type ProjectToolPolicyValue = {
  projectId: number;
  policies: Record<string, any>;
  updatedAt: string;
};

const clampNumber = (
  value: any,
  fallback: number,
  min: number,
  max: number,
) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(number, min), max);
};

const statusError = (message: string, statusCode = 400) => {
  const error = new Error(message) as Error & { statusCode?: number };
  error.statusCode = statusCode;
  return error;
};

export const normalizeProjectToolPolicyConfig = (
  key: string,
  value: any,
): ProjectToolPolicyValue => {
  const policies = Object.entries(value?.policies || {}).reduce(
    (record: Record<string, any>, [toolId, policy]: [string, any]) => {
      const normalizedToolId = String(policy?.toolId || toolId || '').trim();
      if (!/^[a-zA-Z0-9_.:-]+$/.test(normalizedToolId)) return record;
      record[normalizedToolId] = {
        toolId: normalizedToolId,
        providerId: String(policy?.providerId || '').trim(),
        enabled: Boolean(policy?.enabled),
        requireConfirmation: Boolean(policy?.requireConfirmation),
        timeoutMs: clampNumber(
          policy?.timeoutMs,
          DEFAULT_PROJECT_TOOL_TIMEOUT_MS,
          1000,
          DEFAULT_PROJECT_TOOL_TIMEOUT_MS,
        ),
        maxArtifactSizeMb: clampNumber(policy?.maxArtifactSizeMb, 16, 1, 128),
      };
      return record;
    },
    {},
  );
  return {
    projectId: Number(value?.projectId || key),
    policies,
    updatedAt: value?.updatedAt || new Date().toISOString(),
  };
};

export const validateProjectToolPolicyConfig = async (
  value: ProjectToolPolicyValue,
  registryLoader: () => Promise<RuntimeTool[]> = listRuntimeTools,
) => {
  const registry = await registryLoader();
  const toolsById = new Map(registry.map((tool) => [tool.toolId, tool]));
  const blockers: string[] = [];

  Object.values(value.policies || {}).forEach((policy: any) => {
    if (!policy?.enabled) return;
    const tool = toolsById.get(policy.toolId);
    if (!tool) {
      blockers.push(`${policy.toolId}: 工具未登记`);
      return;
    }
    const provider = (tool.providers || []).find(
      (item) => item.id === policy.providerId,
    );
    if (tool.status === 'REMOVED') {
      blockers.push(`${tool.displayName || tool.toolId}: 工具已移除`);
    }
    if (!policy.providerId || !provider) {
      blockers.push(`${tool.displayName || tool.toolId}: Provider 缺失`);
    } else if (provider.status === 'REMOVED') {
      blockers.push(`${tool.displayName || tool.toolId}: Provider 已移除`);
    }
  });

  if (blockers.length) {
    throw statusError(
      `项目工具策略不可保存：${blockers.slice(0, 5).join('；')}`,
    );
  }

  return value;
};
