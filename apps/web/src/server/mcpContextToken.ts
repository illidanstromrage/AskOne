import crypto from 'node:crypto';
import { getInternalBearerToken } from '@/lib/internalAuth';

export type McpContextTokenPayload = {
  version: 1;
  projectId: number;
  sessionId?: string;
  userId?: string;
  userEmail?: string;
  userRoles: string[];
  allowedServerKeys: string[];
  allowedTools: string[];
  exp: number;
};

type SignInput = {
  projectId: number;
  sessionId?: string;
  userId?: string;
  userEmail?: string;
  userRoles?: string[];
  allowedServerKeys?: string[];
  allowedTools?: string[];
  ttlMs?: number;
};

const base64UrlEncode = (value: string | Buffer) =>
  Buffer.from(value).toString('base64url');

const base64UrlDecode = (value: string) =>
  Buffer.from(value, 'base64url').toString('utf8');

const compactList = (value: any, maxItems = 100) =>
  Array.from(
    new Set(
      (Array.isArray(value) ? value : [])
        .map((item) => String(item || '').trim())
        .filter(Boolean)
        .slice(0, maxItems),
    ),
  );

const resolveSecret = (override?: string) =>
  override || process.env.MCP_CONTEXT_TOKEN_SECRET || getInternalBearerToken();

const sign = (data: string, secret: string) =>
  crypto.createHmac('sha256', secret).update(data).digest('base64url');

const statusError = (message: string, statusCode: number) => {
  const error = new Error(message) as Error & { statusCode?: number };
  error.statusCode = statusCode;
  return error;
};

export const signMcpContextToken = (
  input: SignInput,
  secretOverride?: string,
) => {
  const payload: McpContextTokenPayload = {
    version: 1,
    projectId: Number(input.projectId),
    ...(input.sessionId ? { sessionId: String(input.sessionId) } : {}),
    ...(input.userId ? { userId: String(input.userId) } : {}),
    ...(input.userEmail ? { userEmail: String(input.userEmail) } : {}),
    userRoles: compactList(input.userRoles, 30),
    allowedServerKeys: compactList(input.allowedServerKeys, 30),
    allowedTools: compactList(input.allowedTools, 100),
    exp: Date.now() + Number(input.ttlMs ?? 10 * 60 * 1000),
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  return `${body}.${sign(body, resolveSecret(secretOverride))}`;
};

export const verifyMcpContextToken = (
  token: string,
  secretOverride?: string,
): McpContextTokenPayload => {
  const [body, signature] = String(token || '').split('.');
  if (!body || !signature) {
    throw statusError('MCP context token malformed', 401);
  }
  const expected = sign(body, resolveSecret(secretOverride));
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    throw statusError('MCP context token signature invalid', 401);
  }

  let payload: McpContextTokenPayload;
  try {
    payload = JSON.parse(base64UrlDecode(body));
  } catch {
    throw statusError('MCP context token payload invalid', 401);
  }
  if (payload.version !== 1 || !Number.isFinite(Number(payload.projectId))) {
    throw statusError('MCP context token payload invalid', 401);
  }
  if (Number(payload.exp || 0) < Date.now()) {
    throw statusError('MCP context token expired', 401);
  }
  return {
    version: 1,
    projectId: Number(payload.projectId),
    ...(payload.sessionId ? { sessionId: String(payload.sessionId) } : {}),
    ...(payload.userId ? { userId: String(payload.userId) } : {}),
    ...(payload.userEmail ? { userEmail: String(payload.userEmail) } : {}),
    userRoles: compactList(payload.userRoles, 30),
    allowedServerKeys: compactList(payload.allowedServerKeys, 30),
    allowedTools: compactList(payload.allowedTools, 100),
    exp: Number(payload.exp),
  };
};
