import {
  buildAccessSnapshotCacheKey,
  createAccessSnapshotCache,
} from './accessSnapshot';

describe('access snapshot cache', () => {
  test('keys by user identity roles and current project', () => {
    expect(
      buildAccessSnapshotCacheKey({
        userId: 'u1',
        email: 'a@example.com',
        roles: ['modeler', 'admin'],
        workspaceId: 'default',
        displayName: 'A',
        currentProjectId: 7,
      }),
    ).toBe('default:u1:a@example.com:admin,modeler:7');
  });

  test('deduplicates repeated snapshot loads', async () => {
    const load = jest.fn(() =>
      Promise.resolve({ projects: [{ id: 1 }], memberConfig: null }),
    );
    const cache = createAccessSnapshotCache({ now: () => 1000, ttlMs: 15000 });
    const user = {
      userId: 'u1',
      email: 'a@example.com',
      roles: ['admin'],
      workspaceId: 'default',
      displayName: 'A',
    };

    const first = cache.get(user, load);
    const second = cache.get(user, load);

    expect(first).toBe(second);
    await expect(first).resolves.toEqual({
      projects: [{ id: 1 }],
      memberConfig: null,
    });
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('clears snapshots by user key', async () => {
    const load = jest
      .fn()
      .mockResolvedValueOnce({ projects: [{ id: 1 }], memberConfig: null })
      .mockResolvedValueOnce({ projects: [{ id: 2 }], memberConfig: null });
    const cache = createAccessSnapshotCache({ now: () => 1000, ttlMs: 15000 });
    const user = {
      userId: 'u1',
      email: 'a@example.com',
      roles: ['admin'],
      workspaceId: 'default',
      displayName: 'A',
    };

    await expect(cache.get(user, load)).resolves.toEqual({
      projects: [{ id: 1 }],
      memberConfig: null,
    });
    cache.clear(user);
    await expect(cache.get(user, load)).resolves.toEqual({
      projects: [{ id: 2 }],
      memberConfig: null,
    });

    expect(load).toHaveBeenCalledTimes(2);
  });
});
