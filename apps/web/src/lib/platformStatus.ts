import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { createAsyncTtlCache } from '@/server/asyncCache';

export const DEFAULT_PLATFORM_STATUS_TIMEOUT_MS = Number(
  process.env.PLATFORM_STATUS_HEALTH_TIMEOUT_MS || 1200,
);
export const DEFAULT_PLATFORM_STATUS_CACHE_TTL_MS = Number(
  process.env.PLATFORM_STATUS_CACHE_TTL_MS || 10_000,
);

type PlatformStatusLoaderOptions = {
  httpGet?: (
    url: string,
    config?: { timeout?: number },
  ) => Promise<{ status: number }>;
  getConfig?: () => {
    wrenMetadataEndpoint?: string;
  };
  getEnv?: () => {
    ASK_NATIVE_GOOSE_API_ENDPOINT?: string;
    ASK_SERVICE_ENDPOINT?: string;
    GOOSE_API_ENDPOINT?: string;
    GOOSE_MANAGER_ENDPOINT?: string;
  };
  now?: () => number;
  timeoutMs?: number;
  cacheTtlMs?: number;
};

async function checkHttp(
  url: string,
  httpGet: NonNullable<PlatformStatusLoaderOptions['httpGet']>,
  timeout = DEFAULT_PLATFORM_STATUS_TIMEOUT_MS,
) {
  try {
    const response = await httpGet(url, { timeout });
    return { ok: response.status >= 200 && response.status < 300 };
  } catch (error: any) {
    return { ok: false, error: error.message };
  }
}

export const createPlatformStatusLoader = (
  options: PlatformStatusLoaderOptions = {},
) => {
  const httpGet = options.httpGet || axios.get;
  const readConfig = options.getConfig || getConfig;
  const readEnv = options.getEnv || (() => process.env);
  const timeoutMs = options.timeoutMs || DEFAULT_PLATFORM_STATUS_TIMEOUT_MS;
  const cache = createAsyncTtlCache<Record<string, any>>({
    ttlMs: options.cacheTtlMs || DEFAULT_PLATFORM_STATUS_CACHE_TTL_MS,
    now: options.now,
  });

  const loadStatus = async () => {
    const config = readConfig();
    const env = readEnv();
    const askEndpoint =
      env.ASK_NATIVE_GOOSE_API_ENDPOINT ||
      env.ASK_SERVICE_ENDPOINT ||
      'http://ask:3100';
    const gooseEndpoint = env.GOOSE_API_ENDPOINT || 'http://goose:3100';
    const gooseManagerEndpoint = env.GOOSE_MANAGER_ENDPOINT;
    const [metadata, ask, goose, gooseManager] = await Promise.all([
      config.wrenMetadataEndpoint
        ? checkHttp(
            `${config.wrenMetadataEndpoint.replace(/\/$/, '')}/health`,
            httpGet,
            timeoutMs,
          )
        : Promise.resolve({ ok: false, error: 'Metadata service 未配置' }),
      checkHttp(`${askEndpoint.replace(/\/$/, '')}/health`, httpGet, timeoutMs),
      checkHttp(
        `${gooseEndpoint.replace(/\/$/, '')}/health`,
        httpGet,
        timeoutMs,
      ),
      gooseManagerEndpoint
        ? checkHttp(
            `${gooseManagerEndpoint.replace(/\/$/, '')}/health`,
            httpGet,
            timeoutMs,
          )
        : Promise.resolve({ ok: false, error: 'Goose Manager 未配置' }),
    ]);

    return {
      metadataService: metadata,
      askService: ask,
      gooseRuntime: goose,
      gooseManager,
    };
  };

  return {
    getPlatformStatus: () => cache.get('platform-status', loadStatus),
    clear: () => cache.clear(),
  };
};

const platformStatusLoader = createPlatformStatusLoader();

export async function getPlatformStatus() {
  return platformStatusLoader.getPlatformStatus();
}
