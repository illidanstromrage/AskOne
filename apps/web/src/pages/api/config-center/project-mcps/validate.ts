import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest } from '@/lib/auth';
import { canManageProjectSettings } from '@/lib/authorization';
import { recordAuditEvent } from '@/lib/audit';
import {
  readPlatformConfigValue,
  recordConfigHistory,
  writePlatformConfigValue,
} from '@/lib/configHistory';
import {
  PROJECT_MCP_NAMESPACE,
  ProjectMcpServer,
  buildMcpServerAuthHeaders,
  readProjectMcpRuntimeConfig,
  summarizeMcpServerCredential,
} from '@/server/projectMcpRegistry';
import { callAskDataTool } from '@/pages/api/internal/mcp/tools/call';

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
  input: RequestInfo | URL,
  init: RequestInit = {},
) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

const internalToolCheck = async ({
  projectId,
  tool,
  user,
}: {
  projectId: number;
  tool: string;
  user: ReturnType<typeof getSessionFromRequest>;
}) => {
  if (tool === 'askdata.query') {
    return {
      name: tool,
      status: 'passed',
      message: '只读查询通道已登记；验收不执行真实 SQL。',
    };
  }
  const result = await callAskDataTool({
    tool,
    args: {
      compact: true,
      limit: 1,
    },
    projectId,
    userContext: {
      userId: user?.userId,
      email: user?.email,
      roles: user?.roles || [],
    },
  });
  return {
    name: tool,
    status: 'passed',
    message: '工具试调用成功',
    sampleSize: Array.isArray((result as any)?.items)
      ? (result as any).items.length
      : Array.isArray((result as any)?.models)
        ? (result as any).models.length
        : undefined,
  };
};

const validateInternalServer = async ({
  projectId,
  server,
  user,
}: {
  projectId: number;
  server: ProjectMcpServer;
  user: ReturnType<typeof getSessionFromRequest>;
}) => {
  if (server.status === 'missing' || server.enabled === false) {
    return {
      status: server.enabled === false ? 'warning' : 'failed',
      checks: [
        {
          name: 'configuration',
          status: server.enabled === false ? 'warning' : 'failed',
          message: server.enabled === false ? '当前能力已停用' : '依赖资源缺失',
        },
      ],
    };
  }
  if (server.type === 'skill') {
    const skillNames = server.skillNames || [];
    return {
      status: skillNames.length ? 'passed' : 'warning',
      checks: [
        {
          name: 'goose-skill',
          status: skillNames.length ? 'passed' : 'warning',
          message: skillNames.length
            ? `已登记 Goose skill：${skillNames.join(', ')}`
            : '未配置 skillNames，仅完成配置存在性检查。',
        },
      ],
    };
  }
  const checks = [];
  for (const tool of server.toolNames || []) {
    try {
      checks.push(await internalToolCheck({ projectId, tool, user }));
    } catch (error: any) {
      checks.push({
        name: tool,
        status: 'failed',
        message: error.message || String(error),
      });
    }
  }
  if (!checks.length) {
    checks.push({
      name: 'configuration',
      status: 'warning',
      message: '未配置工具名，仅完成配置存在性检查。',
    });
  }
  return {
    status: checks.some((check) => check.status === 'failed')
      ? 'failed'
      : checks.some((check) => check.status === 'warning')
        ? 'warning'
        : 'passed',
    checks,
  };
};

const validateExternalServer = async (server: ProjectMcpServer) => {
  if (!server.endpoint) {
    return {
      status: 'failed',
      checks: [
        {
          name: 'endpoint',
          status: 'failed',
          message: '外部 MCP 缺少 endpoint',
        },
      ],
    };
  }
  const credentialStatus = summarizeMcpServerCredential(server);
  if (credentialStatus.required && credentialStatus.status !== 'resolved') {
    return {
      status: 'failed',
      credentialStatus,
      checks: [
        {
          name: 'credential',
          status: 'failed',
          message: credentialStatus.message,
        },
      ],
    };
  }
  if (server.transport === 'stdio') {
    return {
      status: 'warning',
      checks: [
        {
          name: 'transport',
          status: 'warning',
          message: 'stdio MCP 需要在 Runtime 内验收，Web 进程只保存配置。',
        },
      ],
    };
  }
  const headers = {
    'content-type': 'application/json',
    ...headersArrayToObject(buildMcpServerAuthHeaders(server)),
  };
  if (server.transport === 'sse') {
    const response = await withTimeout(server.endpoint, { headers });
    return {
      status: response.ok ? 'passed' : 'failed',
      checks: [
        {
          name: 'sse-connect',
          status: response.ok ? 'passed' : 'failed',
          message: `HTTP ${response.status}`,
        },
      ],
      credentialStatus,
    };
  }
  const response = await withTimeout(server.endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'askone-validation',
      method: 'tools/list',
      params: {},
    }),
  });
  const text = await response.text();
  let body: any = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 500) };
  }
  const tools = body?.result?.tools || body?.tools || [];
  const ok = response.ok && Array.isArray(tools);
  return {
    status: ok ? 'passed' : 'failed',
    checks: [
      {
        name: 'tools/list',
        status: ok ? 'passed' : 'failed',
        message: ok ? `发现 ${tools.length} 个工具` : `HTTP ${response.status}`,
      },
    ],
    tools: Array.isArray(tools)
      ? tools
          .map((tool: any) => tool.name || tool)
          .filter(Boolean)
          .slice(0, 50)
      : [],
    credentialStatus,
  };
};

