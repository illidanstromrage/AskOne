import { recordAuditEvent } from '@/lib/audit';
import { assertMcpProjectModuleAccess } from './mcpAuthorization';
import {
  ProjectMcpServer,
  buildMcpServerAuthHeaders,
  readProjectMcpRuntimeConfig,
} from './projectMcpRegistry';
import { verifyMcpContextToken } from './mcpContextToken';

type ProjectExternalMcpRpcInput = {
  projectId: number;
  serverKey: string;
  message: any;
  userContext?: {
    userId?: string;
    email?: string;
    roles?: string[];
    attributes?: Record<string, any>;
  };
  sessionId?: string;
  allowedToolNames?: string[];
};

const statusError = (message: string, statusCode: number) => {
  const error = new Error(message) as Error & { statusCode?: number };
  error.statusCode = statusCode;
  return error;
};

const headersArrayToObject = (
  headers: Array<{ name: string; value: string }>,
) =>
  headers.reduce(
    (record, header) => ({
      ...record,
      [header.name]: header.value,
    }),
    {} as Record<string, string>,
  );

const withTimeout = async (
  input: string,
  init: RequestInit = {},
  timeoutMs = 30000,
) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const jsonRpcError = (id: any, code: number, message: string) => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
});

const getAllowedExternalToolNames = (
  server: ProjectMcpServer,
  allowedToolNames?: string[],
) => {
  const projectAllowed = new Set(
    (Array.isArray(server.toolNames) ? server.toolNames : []).filter(Boolean),
  );
  if (!Array.isArray(allowedToolNames)) return projectAllowed;
  const tokenAllowed = new Set(allowedToolNames.filter(Boolean));
  return new Set(
    Array.from(projectAllowed).filter((toolName) => tokenAllowed.has(toolName)),
  );
};

const assertExternalToolAllowed = (
  server: ProjectMcpServer,
  toolName: string,
  allowedToolNames?: string[],
) => {
  const allowedTools = getAllowedExternalToolNames(server, allowedToolNames);
  if (!allowedTools.has(toolName)) {
    throw statusError(`项目外部 MCP 未启用工具 ${toolName}`, 403);
  }
};

const filterToolsListResult = (
  server: ProjectMcpServer,
  result: any,
  allowedToolNames?: string[],
) => {
  const tools = Array.isArray(result?.result?.tools) ? result.result.tools : [];
  const allowedTools = getAllowedExternalToolNames(server, allowedToolNames);
  return {
    ...result,
    result: {
      ...(result?.result || {}),
      tools: tools.filter((tool: any) =>
        allowedTools.has(String(tool?.name || '')),
      ),
    },
  };
};

export const authorizeProjectExternalMcpToken = ({
  token,
  projectId,
  serverKey,
  secret,
}: {
  token: string;
  projectId: number;
  serverKey: string;
  secret?: string;
}) => {
  const payload = verifyMcpContextToken(token, secret);
  if (Number(payload.projectId) !== Number(projectId)) {
    throw statusError('MCP context token project mismatch', 403);
  }
  if (!payload.allowedServerKeys.includes(serverKey)) {
    throw statusError('MCP context token server not allowed', 403);
  }
  return {
    sessionId: payload.sessionId,
    userContext: {
      userId: payload.userId,
      email: payload.userEmail,
      roles: payload.userRoles || [],
    },
    allowedToolNames: payload.allowedTools || [],
  };
};

const findExternalMcpServer = async ({
  projectId,
  serverKey,
}: {
  projectId: number;
  serverKey: string;
}) => {
  const config = await readProjectMcpRuntimeConfig(projectId);
  const server = (config.externalServers || []).find(
    (item: ProjectMcpServer) => item.key === serverKey,
  );
  if (!server) {
    throw statusError(`项目外部 MCP 不存在或不可调用：${serverKey}`, 404);
  }
  if (server.transport !== 'http') {
    throw statusError(
      '平台代理当前只支持 HTTP MCP；SSE/stdio 请保持禁用或显式 direct 兼容',
      400,
    );
  }
  if (!server.endpoint) {
    throw statusError('项目外部 MCP 缺少 endpoint', 400);
  }
  return server;
};

