import crypto from 'crypto';
import type { NextApiRequest } from 'next';

const LOCAL_DEV_INTERNAL_TOKEN = 'local-dev-mcp-token';

export const getInternalBearerToken = () => {
  const configuredToken = process.env.INTERNAL_MCP_TOKEN;
  const token = configuredToken || LOCAL_DEV_INTERNAL_TOKEN;
  if (!token || isInsecurePlaceholder(token)) {
    throw new Error('INTERNAL_MCP_TOKEN must be configured');
  }
  if (
    process.env.REQUIRE_STRONG_INTERNAL_MCP_TOKEN === 'true' &&
    (!configuredToken ||
      (!isLocalEnvironment() && token === LOCAL_DEV_INTERNAL_TOKEN))
  ) {
    throw new Error('INTERNAL_MCP_TOKEN must not use the local default');
  }
  return token;
};

export const readBearerToken = (req: Pick<NextApiRequest, 'headers'>) => {
  const authorization = String(req.headers.authorization || '');
  return authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : '';
};

export const assertInternalBearerToken = (
  req: Pick<NextApiRequest, 'headers'>,
) => {
  const expected = getInternalBearerToken();
  const actual = readBearerToken(req);
  if (!constantTimeEquals(actual, expected)) {
    const error = new Error('Internal token invalid') as Error & {
      statusCode?: number;
    };
    error.statusCode = 401;
    throw error;
  }
};

const constantTimeEquals = (actual: string, expected: string) => {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  );
};

const isInsecurePlaceholder = (value: string) =>
  /^change[_-]?me/i.test(value.trim());

const isLocalEnvironment = () =>
  process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
