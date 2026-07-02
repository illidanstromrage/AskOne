import type { NextApiRequest } from 'next';

type AuthDiagnosticStatus = 'success' | 'failed' | 'blocked' | string;

type AuthDiagnosticInput = {
  action: string;
  status: AuthDiagnosticStatus;
  email?: string;
  userId?: string;
  roles?: string[];
  projectId?: number | string;
  reason?: string;
  req?: NextApiRequest;
  metadata?: Record<string, any>;
};

const sensitivePattern =
  /(password|secret|token|authorization|cookie|credential|privatekey|api[_-]?key)/i;

const headerValue = (req: NextApiRequest | undefined, key: string) => {
  const value = req?.headers?.[key];
  return Array.isArray(value) ? value.join(',') : value;
};

const redactMetadata = (metadata: Record<string, any> = {}) =>
  Object.entries(metadata).reduce(
    (record, [key, value]) => {
      record[key] = sensitivePattern.test(key) ? '[REDACTED]' : value;
      return record;
    },
    {} as Record<string, any>,
  );

const cookieNames = (req?: NextApiRequest) =>
  Object.keys(req?.cookies || {}).sort();

export const buildAuthDiagnosticEvent = (input: AuthDiagnosticInput) => {
  const now = new Date().toISOString();
  const requestId =
    headerValue(input.req, 'x-request-id') ||
    headerValue(input.req, 'x-correlation-id') ||
    `auth_${Date.now().toString(36)}`;

  return {
    type: 'auth.diagnostic',
    at: now,
    requestId,
    action: input.action,
    status: input.status,
    reason: input.reason,
    email: input.email?.trim(),
    userId: input.userId,
    roles: input.roles || [],
    projectId: input.projectId,
    request: {
      method: input.req?.method,
      url: input.req?.url,
      host: headerValue(input.req, 'host'),
      forwardedHost: headerValue(input.req, 'x-forwarded-host'),
      forwardedProto: headerValue(input.req, 'x-forwarded-proto'),
      origin: headerValue(input.req, 'origin'),
      userAgent: headerValue(input.req, 'user-agent'),
    },
    cookies: cookieNames(input.req),
    cookiePolicy: {
      secure: process.env.AUTH_COOKIE_SECURE === 'true',
      sameSite: 'lax',
      httpOnly: true,
    },
    metadata: redactMetadata(input.metadata),
  };
};

export const logAuthDiagnostic = (input: AuthDiagnosticInput) => {
  const event = buildAuthDiagnosticEvent(input);
  const line = JSON.stringify(event);
  if (String(input.status).toLowerCase() === 'success') {
    console.info(line);
  } else {
    console.warn(line);
  }
  return event;
};