const validateServer = async ({
  projectId,
  server,
  user,
}: {
  projectId: number;
  server: ProjectMcpServer;
  user: ReturnType<typeof getSessionFromRequest>;
}) => {
  const startedAt = Date.now();
  try {
    const result =
      server.transport === 'internal' ||
      server.endpoint.startsWith('internal://')
        ? await validateInternalServer({ projectId, server, user })
        : await validateExternalServer(server);
    return {
      ...result,
      durationMs: Date.now() - startedAt,
      validatedAt: new Date().toISOString(),
    };
  } catch (error: any) {
    return {
      status: 'failed',
      durationMs: Date.now() - startedAt,
      validatedAt: new Date().toISOString(),
      checks: [
        {
          name: 'exception',
          status: 'failed',
          message: error.name === 'AbortError' ? '验收超时' : error.message,
        },
      ],
    };
  }
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const projectId = Number(req.body?.projectId);
  const serverKey = String(req.body?.serverKey || '');
  if (!Number.isFinite(projectId) || !serverKey) {
    res.status(400).json({ error: 'projectId and serverKey are required' });
    return;
  }
  if (
    !(await canManageProjectSettings({
      projectId,
      email: user.email,
      roles: user.roles || [],
    }))
  ) {
    res.status(403).json({ error: '无权验收该项目 MCP' });
    return;
  }

  try {
    const runtimeConfig = await readProjectMcpRuntimeConfig(projectId);
    const server = runtimeConfig.servers.find((item) => item.key === serverKey);
    if (!server) {
      res.status(404).json({ error: 'MCP server not found' });
      return;
    }

    const previousValue = await readPlatformConfigValue(
      PROJECT_MCP_NAMESPACE,
      String(projectId),
    );
    const validation = await validateServer({ projectId, server, user });
    const updatedServer = {
      ...server,
      credentialStatus: summarizeMcpServerCredential(server),
      validationStatus: validation.status,
      validationReport: validation,
      lastValidatedAt: validation.validatedAt,
      lastValidatedBy: user.email,
    };
    const nextValue = {
      projectId,
      servers: runtimeConfig.servers.map((item) =>
        item.key === serverKey ? updatedServer : item,
      ),
      updatedAt: new Date().toISOString(),
      updatedBy: user.email,
    };
    const response = await writePlatformConfigValue(
      PROJECT_MCP_NAMESPACE,
      String(projectId),
      nextValue,
    );
    await recordAuditEvent({
      eventType: 'platform_config',
      actorId: user.email,
      workspaceId: user.workspaceId,
      projectId,
      status: validation.status === 'failed' ? 'failed' : 'success',
      action: 'validate',
      resourceType: PROJECT_MCP_NAMESPACE,
      resourceId: serverKey,
      metadata: {
        validationStatus: validation.status,
        durationMs: validation.durationMs,
        roles: user.roles,
      },
    });
    await recordConfigHistory({
      namespace: PROJECT_MCP_NAMESPACE,
      key: String(projectId),
      action: 'validate',
      actorId: user.email,
      workspaceId: user.workspaceId,
      projectId,
      previousValue,
      nextValue,
      metadata: {
        serverKey,
        validationStatus: validation.status,
        roles: user.roles,
      },
    });
    res.status(200).json({
      server: updatedServer,
      validation,
      response,
    });
  } catch (error: any) {
    const status = error.message?.includes('Metadata service') ? 503 : 502;
    res.status(error.statusCode || error.response?.status || status).json({
      error: error.response?.data?.detail || error.message,
    });
  }
}
