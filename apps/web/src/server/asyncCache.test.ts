import { createAsyncTtlCache } from './asyncCache';

describe('async ttl cache', () => {
  test('deduplicates concurrent loads for the same key', async () => {
    const load = jest.fn(() => Promise.resolve('value'));
    const cache = createAsyncTtlCache<string>({
      now: () => 1_000,
      ttlMs: 30_000,
    });

    const first = cache.get('system', load);
    const second = cache.get('system', load);

    expect(first).toBe(second);
    await expect(first).resolves.toBe('value');
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('returns cached values within ttl', async () => {
    let now = 1_000;
    const load = jest
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second');
    const cache = createAsyncTtlCache<string>({
      now: () => now,
      ttlMs: 30_000,
    });

    await expect(cache.get('system', load)).resolves.toBe('first');
    now += 10_000;
    await expect(cache.get('system', load)).resolves.toBe('first');

    expect(load).toHaveBeenCalledTimes(1);
  });

  test('reloads values after ttl expires', async () => {
    let now = 1_000;
    const load = jest
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second');
    const cache = createAsyncTtlCache<string>({
      now: () => now,
      ttlMs: 30_000,
    });

    await expect(cache.get('system', load)).resolves.toBe('first');
    now += 31_000;
    await expect(cache.get('system', load)).resolves.toBe('second');

    expect(load).toHaveBeenCalledTimes(2);
  });

  test('does not cache failed loads', async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce('recovered');
    const cache = createAsyncTtlCache<string>({
      now: () => 1_000,
      ttlMs: 30_000,
    });

    await expect(cache.get('system', load)).rejects.toThrow('timeout');
    await expect(cache.get('system', load)).resolves.toBe('recovered');

    expect(load).toHaveBeenCalledTimes(2);
  });
});
