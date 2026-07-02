import type { NextApiRequest, NextApiResponse } from 'next';
import { callAskDataTool } from '@/pages/api/internal/mcp/tools/call';
import { recordAuditEvent } from '@/lib/audit';
import {
  assertProjectToolAllowed,
  evaluateProjectToolAccess,
} from '@/server/runtimeTools/projectToolAccess';
import { toPublicAskOneToolName } from '@/server/projectMcpRegistry';
import {
  assertMcpProjectModuleAccess,
  McpUserContext,
} from '@/server/mcpAuthorization';
import {
  assertAskOneToolInContext,
  authorizeAskOneMcpContextToken,
  intersectAllowedAskOneTools,
} from '@/server/mcpAskOneContext';
import { verifyMcpContextToken } from '@/server/mcpContextToken';
import { assertInternalBearerToken } from '@/lib/internalAuth';

const tools = [
  {
    name: 'metadata',
    description:
      'List and search verified AskOne data models, fields, business names, and table references for the current project. Always call this before writing SQL.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        compact: { type: 'boolean' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'query',
    description:
      'Execute a read-only SELECT/WITH SQL query against the current AskOne project datasource.',
    inputSchema: {
      type: 'object',
      properties: {
        sql: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['sql'],
    },
  },
  {
    name: 'business_terms',
    description: 'Read project business terms, metric definitions, and rules.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sql_examples',
    description:
      'Read approved natural-language-to-SQL examples for the project.',
    inputSchema: { type: 'object', properties: {} },
  },
];

type AskOneMcpAuthContext = {
  sessionId?: string;
  userContext?: McpUserContext;
  allowedToolNames?: string[];
};

const hasValidLegacyToken = (req: NextApiRequest) => {
  try {
    assertInternalBearerToken(req);
    return true;
  } catch {
    return false;
  }
};

const assertToken = (req: NextApiRequest) => {
  if (!hasValidLegacyToken(req)) {
    const error = new Error('MCP token 无效') as Error & {
      statusCode?: number;
    };
    error.statusCode = 401;
    throw error;
  }
};

const assertTransportToken = (req: NextApiRequest) => {
  if (hasValidLegacyToken(req)) return;
  const contextToken = readContextToken(req);
  if (contextToken) {
    verifyMcpContextToken(contextToken);
    return;
  }
  assertToken(req);
};

const jsonRpc = (id: any, result: any) => ({
  jsonrpc: '2.0',
  id,
  result,
});

const jsonRpcError = (id: any, code: number, message: string) => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
});

const toolNameToInternal = (name: string) => {
  if (name === 'metadata') return 'askdata.metadata';
  if (name === 'query') return 'askdata.query';
  if (name === 'business_terms') return 'askdata.business_terms';
  if (name === 'sql_examples') return 'askdata.sql_examples';
  return '';
};

const readProjectId = (req: NextApiRequest, message?: any) =>
  Number(req.query.projectId || message?.params?.projectId);

const readRequestedToolNames = (req: NextApiRequest, params: any = {}) =>
  String(
    req.query.tools ||
      params.tools ||
      readHeader(req, 'x-askdata-enabled-tools') ||
      '',
  )
    .split(',')
    .map((name) => toolNameToInternal(name.trim()) || name.trim())
    .filter(Boolean);

const readHeader = (req: NextApiRequest, name: string) => {
  const value = req.headers[name.toLowerCase()];
  if (Array.isArray(value)) return String(value[0] || '');
  return String(value || '');
};

const readContextToken = (req: NextApiRequest) =>
  readHeader(req, 'x-askdata-context-token');

const readQuery = (req: NextApiRequest, name: string) => {
  const value = req.query[name];
  if (Array.isArray(value)) return String(value[0] || '');
  return String(value || '');
};

