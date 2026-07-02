import {
  DEFAULT_RUNTIME_MANAGER_SNAPSHOT_CACHE_TTL_MS,
  DEFAULT_RUNTIME_MANAGER_SNAPSHOT_TIMEOUT_MS,
  createRuntimeManagerSnapshotLoader,
} from './runtimeManagerSnapshot';

describe('runtime manager snapshot loader', () => {
  test('loads all containers and health with a short timeout', async () => {
    const httpGet = jest
      .fn()
      .mockResolvedValueOnce({ data: { items: [{ runtimeKey: 'rk1' }] } })
      .mockResolvedValueOnce({ data: { status: 'ok' } });
    const loader = createRuntimeManagerSnapshotLoader({
      httpGet,
      now: () => 1_000,
      cacheTtlMs: DEFAULT_RUNTIME_MANAGER_SNAPSHOT_CACHE_TTL_MS,
    });

    await expect(loader.load('http://manager')).resolves.toEqual({
      containers: { items: [{ runtimeKey: 'rk1' }] },
      health: { status: 'ok' },
    });
    expect(httpGet).toHaveBeenCalledWith('http://manager/containers', {
      timeout: DEFAULT_RUNTIME_MANAGER_SNAPSHOT_TIMEOUT_MS,
    });
    expect(httpGet).toHaveBeenCalledWith('http://manager/health', {
      timeout: DEFAULT_RUNTIME_MANAGER_SNAPSHOT_TIMEOUT_MS,
    });
  });

  test('caches runtime manager snapshots within ttl', async () => {
    let now = 1_000;
    const httpGet = jest
      .fn()
      .mockResolvedValue({ data: { items: [], status: 'ok' } });
    const loader = createRuntimeManagerSnapshotLoader({
      httpGet,
      now: () => now,
      cacheTtlMs: DEFAULT_RUNTIME_MANAGER_SNAPSHOT_CACHE_TTL_MS,
    });

    await loader.load('http://manager');
    now += DEFAULT_RUNTIME_MANAGER_SNAPSHOT_CACHE_TTL_MS - 1;
    await loader.load('http://manager');

    expect(httpGet).toHaveBeenCalledTimes(2);
  });

  test('deduplicates concurrent runtime manager snapshot loads', async () => {
    const httpGet = jest
      .fn()
      .mockResolvedValue({ data: { items: [], status: 'ok' } });
    const loader = createRuntimeManagerSnapshotLoader({
      httpGet,
      now: () => 1_000,
    });

    const first = loader.load('http://manager');
    const second = loader.load('http://manager');

    expect(first).toBe(second);
    await first;
    expect(httpGet).toHaveBeenCalledTimes(2);
  });

  test('loads and annotates snapshots across runtime manager nodes', async () => {
    const httpGet = jest.fn(async (url: string) => {
      if (url === 'http://manager-a/containers') {
        return { data: { items: [{ runtimeKey: 'rk-a' }] } };
      }
      if (url === 'http://manager-a/health') {
        return { data: { status: 'ok', runtimeImage: 'goose:a' } };
      }
      if (url === 'http://manager-b/containers') {
        return { data: { items: [{ runtimeKey: 'rk-b' }] } };
      }
      if (url === 'http://manager-b/health') {
        return { data: { status: 'ok', runtimeImage: 'goose:b' } };
      }
      throw new Error(`unexpected url ${url}`);
    });
    const loader = createRuntimeManagerSnapshotLoader({ httpGet });

    await expect(
      loader.loadMany([
        {
          key: 'default',
          label: '默认运行节点',
          endpoint: 'http://manager-a',
          enabled: true,
        },
        {
          key: 'gpu-a',
          label: 'GPU 分析节点 A',
          endpoint: 'http://manager-b',
          enabled: true,
        },
      ]),
    ).resolves.toEqual({
      containers: {
        items: [
          {
            runtimeKey: 'rk-a',
            runtimeManagerNodeKey: 'default',
            runtimeManagerNodeLabel: '默认运行节点',
            runtimeManagerEndpoint: 'http://manager-a',
          },
          {
            runtimeKey: 'rk-b',
            runtimeManagerNodeKey: 'gpu-a',
            runtimeManagerNodeLabel: 'GPU 分析节点 A',
            runtimeManagerEndpoint: 'http://manager-b',
          },
        ],
      },
      health: {
        status: 'ok',
        nodeCount: 2,
        nodes: [
          {
            key: 'default',
            label: '默认运行节点',
            endpoint: 'http://manager-a',
            status: 'ok',
            error: '',
            runtimeImage: 'goose:a',
          },
          {
            key: 'gpu-a',
            label: 'GPU 分析节点 A',
            endpoint: 'http://manager-b',
            status: 'ok',
            error: '',
            runtimeImage: 'goose:b',
          },
        ],
        runtimeImage: 'goose:a',
      },
    });
  });
});
