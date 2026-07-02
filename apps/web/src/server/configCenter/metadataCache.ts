import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { createAsyncTtlCache } from '@/server/asyncCache';

const DEFAULT_CONFIG_CENTER_METADATA_CACHE_TTL_MS = Number(
  process.env.CONFIG_CENTER_METADATA_CACHE_TTL_MS || 5000,
);

const configValueCache = createAsyncTtlCache<Record<string, any>>({
  ttlMs: DEFAULT_CONFIG_CENTER_METADATA_CACHE_TTL_MS,
});
const datasourceCache = createAsyncTtlCache<any[]>({
  ttlMs: DEFAULT_CONFIG_CENTER_METADATA_CACHE_TTL_MS,
});
const llmListCache = createAsyncTtlCache<any[]>({
  ttlMs: DEFAULT_CONFIG_CENTER_METADATA_CACHE_TTL_MS,
});

const metadataHeaders = () => {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
};

const normalizeEndpoint = (endpoint?: string) =>
  String(endpoint || '').replace(/\/+$/, '');

const metadataEndpoint = () => {
  const endpoint = normalizeEndpoint(getConfig().wrenMetadataEndpoint);
  if (!endpoint) throw new Error('Metadata service is not configured');
  return endpoint;
};

export const readMetadataConfigValueCached = async (
  namespace: string,
  key: string,
) => {
  const endpoint = metadataEndpoint();
  const cacheKey = `${endpoint}:config:${namespace}:${key}`;
  return configValueCache.get(cacheKey, async () => {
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
  });
};

export const listDatasourceConfigsCached = async () => {
  const endpoint = metadataEndpoint();
  return datasourceCache.get(`${endpoint}:datasources`, async () => {
    try {
      const response = await axios.get(`${endpoint}/v1/datasources`, {
        headers: metadataHeaders(),
        timeout: 5000,
      });
      return response.data?.items || [];
    } catch {
      return [];
    }
  });
};

export const listLlmProfilesCached = async () => {
  const endpoint = metadataEndpoint();
  return llmListCache.get(`${endpoint}:llms`, async () => {
    const response = await axios.get(`${endpoint}/v1/llms`, {
      headers: metadataHeaders(),
      timeout: 5000,
    });
    return response.data?.items || [];
  });
};

export const clearConfigCenterMetadataCache = (
  options: {
    namespace?: string;
    key?: string;
    datasources?: boolean;
    llms?: boolean;
  } = {},
) => {
  const endpoint = normalizeEndpoint(getConfig().wrenMetadataEndpoint);
  if (options.namespace && options.key && endpoint) {
    configValueCache.clear(
      `${endpoint}:config:${options.namespace}:${options.key}`,
    );
  } else if (!options.namespace && !options.key) {
    configValueCache.clear();
  }

  if (options.datasources) datasourceCache.clear();
  if (options.llms) llmListCache.clear();
};
