import {
  ACTIVE_ASK_THREAD_TTL_MS,
  readRestorableActiveAskThreadId,
} from './activeAskThread';

describe('active ask thread restore helper', () => {
  const now = Date.UTC(2026, 5, 21, 8, 0, 0);
  const freshActiveThread = JSON.stringify({
    threadId: 42,
    active: true,
    updatedAt: now - 1000,
  });

  test('does not restore the previous thread when creating a new Ask session', () => {
    expect(
      readRestorableActiveAskThreadId({
        isReady: true,
        query: { new: '1' },
        storageValue: freshActiveThread,
        now,
      }),
    ).toBeNull();
  });

  test('restores a fresh active thread on the plain Ask landing page', () => {
    expect(
      readRestorableActiveAskThreadId({
        isReady: true,
        query: {},
        storageValue: freshActiveThread,
        now,
      }),
    ).toBe(42);
  });

  test('ignores stale active threads', () => {
    expect(
      readRestorableActiveAskThreadId({
        isReady: true,
        query: {},
        storageValue: JSON.stringify({
          threadId: 42,
          active: true,
          updatedAt: now - ACTIVE_ASK_THREAD_TTL_MS - 1,
        }),
        now,
      }),
    ).toBeNull();
  });
});
