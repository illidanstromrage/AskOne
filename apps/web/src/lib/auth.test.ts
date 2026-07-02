import {
  LEGACY_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  encodeSession,
  getSessionFromRequest,
  hashMemberPassword,
  setSessionCookie,
  verifyLogin,
  verifyMemberPassword,
} from './auth';

const createResponse = () => {
  const headers: Record<string, any> = {};
  return {
    headers,
    setHeader(name: string, value: any) {
      headers[name] = value;
    },
  } as any;
};

const sessionUser = {
  userId: 'local-admin',
  email: 'admin',
  username: 'admin',
  displayName: 'Local Admin',
  roles: ['admin'],
  workspaceId: 'default',
};

const setNodeEnv = (value: string | undefined) => {
  if (value === undefined) delete (process.env as any).NODE_ENV;
  else (process.env as any).NODE_ENV = value;
};

describe('auth session cookies', () => {
  const originalEmail = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const originalUsername = process.env.BOOTSTRAP_ADMIN_USERNAME;
  const originalPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const originalRequireStrongPassword =
    process.env.REQUIRE_STRONG_BOOTSTRAP_PASSWORD;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSessionSecret = process.env.AUTH_SESSION_SECRET;
  const originalRequireStrongSecret =
    process.env.REQUIRE_STRONG_AUTH_SESSION_SECRET;

  afterEach(() => {
    if (originalEmail === undefined) delete process.env.BOOTSTRAP_ADMIN_EMAIL;
    else process.env.BOOTSTRAP_ADMIN_EMAIL = originalEmail;
    if (originalUsername === undefined)
      delete process.env.BOOTSTRAP_ADMIN_USERNAME;
    else process.env.BOOTSTRAP_ADMIN_USERNAME = originalUsername;
    if (originalPassword === undefined)
      delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
    else process.env.BOOTSTRAP_ADMIN_PASSWORD = originalPassword;
    if (originalRequireStrongPassword === undefined) {
      delete process.env.REQUIRE_STRONG_BOOTSTRAP_PASSWORD;
    } else {
      process.env.REQUIRE_STRONG_BOOTSTRAP_PASSWORD =
        originalRequireStrongPassword;
    }
    if (originalSessionSecret === undefined)
      delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = originalSessionSecret;
    if (originalRequireStrongSecret === undefined) {
      delete process.env.REQUIRE_STRONG_AUTH_SESSION_SECRET;
    } else {
      process.env.REQUIRE_STRONG_AUTH_SESSION_SECRET =
        originalRequireStrongSecret;
    }
    setNodeEnv(originalNodeEnv);
  });

  test('uses AskOne cookie name and clears the legacy cookie by default', () => {
    const response = createResponse();
    setSessionCookie(response, sessionUser);

    const setCookie = response.headers['Set-Cookie'];
    expect(Array.isArray(setCookie)).toBe(true);
    expect(setCookie.join('\n')).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie.join('\n')).toContain(`${LEGACY_SESSION_COOKIE_NAME}=`);
    expect(setCookie.join('\n')).toContain('Max-Age=0');
  });

  test('reads the new signed cookie and falls back to a legacy unsigned cookie', () => {
    process.env.AUTH_SESSION_SECRET = 'test-session-secret';
    const response = createResponse();
    setSessionCookie(response, sessionUser);
    const encoded = String(response.headers['Set-Cookie'][0])
      .split(';')[0]
      .split('=')[1];
    const legacyUnsigned = Buffer.from(JSON.stringify(sessionUser)).toString(
      'base64url',
    );

    expect(
      getSessionFromRequest({
        cookies: { [SESSION_COOKIE_NAME]: encoded },
      } as any)?.email,
    ).toBe('admin');
    expect(
      getSessionFromRequest({
        cookies: { [LEGACY_SESSION_COOKIE_NAME]: legacyUnsigned },
      } as any)?.email,
    ).toBe('admin');
  });

  test('rejects forged unsigned values on the new cookie name', () => {
    const forged = Buffer.from(
      JSON.stringify({
        ...sessionUser,
        userId: 'attacker',
        email: 'attacker@example.com',
        roles: ['admin'],
      }),
    ).toString('base64url');

    expect(
      getSessionFromRequest({
        cookies: { [SESSION_COOKIE_NAME]: forged },
      } as any),
    ).toBeNull();
  });

  test('rejects tampered signed session cookie values', () => {
    process.env.AUTH_SESSION_SECRET = 'test-session-secret';
    const encoded = encodeSession(sessionUser);
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        ...sessionUser,
        userId: 'attacker',
        email: 'attacker@example.com',
      }),
    ).toString('base64url');

    expect(
      getSessionFromRequest({
        cookies: {
          [SESSION_COOKIE_NAME]: `${tamperedPayload}.${encoded.split('.')[1]}`,
        },
      } as any),
    ).toBeNull();
  });

  test('clears both current and legacy cookies on logout by default', () => {
    const response = createResponse();
    clearSessionCookie(response);

    const setCookie = response.headers['Set-Cookie'];
    expect(setCookie).toHaveLength(2);
    expect(setCookie.join('\n')).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie.join('\n')).toContain(`${LEGACY_SESSION_COOKIE_NAME}=`);
    expect(setCookie.join('\n')).toContain('Max-Age=0');
  });

  test('keeps the default bootstrap password compatible unless strict mode is enabled', () => {
    setNodeEnv('production');
    process.env.BOOTSTRAP_ADMIN_PASSWORD = 'admin123456';
    delete process.env.REQUIRE_STRONG_BOOTSTRAP_PASSWORD;

    expect(verifyLogin('admin', 'admin123456')?.email).toBe('admin');

    process.env.REQUIRE_STRONG_BOOTSTRAP_PASSWORD = 'true';
    expect(verifyLogin('admin', 'admin123456')).toBeNull();
  });

  test('uses admin as the default bootstrap username and supports overrides', () => {
    delete process.env.BOOTSTRAP_ADMIN_EMAIL;
    delete process.env.BOOTSTRAP_ADMIN_USERNAME;
    delete process.env.BOOTSTRAP_ADMIN_PASSWORD;

    expect(verifyLogin('admin', 'admin123456')?.username).toBe('admin');
    expect(verifyLogin('admin@local.askone', 'admin123456')).toBeNull();

    process.env.BOOTSTRAP_ADMIN_USERNAME = 'u0001';
    expect(verifyLogin('u0001', 'admin123456')?.username).toBe('u0001');
  });

  test('hashes and verifies member passwords without exposing the raw password', () => {
    const hash = hashMemberPassword('temporary-password');

    expect(hash).toMatch(/^pbkdf2_sha256\$/);
    expect(hash).not.toContain('temporary-password');
    expect(verifyMemberPassword('temporary-password', hash)).toBe(true);
    expect(verifyMemberPassword('wrong-password', hash)).toBe(false);
  });
});