const parseJsonHeader = (value: string) => {
  if (!value) return {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const readRequestUserContext = (req: NextApiRequest) => ({
  userId: readHeader(req, 'x-askdata-user-id') || readQuery(req, 'userId'),
  email: readHeader(req, 'x-askdata-user-email') || readQuery(req, 'userEmail'),
  roles: (readHeader(req, 'x-askdata-user-roles') || readQuery(req, 'roles'))
    .split(',')
    .map((role) => role.trim())
    .filter(Boolean),
  attributes: parseJsonHeader(readHeader(req, 'x-askdata-user-attributes')),
});

const readAskOneAuthContext = (
  req: NextApiRequest,
  projectId: number,
): AskOneMcpAuthContext => {
  const contextToken = readContextToken(req);
  if (contextToken) {
    return authorizeAskOneMcpContextToken({
      token: contextToken,
      projectId,
    });
  }
  assertToken(req);
  return {
    userContext: readRequestUserContext(req),
  };
};

const listProjectTools = async (
  req: NextApiRequest,
  projectId: number,
  params: any = {},
  authContext?: AskOneMcpAuthContext,
) => {
  const userContext = authContext?.userContext || readRequestUserContext(req);
  await assertMcpProjectModuleAccess({
    projectId,
    userContext,
    module: 'ask',
  });
  const requestedToolNames = intersectAllowedAskOneTools({
    requestedToolNames: readRequestedToolNames(req, params),
    contextAllowedToolNames: authContext?.allowedToolNames,
  });
  const requestedSet = requestedToolNames.length
    ? new Set(requestedToolNames)
    : null;
  const checkedTools = await Promise.all(
    tools.map(async (tool) => {
      const internalTool = toolNameToInternal(tool.name);
      if (!internalTool) return null;
      if (requestedSet && !requestedSet.has(internalTool)) return null;
      const access = await evaluateProjectToolAccess({
        projectId,
        tool: internalTool,
      });
      return access.allowed ? tool : null;
    }),
  );
  return checkedTools.filter(Boolean);
};

const handleRpc = async (req: NextApiRequest, message: any) => {
  const method = String(message?.method || '');
  const id = message?.id;
  if (method === 'initialize') {
    return jsonRpc(id, {
      protocolVersion: '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'askone', version: '0.1.0' },
      instructions:
        'AskOne project-scoped data tools. Do not invent schemas. Use metadata before query.',
    });
  }
  if (method === 'tools/list') {
    const projectId = readProjectId(req, message);
    if (!Number.isFinite(projectId)) return jsonRpc(id, { tools: [] });
    try {
      const authContext = readAskOneAuthContext(req, projectId);
      const projectTools = await listProjectTools(
        req,
        projectId,
        message.params || {},
        authContext,
      );
      return jsonRpc(id, { tools: projectTools });
    } catch (error: any) {
      return jsonRpcError(id, -32001, error.message || 'tools/list blocked');
    }
  }
  if (method === 'tools/call') {
    const projectId = readProjectId(req, message);
    if (!Number.isFinite(projectId)) {
      return jsonRpcError(id, -32602, 'projectId is required');
    }
    const internalTool = toolNameToInternal(String(message.params?.name || ''));
    if (!internalTool) {
      return jsonRpcError(id, -32602, `Unknown tool: ${message.params?.name}`);
    }
    const authContext = readAskOneAuthContext(req, projectId);
    const userContext = authContext.userContext || readRequestUserContext(req);
    const startedAt = Date.now();
    try {
      assertAskOneToolInContext({
        tool: internalTool,
        contextAllowedToolNames: authContext.allowedToolNames,
      });
      const access = await assertProjectToolAllowed({
        projectId,
        tool: internalTool,
        userContext,
      });
      const args = message.params?.arguments || {};
      const data = await callAskDataTool({
        tool: internalTool,
        args,
        projectId,
        userContext,
      });
      await recordAuditEvent({
        eventType: 'mcp_tool',
        actorId: userContext.email,
        projectId,
        status: 'success',
        action: 'call',
        resourceType: 'tool',
        resourceId: internalTool,
        metadata: {
          transport: 'json_rpc',
          tool: internalTool,
          publicTool: toPublicAskOneToolName(internalTool),
          durationMs: Date.now() - startedAt,
          governance: access.governance,
          roles: userContext.roles,
          argsKeys: Object.keys(args || {}),
        },
      });
      const structuredContent = {
        ok: true,
        data,
        governance: access.governance,
      };
      return jsonRpc(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify(structuredContent, null, 2),
          },
        ],
        structuredContent,
      });
    } catch (error: any) {
      await recordAuditEvent({
        eventType: 'mcp_tool',
        actorId: userContext.email,
        projectId,
        status:
          error.statusCode === 403 || error.statusCode === 428
            ? 'blocked'
            : 'failed',
        action: 'call',
        resourceType: 'tool',
        resourceId: internalTool,
        metadata: {
          transport: 'json_rpc',
          tool: internalTool,
          publicTool: toPublicAskOneToolName(internalTool),
          statusCode: error.statusCode || 500,
          error: error.message,
          governance: error.governance,
          roles: userContext.roles,
        },
      });
      const structuredContent = {
        ok: false,
        error: error.message || String(error),
        governance: error.governance,
      };
      return jsonRpc(id, {
        isError: true,
        content: [
          {
            type: 'text',
            text: JSON.stringify(structuredContent),
          },
        ],
        structuredContent,
      });
    }
  }
  if (method === 'notifications/initialized') return null;
  return jsonRpcError(id, -32601, `Method not found: ${method}`);
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  try {
    if (req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(': askone mcp ready\n\n');
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    assertTransportToken(req);
    const body = req.body;
    const result = Array.isArray(body)
      ? (await Promise.all(body.map((item) => handleRpc(req, item)))).filter(
          Boolean,
        )
      : await handleRpc(req, body);
    if (!result) {
      res.status(202).end();
      return;
    }
    res.status(200).json(result);
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
}
