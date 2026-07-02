import { createFunctionalModuleAccessLoader } from './functionalModuleAccessCache';

describe('functional module access cache', () => {
  test('deduplicates concurrent auth lookups', async () => {
    const fetcher = jest.fn(() =>
      Promise.resolve({
        status: 200,
        json: () => Promise.resolve({ permissions: { modules: ['ask'] } }),
      }),
    );
    const loader = createFunctionalModuleAccessLoader({
      now: () => 1_000,
      ttlMs: 30_000,
      fetcher: fetcher as any,
    });

    const first = loader.load();
    const second = loader.load();

    expect(first).toBe(second);
    expect(await first).toEqual({
      status: 200,
      body: { permissions: { modules: ['ask'] } },
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  test('returns cached access within the ttl window', async () => {
    let now = 1_000;
    const fetcher = jest.fn(() =>
      Promise.resolve({
        status: 200,
        json: () => Promise.resolve({ permissions: { modules: ['ask'] } }),
      }),
    );
    const loader = createFunctionalModuleAccessLoader({
      now: () => now,
      ttlMs: 30_000,
      fetcher: fetcher as any,
    });

    await loader.load();
    now += 10_000;
    await loader.load();

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  test('force refresh bypasses the cache', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        json: () => Promise.resolve({ permissions: { modules: ['ask'] } }),
      })
      .mockResolvedValueOnce({
        status: 200,
        json: () =>
          Promise.resolve({ permissions: { modules: ['ask', 'modeling'] } }),
      });
    const loader = createFunctionalModuleAccessLoader({
      now: () => 1_000,
      ttlMs: 30_000,
      fetcher: fetcher as any,
    });

    await loader.load();
    const refreshed = await loader.load({ force: true });

    expect(refreshed.body.permissions.modules).toEqual(['ask', 'modeling']);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
