import { createAskPlusSessionListMaintenanceScheduler } from './sessionListMaintenance';

describe('Ask+ session list maintenance scheduler', () => {
  test('deduplicates in-flight maintenance for the same user', async () => {
    const task = jest.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 1)),
    );
    const scheduler = createAskPlusSessionListMaintenanceScheduler({
      now: () => 1_000,
      throttleMs: 30_000,
    });

    const first = scheduler.schedule('admin@local.askone', task);
    const second = scheduler.schedule('admin@local.askone', task);

    expect(first).toBe(second);
    expect(task).toHaveBeenCalledTimes(1);
    await first;
  });

  test('throttles completed maintenance within the cache window', async () => {
    let now = 1_000;
    const task = jest.fn(() => Promise.resolve());
    const scheduler = createAskPlusSessionListMaintenanceScheduler({
      now: () => now,
      throttleMs: 30_000,
    });

    await scheduler.schedule('admin@local.askone', task);
    now += 10_000;

    expect(scheduler.schedule('admin@local.askone', task)).toBeNull();
    expect(task).toHaveBeenCalledTimes(1);
  });

  test('runs maintenance again after the throttle window expires', async () => {
    let now = 1_000;
    const task = jest.fn(() => Promise.resolve());
    const scheduler = createAskPlusSessionListMaintenanceScheduler({
      now: () => now,
      throttleMs: 30_000,
    });

    await scheduler.schedule('admin@local.askone', task);
    now += 31_000;
    await scheduler.schedule('admin@local.askone', task);

    expect(task).toHaveBeenCalledTimes(2);
  });

  test('reports maintenance failures without rejecting callers', async () => {
    const onError = jest.fn();
    const scheduler = createAskPlusSessionListMaintenanceScheduler({
      now: () => 1_000,
      throttleMs: 30_000,
      onError,
    });

    await expect(
      scheduler.schedule('admin@local.askone', () =>
        Promise.reject(new Error('manager timeout')),
      ),
    ).resolves.toBeUndefined();

    expect(onError).toHaveBeenCalledWith(
      expect.any(Error),
      'admin@local.askone',
    );
  });
});
