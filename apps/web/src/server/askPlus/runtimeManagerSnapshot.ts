import axios from 'axios';
import { createAsyncTtlCache } from '@/server/asyncCache';
import type { RuntimeManagerNode } from './runtimePlacement';

type HttpGet = (
  url: string,
  config?: { timeout?: number },
) => Promise<{ data: any }>;

type RuntimeManagerSnapshotLoaderOptions = {
  httpGet?: HttpGet;
  now?: () => number;
  cacheTtlMs?: number;
  timeoutMs?: number;
};

export const DEFAULT_RUNTIME_MANAGER_SNAPSHOT_TIMEOUT_MS = Number(
  process.env.RUNTIME_MANAGER_SNAPSHOT_TIMEOUT_MS || 1500,
);
export const DEFAULT_RUNTIME_MANAGER_SNAPSHOT_CACHE_TTL_MS = Number(
  process.env.RUNTIME_MANAGER_SNAPSHOT_CACHE_TTL_MS || 10_000,
);

export const createRuntimeManagerSnapshotLoader = (
  options: RuntimeManagerSnapshotLoaderOptions = {},
) => {
  const httpGet = options.httpGet || axios.get;
  const timeoutMs =
    options.timeoutMs || DEFAULT_RUNTIME_MANAGER_SNAPSHOT_TIMEOUT_MS;
  const cache = createAsyncTtlCache<{ containers: any; health: any }>({
    ttlMs: options.cacheTtlMs || DEFAULT_RUNTIME_MANAGER_SNAPSHOT_CACHE_TTL_MS,
    now: options.now,
  });

  const load = (endpoint: string) => {
    const managerBase = endpoint.replace(/\/$/, '');
    return cache.get(managerBase, async () => {
      const [containersResponse, healthResponse] = await Promise.all([
        httpGet(`${managerBase}/containers`, { timeout: timeoutMs }),
        httpGet(`${managerBase}/health`, { timeout: timeoutMs }),
      ]);
      return {
        containers: containersResponse.data || {},
        health: healthResponse.data || {},
      };
    });
  };

  const loadMany = async (nodes: RuntimeManagerNode[]) => {
    const enabledNodes = nodes.filter((node) => node.enabled && node.endpoint);
    const snapshots = await Promise.all(
      enabledNodes.map(async (node) => {
        const endpoint = node.endpoint.replace(/\/$/, '');
        try {
          const snapshot = await load(endpoint);
          return {
            node,
            endpoint,
            snapshot,
            error: '',
          };
        } catch (error: any) {
          return {
            node,
            endpoint,
            snapshot: { containers: { items: [] }, health: {} },
            error: error?.message || 'Goose Manager 不可用',
          };
        }
      }),
    );

    const items = snapshots.flatMap(({ node, endpoint, snapshot }) =>
      (snapshot.containers?.items || []).map((item: any) => ({
        ...item,
        runtimeManagerNodeKey: item.runtimeManagerNodeKey || node.key,
        runtimeManagerNodeLabel: item.runtimeManagerNodeLabel || node.label,
        runtimeManagerEndpoint: endpoint,
      })),
    );
    const nodeHealth = snapshots.map(({ node, endpoint, snapshot, error }) => {
      const health = snapshot.health || {};
      return {
        key: node.key,
        label: node.label,
        endpoint,
        status: error ? 'error' : health.status || 'unknown',
        error,
        runtimeImage: health.runtimeImage || '',
      };
    });
    const firstHealthy = snapshots.find(({ error }) => !error)?.snapshot.health;
    const status =
      nodeHealth.length === 0
        ? 'unconfigured'
        : nodeHealth.some((node) => node.status === 'error')
          ? 'degraded'
          : nodeHealth.every((node) => node.status === 'ok')
            ? 'ok'
            : 'unknown';

    return {
      containers: { items },
      health: {
        ...(firstHealthy || {}),
        status,
        nodeCount: enabledNodes.length,
        nodes: nodeHealth,
      },
    };
  };

  return {
    load,
    loadMany,
    clear: () => cache.clear(),
  };
};

export const runtimeManagerSnapshotLoader =
  createRuntimeManagerSnapshotLoader();
