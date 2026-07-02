import type { NextApiRequest, NextApiResponse } from 'next';
import crypto from 'crypto';

export const SESSION_COOKIE_NAME = 'askone_session';
export const LEGACY_SESSION_COOKIE_NAME = 'wren_session';

const DEFAULT_BOOTSTRAP_PASSWORD = 'admin123456';
const DEFAULT_DEV_SESSION_SECRET = 'local-dev-session-secret';
const SIGNATURE_ALGORITHM = 'sha256';
const MEMBER_PASSWORD_HASH_SCHEME = 'pbkdf2_sha256';
const MEMBER_PASSWORD_HASH_ITERATIONS = 100000;
const MEMBER_PASSWORD_HASH_KEY_LENGTH = 32;
const MEMBER_PASSWORD_HASH_DIGEST = 'sha256';

export type SessionUser = {
  userId: string;
  username?: string;
  email: string;
  displayName: string;
  roles: string[];
  workspaceId: string;
  currentProjectId?: number;
};

const DEFAULT_SESSION: SessionUser = {
  userId: 'local-admin',
  username: 'admin',
  email: 'admin',
  displayName: 'Local Admin',
  roles: ['admin'],
  workspaceId: 'default',
};

export function getBootstrapAdmin() {
  const username = getBootstrapAdminUsername();
  return {
    ...DEFAULT_SESSION,
    username,
    email: username,
    displayName:
      process.env.BOOTSTRAP_ADMIN_NAME || DEFAULT_SESSION.displayName,
  };
}

export function verifyLogin(username: string, password: string) {
  const expectedUsername = getBootstrapAdminUsername();
  const expectedPassword = readBootstrapPassword();
  if (!expectedPassword) {
    return null;
  }
  if (username !== expectedUsername || password !== expectedPassword) {
    return null;
  }
  return getBootstrapAdmin();
}

export function hashMemberPassword(password: string) {
  const value = typeof password === 'string' ? password : '';
  if (!value) return '';
  const salt = crypto.randomBytes(16).toString('base64url');
  const hash = deriveMemberPasswordHash(
    value,
    salt,
    MEMBER_PASSWORD_HASH_ITERATIONS,
  );
  return [
    MEMBER_PASSWORD_HASH_SCHEME,
    MEMBER_PASSWORD_HASH_ITERATIONS,
    salt,
    hash,
  ].join('$');
}

export function verifyMemberPassword(password: string, encodedHash?: string) {
  const value = typeof password === 'string' ? password : '';
  const hash = String(encodedHash || '').trim();
  if (!value || !hash) return false;

  try {
    const [scheme, iterationsValue, salt, expectedDigest, ...extra] =
      hash.split('$');
    const iterations = Number(iterationsValue);
    if (
      extra.length ||
      scheme !== MEMBER_PASSWORD_HASH_SCHEME ||
      !Number.isFinite(iterations) ||
      iterations < 10000 ||
      !salt ||
      !expectedDigest
    ) {
      return false;
    }

    const actual = Buffer.from(
      deriveMemberPasswordHash(value, salt, iterations),
      'base64url',
    );
    const expected = Buffer.from(expectedDigest, 'base64url');
    return (
      actual.length === expected.length &&
      crypto.timingSafeEqual(actual, expected)
    );
  } catch {
    return false;
  }
}

export function encodeSession(user: SessionUser) {
  const payload = Buffer.from(JSON.stringify(user)).toString('base64url');
  return `${payload}.${signSessionPayload(payload)}`;
}

export function decodeSession(value?: string): SessionUser | null {
  return decodeSignedSession(value);
}

function decodeSignedSession(value?: string): SessionUser | null {
  if (!value) {
    return null;
  }
  try {
    const [payload, signature, ...extra] = value.split('.');
    if (!payload || !signature || extra.length > 0) {
      return null;
    }
    if (!isValidSessionSignature(payload, signature)) {
      return null;
    }
    return normalizeSessionUser(
      JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    );
  } catch {
    return null;
  }
}

function decodeUnsignedLegacySession(value?: string): SessionUser | null {
  if (!value || process.env.ALLOW_UNSIGNED_LEGACY_SESSION === 'false') {
    return null;
  }
  try {
    return normalizeSessionUser(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    );
  } catch {
    return null;
  }
}

export function getSessionFromRequest(req: NextApiRequest) {
  return (
    decodeSignedSession(req.cookies[SESSION_COOKIE_NAME]) ||
    decodeSignedSession(req.cookies[LEGACY_SESSION_COOKIE_NAME]) ||
    decodeUnsignedLegacySession(req.cookies[LEGACY_SESSION_COOKIE_NAME])
  );
}