const buildExternalRequestHeaders = ({
  server,
  projectId,
  sessionId,
  userContext,
}: {
  server: ProjectMcpServer;
  projectId: number;
  sessionId?: string;
  userContext?: ProjectExternalMcpRpcInput['userContext'];
}) => ({
  'content-type': 'application/json',
  ...headersArrayToObject(buildMcpServerAuthHeaders(server)),
  'x-askdata-project-id': String(projectId),
  ...(sessionId ? { 'x-askdata-session-id': sessionId } : {}),
  ...(userContext?.userId ? { 'x-askdata-user-id': userContext.userId } : {}),
  ...(userContext?.email ? { 'x-askdata-user-email': userContext.email } : {}),
  ...(userContext?.roles?.length
    ? { 'x-askdata-user-roles': userContext.roles.join(',') }
    : {}),
});

const readJsonResponse = async (response: any) => {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw statusError('外部 MCP 返回了非 JSON 响应', 502);
  }
};

const forwardExternalMcpMessage = async ({
  server,
  projectId,
  sessionId,
  userContext,
  message,
}: {
  server: ProjectMcpServer;
  projectId: number;
  sessionId?: string;
  userContext?: ProjectExternalMcpRpcInput['userContext'];
  message: any;
}) => {
  const response = await withTimeout(server.endpoint, {
    method: 'POST',
    headers: buildExternalRequestHeaders({
      server,
      projectId,
      sessionId,
      userContext,
    }),
    body: JSON.stringify(message),
  });
  const body = await readJsonResponse(response);
  if (!response.ok) {
    throw statusError(
      body?.error?.message || body?.error || `外部 MCP HTTP ${response.status}`,
      502,
    );
  }
  return body;
};

export const handleProjectExternalMcpRpc = async ({
  projectId,
  serverKey,
  message,
  userContext,
  sessionId,
  allowedToolNames,
}: ProjectExternalMcpRpcInput) => {
  if (!Number.isFinite(projectId)) {
    throw statusError('projectId is required', 400);
  }
  await assertMcpProjectModuleAccess({
    projectId,
    module: 'ask',
    userContext,
  });

  const server = await findExternalMcpServer({ projectId, serverKey });
  const method = String(message?.method || '');
  const toolName = String(message?.params?.name || '');
  const startedAt = Date.now();

  if (method === 'tools/call') {
    assertExternalToolAllowed(server, toolName, allowedToolNames);
  }

  try {
    const result = await forwardExternalMcpMessage({
      server,
      projectId,
      sessionId,
      userContext,
      message,
    });

    const filteredResult =
      method === 'tools/list'
        ? filterToolsListResult(server, result, allowedToolNames)
        : result;
    if (method === 'tools/call') {
      await recordAuditEvent({
        eventType: 'mcp_tool',
        actorId: userContext?.email,
        projectId,
        status:
          filteredResult?.error || filteredResult?.result?.isError
            ? 'failed'
            : 'success',
        action: 'call',
        resourceType: 'external_mcp_tool',
        resourceId: `${server.key}:${toolName}`,
        metadata: {
          transport: 'json_rpc_proxy',
          serverKey: server.key,
          tool: toolName,
          durationMs: Date.now() - startedAt,
          argsKeys: Object.keys(message?.params?.arguments || {}),
          roles: userContext?.roles || [],
        },
      });
    }
    return filteredResult;
  } catch (error: any) {
    if (method === 'tools/call') {
      await recordAuditEvent({
        eventType: 'mcp_tool',
        actorId: userContext?.email,
        projectId,
        status: error.statusCode === 403 ? 'blocked' : 'failed',
        action: 'call',
        resourceType: 'external_mcp_tool',
        resourceId: `${server.key}:${toolName || 'unknown'}`,
        metadata: {
          transport: 'json_rpc_proxy',
          serverKey: server.key,
          tool: toolName,
          statusCode: error.statusCode || 500,
          error: error.message,
          roles: userContext?.roles || [],
        },
      });
    }
    throw error;
  }
};

export const handleProjectExternalMcpRpcBatch = async (
  input: Omit<ProjectExternalMcpRpcInput, 'message'> & { body: any },
) => {
  const messages = Array.isArray(input.body) ? input.body : [input.body];
  const results = await Promise.all(
    messages.map((message) =>
      handleProjectExternalMcpRpc({
        ...input,
        message,
      }).catch((error: any) =>
        jsonRpcError(
          message?.id,
          error.statusCode === 403 ? -32001 : -32000,
          error.message || String(error),
        ),
      ),
    ),
  );
  return Array.isArray(input.body) ? results : results[0];
};
