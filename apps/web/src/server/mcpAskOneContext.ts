import { verifyMcpContextToken } from './mcpContextToken';

const statusError = (message: string, statusCode: number) => {
  const error = new Error(message) as Error & { statusCode?: number };
  error.statusCode = statusCode;
  return error;
};

const compactList = (value: any) =>
  Array.from(
    new Set(
      (Array.isArray(value) ? value : [])
        .map((item) => String(item || '').trim())
        .filter(Boolean),
    ),
  );

const isAskOneServerKey = (serverKey: string, projectId: number) =>
  serverKey === 'askone' ||
  serverKey.startsWith(`askdata-project-${Number(projectId)}-`);

export const authorizeAskOneMcpContextToken = ({
  token,
  projectId,
  secret,
}: {
  token: string;
  projectId: number;
  secret?: string;
}) => {
  const payload = verifyMcpContextToken(token, secret);
  if (Number(payload.projectId) !== Number(projectId)) {
    throw statusError('MCP context token project mismatch', 403);
  }
  const allowedServerKeys = compactList(payload.allowedServerKeys);
  if (
    !allowedServerKeys.length ||
    !allowedServerKeys.some((serverKey) =>
      isAskOneServerKey(serverKey, projectId),
    )
  ) {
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

export const intersectAllowedAskOneTools = ({
  requestedToolNames,
  contextAllowedToolNames,
}: {
  requestedToolNames?: string[];
  contextAllowedToolNames?: string[];
}) => {
  const requested = compactList(requestedToolNames);
  const contextAllowed = compactList(contextAllowedToolNames);
  if (!contextAllowed.length) return requested;
  if (!requested.length) return contextAllowed;
  const allowedSet = new Set(contextAllowed);
  return requested.filter((toolName) => allowedSet.has(toolName));
};

export const assertAskOneToolInContext = ({
  tool,
  contextAllowedToolNames,
}: {
  tool: string;
  contextAllowedToolNames?: string[];
}) => {
  const contextAllowed = compactList(contextAllowedToolNames);
  if (contextAllowed.length && !contextAllowed.includes(tool)) {
    throw statusError(`MCP context token does not allow tool ${tool}`, 403);
  }
};
