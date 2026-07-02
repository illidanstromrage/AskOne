type Fetcher = typeof fetch;

type LoaderOptions = {
  now?: () => number;
  ttlMs?: number;
  fetcher?: Fetcher;
};

type LoadOptions = {
  force?: boolean;
};

export type FunctionalModuleAccessResponse = {
  status: number;
  body: any;
};

export const DEFAULT_FUNCTIONAL_MODULE_ACCESS_CACHE_TTL_MS = 30_000;

export const createFunctionalModuleAccessLoader = (
  options: LoaderOptions = {},
) => {
  const now = options.now || Date.now;
  const ttlMs = options.ttlMs ?? DEFAULT_FUNCTIONAL_MODULE_ACCESS_CACHE_TTL_MS;
  const fetcher = options.fetcher || fetch;
  let cached: (FunctionalModuleAccessResponse & { loadedAt: number }) | null =
    null;
  let inFlight: Promise<FunctionalModuleAccessResponse> | null = null;

  const load = (loadOptions: LoadOptions = {}) => {
    const currentTime = now();
    if (!loadOptions.force && cached && currentTime - cached.loadedAt < ttlMs) {
      return Promise.resolve({
        status: cached.status,
        body: cached.body,
      });
    }
    if (!loadOptions.force && inFlight) return inFlight;

    inFlight = fetcher('/api/auth/me').then(async (response) => {
      const body = await response.json().catch(() => ({}));
      const result = {
        status: response.status,
        body,
      };
      if (response.status !== 401) {
        cached = { ...result, loadedAt: now() };
      }
      return result;
    });
    inFlight = inFlight.finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  const clear = () => {
    cached = null;
    inFlight = null;
  };

  return { load, clear };
};

export const functionalModuleAccessLoader =
  createFunctionalModuleAccessLoader();
