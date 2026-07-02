import {
  DEFAULT_PLATFORM_STATUS_CACHE_TTL_MS,
  DEFAULT_PLATFORM_STATUS_TIMEOUT_MS,
  createPlatformStatusLoader,
} from './platformStatus';

describe('platform status loader', () => {
  test('uses a short timeout for health probes', async () => {
    const httpGet = jest.fn(() => Promise.resolve({ status: 200 }));
    const loader = createPlatformStatusLoader({
      httpGet,
      getConfig: () => ({
        wrenMetadataEndpoint: 'http://metadata',
      }),
      getEnv: () => ({
        ASK_NATIVE_GOOSE_API_ENDPOINT: 'http://ask',
        GOOSE_API_ENDPOINT: 'http://goose',
        GOOSE_MANAGER_ENDPOINT: 'http://manager',
      }),
      now: () => 1_000,
    });

    await loader.getPlatformStatus();

    expect(httpGet).toHaveBeenCalledWith('http://metadata/health', {
      timeout: DEFAULT_PLATFORM_STATUS_TIMEOUT_MS,
    });
    expect(httpGet).toHaveBeenCalledWith('http://ask/health', {
      timeout: DEFAULT_PLATFORM_STATUS_TIMEOUT_MS,
    });
  });

  test('caches platform status within the ttl window', async () => {
    let now = 1_000;
    const httpGet = jest.fn(() => Promise.resolve({ status: 200 }));
    const loader = createPlatformStatusLoader({
      httpGet,
      getConfig: () => ({
        wrenMetadataEndpoint: 'http://metadata',
      }),
      getEnv: () => ({
        ASK_NATIVE_GOOSE_API_ENDPOINT: 'http://ask',
        GOOSE_API_ENDPOINT: 'http://goose',
        GOOSE_MANAGER_ENDPOINT: 'http://manager',
      }),
      now: () => now,
    });

    await loader.getPlatformStatus();
    now += DEFAULT_PLATFORM_STATUS_CACHE_TTL_MS - 1;
    await loader.getPlatformStatus();

    expect(httpGet).toHaveBeenCalledTimes(4);
  });

  test('deduplicates concurrent platform status probes', async () => {
    const httpGet = jest.fn(() => Promise.resolve({ status: 200 }));
    const loader = createPlatformStatusLoader({
      httpGet,
      getConfig: () => ({
        wrenMetadataEndpoint: 'http://metadata',
      }),
      getEnv: () => ({
        ASK_NATIVE_GOOSE_API_ENDPOINT: 'http://ask',
        GOOSE_API_ENDPOINT: 'http://goose',
        GOOSE_MANAGER_ENDPOINT: 'http://manager',
      }),
      now: () => 1_000,
    });

    const first = loader.getPlatformStatus();
    const second = loader.getPlatformStatus();

    expect(first).toBe(second);
    await first;
    expect(httpGet).toHaveBeenCalledTimes(4);
  });
});
