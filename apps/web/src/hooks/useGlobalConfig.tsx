import { useRouter } from 'next/router';
import { createContext, useContext, useEffect, useState } from 'react';
import { getUserConfig, UserConfig } from '@/utils/env';
import { trackUserTelemetry } from '@/utils/telemetry';
import { appContextLoader } from '@/hooks/useAppContext';

type ContextProps = {
  config?: UserConfig | null;
};

const GlobalConfigContext = createContext<ContextProps>({});

export const GlobalConfigProvider = ({ children }) => {
  const router = useRouter();
  const [config, setConfig] = useState<UserConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    appContextLoader
      .load()
      .then((response) => {
        if (response.status === 401) return getUserConfig();
        return response.body.config as UserConfig;
      })
      .then((nextConfig) => {
        if (cancelled || !nextConfig) return;
        setConfig(nextConfig);
        cleanup = trackUserTelemetry(router, nextConfig);
      })
      .catch((error) => {
        console.error('Failed to get user config', error);
      });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [router]);

  const value = {
    config,
  };

  return (
    <GlobalConfigContext.Provider value={value}>
      {children}
    </GlobalConfigContext.Provider>
  );
};

export default function useGlobalConfig() {
  return useContext(GlobalConfigContext);
}