export function getCurrentProjectIdFromRequest(req: NextApiRequest) {
  const headerProjectId = Number(req.headers['x-project-id']);
  const sessionProjectId = getSessionFromRequest(req)?.currentProjectId;
  const projectId = Number.isFinite(headerProjectId)
    ? headerProjectId
    : sessionProjectId;
  return Number.isFinite(projectId) ? Number(projectId) : undefined;
}

export function setSessionCookie(res: NextApiResponse, user: SessionUser) {
  const cookies = [
    serializeCookie(SESSION_COOKIE_NAME, encodeSession(user), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.AUTH_COOKIE_SECURE === 'true',
      path: '/',
      maxAge: 60 * 60 * 12,
    }),
    expireCookie(LEGACY_SESSION_COOKIE_NAME),
  ];
  res.setHeader('Set-Cookie', cookies);
}

export function clearSessionCookie(res: NextApiResponse) {
  res.setHeader('Set-Cookie', [
    expireCookie(SESSION_COOKIE_NAME),
    expireCookie(LEGACY_SESSION_COOKIE_NAME),
  ]);
}

function expireCookie(name: string) {
  return serializeCookie(name, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.AUTH_COOKIE_SECURE === 'true',
    path: '/',
    maxAge: 0,
  });
}

function readBootstrapPassword() {
  const configuredPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const expectedPassword = configuredPassword || DEFAULT_BOOTSTRAP_PASSWORD;
  if (
    process.env.REQUIRE_STRONG_BOOTSTRAP_PASSWORD === 'true' &&
    isProduction() &&
    (expectedPassword === DEFAULT_BOOTSTRAP_PASSWORD ||
      isInsecurePlaceholder(expectedPassword))
  ) {
    return '';
  }
  return expectedPassword;
}

function getBootstrapAdminUsername() {
  return (
    process.env.BOOTSTRAP_ADMIN_USERNAME ||
    process.env.BOOTSTRAP_ADMIN_EMAIL ||
    DEFAULT_SESSION.username ||
    DEFAULT_SESSION.email
  );
}

function getSessionSecret() {
  const configuredSecret = process.env.AUTH_SESSION_SECRET;
  const secret = configuredSecret || DEFAULT_DEV_SESSION_SECRET;
  if (
    process.env.REQUIRE_STRONG_AUTH_SESSION_SECRET === 'true' &&
    isProduction() &&
    (!configuredSecret ||
      secret === DEFAULT_DEV_SESSION_SECRET ||
      isInsecurePlaceholder(secret))
  ) {
    throw new Error('AUTH_SESSION_SECRET must be configured');
  }
  return isInsecurePlaceholder(secret) ? DEFAULT_DEV_SESSION_SECRET : secret;
}

function signSessionPayload(payload: string) {
  return crypto
    .createHmac(SIGNATURE_ALGORITHM, getSessionSecret())
    .update(payload)
    .digest('base64url');
}

function deriveMemberPasswordHash(
  password: string,
  salt: string,
  iterations: number,
) {
  return crypto
    .pbkdf2Sync(
      password,
      salt,
      iterations,
      MEMBER_PASSWORD_HASH_KEY_LENGTH,
      MEMBER_PASSWORD_HASH_DIGEST,
    )
    .toString('base64url');
}

function isValidSessionSignature(payload: string, signature: string) {
  const expected = signSessionPayload(payload);
  const actualBuffer = Buffer.from(signature, 'base64url');
  const expectedBuffer = Buffer.from(expected, 'base64url');
  return (
    actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

function normalizeSessionUser(value: any): SessionUser | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const roles = Array.isArray(value.roles)
    ? value.roles.map((role) => String(role)).filter(Boolean)
    : [];
  if (
    !value.userId ||
    !(value.username || value.email) ||
    !value.displayName ||
    !value.workspaceId
  ) {
    return null;
  }
  const username = String(value.username || value.email);
  const currentProjectId = Number(value.currentProjectId);
  return {
    userId: String(value.userId),
    username,
    email: String(value.email || username),
    displayName: String(value.displayName),
    roles,
    workspaceId: String(value.workspaceId),
    currentProjectId: Number.isFinite(currentProjectId)
      ? currentProjectId
      : undefined,
  };
}

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function isInsecurePlaceholder(value: string) {
  return /^change[_-]?me/i.test(value.trim());
}

function serializeCookie(
  name: string,
  value: string,
  options: {
    httpOnly?: boolean;
    sameSite?: 'lax' | 'strict' | 'none';
    secure?: boolean;
    path?: string;
    maxAge?: number;
  },
) {
  const parts = [`${name}=${value}`];
  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${options.maxAge}`);
  }
  if (options.path) {
    parts.push(`Path=${options.path}`);
  }
  if (options.httpOnly) {
    parts.push('HttpOnly');
  }
  if (options.secure) {
    parts.push('Secure');
  }
  if (options.sameSite) {
    parts.push(`SameSite=${options.sameSite}`);
  }
  return parts.join('; ');
}
