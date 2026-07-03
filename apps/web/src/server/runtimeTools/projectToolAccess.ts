import {
  assertMcpProjectModuleAccess,
  McpUserContext,
} from '@/server/mcpAuthorization';
import {
  assertProjectMcpToolAllowed,
  normalizeAskOneToolName,
  SUPERSET_P0_TOOL_NAMES,
} from '@/server/projectMcpRegistry';
import {
  DEFAULT_PROJECT_TOOL_TIMEOUT_MS,
  getProjectRuntimeToolPolicy,
  ProjectRuntimeToolPolicy,
} from './registry';

type ProjectToolAccessInput = {
  projectId: number;
  tool: string;
  userContext?: McpUserContext;
  requireProjectMcp?: boolean;
  allowRequiresConfirmation?: boolean;
};

export type ProjectToolAccessResult = {
  allowed: boolean;
  toolId: string;
  policy: ProjectRuntimeToolPolicy | null;
  reason: string;
  statusCode: number;
  governance: {
    riskLevel?: ProjectRuntimeToolPolicy['riskLevel'];
    toolStatus?: ProjectRuntimeToolPolicy['status'];
    requireConfirmation?: boolean;
    timeoutMs: number;
    maxArtifactSizeMb: number;
    providerId?: string;
    providerName?: string;
    providerStatus?: ProjectRuntimeToolPolicy['status'];
  };
};

const projectMcpBackedTools = new Set([
  'askdata.metadata',
  'askdata.business_terms',
  'askdata.sql_examples',
  'askdata.query',
  ...SUPERSET_P0_TOOL_NAMES,
]);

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

const buildGovernance = (policy: ProjectRuntimeToolPolicy | null) => ({
  riskLevel: policy?.riskLevel,
  toolStatus: policy?.status,
  requireConfirmation: policy?.requireConfirmation,
  timeoutMs: clampNumber(
    policy?.timeoutMs,
    DEFAULT_PROJECT_TOOL_TIMEOUT_MS,
    1000,
    DEFAULT_PROJECT_TOOL_TIMEOUT_MS,
  ),
  maxArtifactSizeMb: clampNumber(policy?.maxArtifactSizeMb, 16, 1, 128),
  providerId: policy?.provider?.id,
  providerName: policy?.provider?.name,
  providerStatus: policy?.provider?.status,
});

const denied = ({
  toolId,
  policy,
  reason,
  statusCode,
}: {
  toolId: string;
  policy: ProjectRuntimeToolPolicy | null;
  reason: string;
  statusCode: number;
}): ProjectToolAccessResult => ({
  allowed: false,
  toolId,
  policy,
  reason,
  statusCode,
  governance: buildGovernance(policy),
});

export const evaluateProjectToolAccess = async ({
  projectId,
  tool,
  userContext,
  requireProjectMcp,
  allowRequiresConfirmation,
}: ProjectToolAccessInput): Promise<ProjectToolAccessResult> => {
  const toolId = normalizeAskOneToolName(tool);
  const needsProjectMcp =
    requireProjectMcp ?? projectMcpBackedTools.has(toolId);

  try {
    if (userContext) {
      await assertMcpProjectModuleAccess({
        projectId,
        userContext,
        module: 'ask',
      });
    }

    if (needsProjectMcp) {
      await assertProjectMcpToolAllowed({ projectId, tool: toolId });
    }
  } catch (error: any) {
    return denied({
      toolId,
      policy: null,
      reason: error.message || '项目工具访问被拒绝',
      statusCode: error.statusCode || 403,
    });
  }

  const policy = await getProjectRuntimeToolPolicy(projectId, toolId);
  if (!policy) {
    return {
      allowed: true,
      toolId,
      policy: null,
      reason: '工具未登记，按兼容模式放行',
      statusCode: 200,
      governance: buildGovernance(null),
    };
  }

  if (!policy.enabled) {
    return denied({
      toolId,
      policy,
      reason: `项目 ${projectId} 已禁用工具 ${toolId}`,
      statusCode: 403,
    });
  }
  if (policy.requireConfirmation && !allowRequiresConfirmation) {
    return denied({
      toolId,
      policy,
      reason: `工具 ${toolId} 需要用户确认后才能执行`,
      statusCode: 428,
    });
  }
  if (policy.status === 'REMOVED') {
    return denied({
      toolId,
      policy,
      reason: `工具 ${toolId} 已从工具注册表移除`,
      statusCode: 410,
    });
  }
  if (!policy.provider) {
    return denied({
      toolId,
      policy,
      reason: `工具 ${toolId} 未配置可用提供方`,
      statusCode: 409,
    });
  }
  if (policy.provider.status === 'REMOVED') {
    return denied({
      toolId,
      policy,
      reason: `工具 ${toolId} 当前提供方已移除`,
      statusCode: 410,
    });
  }
  return {
    allowed: true,
    toolId,
    policy,
    reason:
      policy.status === 'DEPRECATED' || policy.provider.status === 'DEPRECATED'
        ? '工具处于废弃期，但当前项目策略仍允许执行'
        : '项目工具治理允许执行',
    statusCode: 200,
    governance: buildGovernance(policy),
  };
};

export const assertProjectToolAllowed = async (
  input: ProjectToolAccessInput,
) => {
  const result = await evaluateProjectToolAccess(input);
  if (!result.allowed) {
    const error = new Error(result.reason) as Error & {
      statusCode?: number;
      governance?: ProjectToolAccessResult['governance'];
    };
    error.statusCode = result.statusCode;
    error.governance = result.governance;
    throw error;
  }
  return result;
};
