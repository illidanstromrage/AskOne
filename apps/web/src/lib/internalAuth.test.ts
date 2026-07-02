import {
  assertInternalBearerToken,
  getInternalBearerToken,
} from './internalAuth';

const setNodeEnv = (value: string | undefined) => {
  if (value === undefined) delete (process.env as any).NODE_ENV;
  else (process.env as any).NODE_ENV = value;
};

describe('internal bearer token auth', () => {
  const originalToken = process.env.INTERNAL_MCP_TOKEN;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalRequireStrong = process.env.REQUIRE_STRONG_INTERNAL_MCP_TOKEN;

  afterEach(() => {
    if (originalToken === undefined) delete process.env.INTERNAL_MCP_TOKEN;
    else process.env.INTERNAL_MCP_TOKEN = originalToken;
    if (originalRequireStrong === undefined)
      delete process.env.REQUIRE_STRONG_INTERNAL_MCP_TOKEN;
    else process.env.REQUIRE_STRONG_INTERNAL_MCP_TOKEN = originalRequireStrong;
    setNodeEnv(originalNodeEnv);
  });

  test('accepts a configured bearer token', () => {
    setNodeEnv('production');
    process.env.INTERNAL_MCP_TOKEN = 'configured-internal-token';

    expect(() =>
      assertInternalBearerToken({
        headers: { authorization: 'Bearer configured-internal-token' },
      } as any),
    ).not.toThrow();
  });

  test('rejects missing or wrong bearer tokens', () => {
    process.env.INTERNAL_MCP_TOKEN = 'configured-internal-token';

    expect(() => assertInternalBearerToken({ headers: {} } as any)).toThrow(
      /token/,
    );
    expect(() =>
      assertInternalBearerToken({
        headers: { authorization: 'Bearer wrong-token' },
      } as any),
    ).toThrow(/token/);
  });

  test('keeps the local default compatible unless strong token mode is required', () => {
    setNodeEnv('production');
    delete process.env.INTERNAL_MCP_TOKEN;

    expect(getInternalBearerToken()).toBe('local-dev-mcp-token');
    expect(() =>
      assertInternalBearerToken({
        headers: { authorization: 'Bearer local-dev-mcp-token' },
      } as any),
    ).not.toThrow();
  });

  test('does not allow the local development token when strong token mode is required', () => {
    setNodeEnv('production');
    delete process.env.INTERNAL_MCP_TOKEN;
    process.env.REQUIRE_STRONG_INTERNAL_MCP_TOKEN = 'true';

    expect(() => getInternalBearerToken()).toThrow(/INTERNAL_MCP_TOKEN/);
    expect(() =>
      assertInternalBearerToken({
        headers: { authorization: 'Bearer local-dev-mcp-token' },
      } as any),
    ).toThrow(/INTERNAL_MCP_TOKEN/);
  });
});
