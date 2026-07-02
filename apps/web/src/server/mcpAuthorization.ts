import type { SessionUser } from '@/lib/auth';
import { assertFunctionalModuleAccess } from '@/lib/authorization';
import type { FunctionalModule } from '@/lib/functionalModules';
import { canAccessProject } from '@/lib/projects';

export type McpUserContext = {
  userId?: string;
  email?: string;
  roles?: string[];
  attributes?: Record<string, any>;
};

const statusError = (message: string, statusCode = 403) => {
  const error = new Error(message) as Error & { statusCode?: number };
  error.statusCode = statusCode;
  return error;
};

export const toSessionUserFromMcpContext = (
  userContext?: McpUserContext,
): SessionUser | null => {
  const roles = Array.isArray(userContext?.roles)
    ? userContext.roles.filter(Boolean)
    : [];
  const email = String(userContext?.email || '').trim();
  const userId = String(userContext?.userId || email || '').trim();

  if (!email && !roles.length) return null;

  return {
    userId: userId || email || 'mcp-internal',
    email: email || `${userId || 'mcp-internal'}@internal.askone`,
    displayName: email || userId || 'MCP Internal',
    roles,
    workspaceId: 'default',
  };
};

export async function assertMcpProjectModuleAccess({
  projectId,
  userContext,
  module = 'ask',
}: {
  projectId: number;
  userContext?: McpUserContext;
  module?: FunctionalModule;
}) {
  const user = toSessionUserFromMcpContext(userContext);
  if (!user) {
    throw statusError('MCP 工具调用缺少用户上下文，已拒绝执行');
  }
  if (!(await canAccessProject(user, projectId))) {
    throw statusError('当前用户无权访问该项目 MCP 工具');
  }
  await assertFunctionalModuleAccess({
    projectId,
    email: user.email,
    roles: user.roles,
    module,
    message: `当前用户无权使用 ${module} 模块的 MCP 工具`,
  });
}
