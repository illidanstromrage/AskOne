import type { SessionUser } from '@/lib/auth';
import { createAsyncTtlCache } from '@/server/asyncCache';

export type AccessSnapshot = {
  projects: any[];
  memberConfig: any | null;
};

export const buildAccessSnapshotCacheKey = (user: SessionUser) =>
  [
    user.workspaceId || 'default',
    user.userId || '',
    user.email || '',
    [...(user.roles || [])].sort().join(','),
    user.currentProjectId ?? '',
  ].join(':');

export const createAccessSnapshotCache = (
  options: {
    now?: () => number;
    ttlMs?: number;
  } = {},
) => {
  const cache = createAsyncTtlCache<AccessSnapshot>({
    ttlMs: options.ttlMs || Number(process.env.ACCESS_SNAPSHOT_TTL_MS || 15000),
    now: options.now,
  });

  return {
    get: (user: SessionUser, load: () => Promise<AccessSnapshot>) =>
      cache.get(buildAccessSnapshotCacheKey(user), load),
    clear: (user?: SessionUser) => {
      if (!user) {
        cache.clear();
        return;
      }
      cache.clear(buildAccessSnapshotCacheKey(user));
    },
  };
};

const sharedAccessSnapshotCache = createAccessSnapshotCache();

export const getCachedAccessSnapshot = (
  user: SessionUser,
  load: () => Promise<AccessSnapshot>,
) => sharedAccessSnapshotCache.get(user, load);

export const clearAccessSnapshotCache = (user?: SessionUser) => {
  sharedAccessSnapshotCache.clear(user);
};
