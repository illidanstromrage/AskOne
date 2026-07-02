import { useEffect, useState } from 'react';
import type { AppContextPayload } from '@/lib/appContext';

type Fetcher = typeof fetch;

type LoaderOptions = {
  now?: () => number;
  ttlMs?: number;
  fetcher?: Fetcher;
};

type LoadOptions = {
  force?: boolean;
};

export type AppContextResponse = {
  status: number;
  body: Partial<AppContextPayload> & Record<string, any>;
};

const DEFAULT_APP_CONTEXT_TTL_MS = 30_000;

const decodeTelemetryConfig = (body: any) => {
  const config = body?.config || {};
  return {
    ...body,
    config: {
      ...config,
      telemetryKey: config.telemetryKey
        ? Buffer.from(config.telemetryKey, 'base64').toString()
        : '',
    },
  };
};

export const createAppContextLoader = (options: LoaderOptions = {}) => {
  const now = options.now || Date.now;
  const ttlMs = options.ttlMs ?? DEFAULT_APP_CONTEXT_TTL_MS;
  const fetcher = options.fetcher || fetch;
  let cached: (AppContextResponse & { loadedAt: number }) | null = null;
  let inFlight: Promise<AppContextResponse> | null = null;

  const load = (loadOptions: LoadOptions = {}) => {
    const currentTime = now();
    if (!loadOptions.force && cached && currentTime - cached.loadedAt < ttlMs) {
      return Promise.resolve({
        status: cached.status,
        body: cached.body,
      });
    }
    if (!loadOptions.force && inFlight) return inFlight;

    inFlight = fetcher('/api/app-context').then(async (response) => {
      const rawBody = await response.json().catch(() => ({}));
      const body =
        response.status === 200 ? decodeTelemetryConfig(rawBody) : rawBody;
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

export const appContextLoader = createAppContextLoader();

export const clearAppContextCache = () => {
  appContextLoader.clear();
};

export default function useAppContext() {
  const [data, setData] = useState<AppContextResponse['body'] | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    appContextLoader
      .load()
      .then((response) => {
        if (cancelled) return;
        setStatus(response.status);
        setData(response.body);
        setError(null);
      })
      .catch((nextError) => {
        if (cancelled) return;
        setError(nextError);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    data,
    status,
    loading,
    error,
    refresh: () => appContextLoader.load({ force: true }),
  };
}
