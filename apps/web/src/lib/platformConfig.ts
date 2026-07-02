import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { createAsyncTtlCache } from '@/server/asyncCache';

const DEFAULT_PLATFORM_CONFIG_CACHE_TTL_MS = Number(
  process.env.PLATFORM_CONFIG_CACHE_TTL_MS || 5000,
);

const platformConfigCache = createAsyncTtlCache<Record<string, any>>({
  ttlMs: DEFAULT_PLATFORM_CONFIG_CACHE_TTL_MS,
});

type PlatformConfigReadOptions = {
  cache?: boolean;
};

function metadataHeaders() {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
}

export async function getPlatformConfigValue(
  namespace: string,
  key: string,
  options: PlatformConfigReadOptions = {},
): Promise<Record<string, any>> {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) return {};
  const endpoint = config.wrenMetadataEndpoint.replace(/\/+$/, '');
  const cacheKey = `${endpoint}:config:${namespace}:${key}`;
  const load = () => loadPlatformConfigValue(endpoint, namespace, key);
  if (options.cache === false) return load();
  return platformConfigCache.get(cacheKey, load);
}

async function loadPlatformConfigValue(
  endpoint: string,
  namespace: string,
  key: string,
) {
  try {
    const response = await axios.get(
      `${endpoint}/v1/config/${namespace}/${encodeURIComponent(key)}`,
      { headers: metadataHeaders(), timeout: 5000 },
    );
    return response.data?.value || {};
  } catch (error: any) {
    if (error.response?.status === 404) return {};
    throw error;
  }
}

export function clearPlatformConfigValueCache(
  namespace?: string,
  key?: string,
) {
  const config = getConfig();
  const endpoint = config.wrenMetadataEndpoint?.replace(/\/+$/, '');
  if (endpoint && namespace && key) {
    platformConfigCache.clear(`${endpoint}:config:${namespace}:${key}`);
    return;
  }
  platformConfigCache.clear();
}

export function sanitizeConnectionInfo(value: Record<string, any> = {}) {
  const sensitiveKeys = new Set([
    'password',
    'credentials',
    'privateKey',
    'accessToken',
    'clientSecret',
    'awsSecretKey',
    'webIdentityToken',
  ]);
  return Object.entries(value).reduce(
    (acc, [key, item]) => {
      acc[key] = sensitiveKeys.has(key) ? '[REDACTED]' : item;
      return acc;
    },
    {} as Record<string, any>,
  );
}
