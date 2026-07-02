type AsyncLoader<T> = () => Promise<T>;

type AsyncCacheOptions = {
  ttlMs: number;
  now?: () => number;
};

type CacheEntry<T> = {
  loadedAt: number;
  value: T;
};

export const createAsyncTtlCache = <T>(options: AsyncCacheOptions) => {
  const now = options.now || Date.now;
  const values = new Map<string, CacheEntry<T>>();
  const inFlight = new Map<string, Promise<T>>();

  const get = (key: string, load: AsyncLoader<T>) => {
    const normalizedKey = key || 'default';
    const cached = values.get(normalizedKey);
    const currentTime = now();
    if (cached && currentTime - cached.loadedAt < options.ttlMs) {
      return Promise.resolve(cached.value);
    }

    const existing = inFlight.get(normalizedKey);
    if (existing) return existing;

    const promise = load()
      .then((value) => {
        values.set(normalizedKey, { value, loadedAt: now() });
        return value;
      })
      .finally(() => {
        if (inFlight.get(normalizedKey) === promise) {
          inFlight.delete(normalizedKey);
        }
      });
    inFlight.set(normalizedKey, promise);
    return promise;
  };

  const clear = (key?: string) => {
    if (key === undefined) {
      values.clear();
      inFlight.clear();
      return;
    }
    values.delete(key || 'default');
    inFlight.delete(key || 'default');
  };

  return { get, clear };
};
