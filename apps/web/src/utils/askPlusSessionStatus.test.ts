import {
  getAskPlusSessionWorkStatus,
  isAskPlusSessionRunning,
} from './askPlusSessionStatus';

describe('Ask+ session status helpers', () => {
  test('marks active runtime and processing sessions as running', () => {
    expect(
      isAskPlusSessionRunning({
        status: 'ACTIVE',
        executionStatus: 'RUNNING',
      }),
    ).toBe(true);
    expect(
      isAskPlusSessionRunning({
        status: 'ACTIVE',
        hasProcessingMessage: true,
      }),
    ).toBe(true);
  });

  test('keeps queued sessions distinct from running sessions', () => {
    const session = {
      status: 'ACTIVE',
      workStatus: 'QUEUED',
      hasProcessingMessage: true,
    };

    expect(getAskPlusSessionWorkStatus(session)).toBe('QUEUED');
    expect(isAskPlusSessionRunning(session)).toBe(false);
  });

  test('does not mark healthy idle runtime containers as conversation work', () => {
    expect(
      isAskPlusSessionRunning({
        status: 'ACTIVE',
        runtime_status: 'NATIVE_GOOSE_RUNNING',
      }),
    ).toBe(false);
    expect(
      isAskPlusSessionRunning({
        status: 'ACTIVE',
        runtime_status: 'NATIVE_GOOSE_PREWARMED',
      }),
    ).toBe(false);
  });

  test('terminal statuses override stale running hints', () => {
    expect(
      isAskPlusSessionRunning({
        status: 'ACTIVE',
        runtime_status: 'FAILED',
        isRunning: true,
        hasProcessingMessage: true,
      }),
    ).toBe(false);
    expect(
      isAskPlusSessionRunning({
        status: 'FAILED',
        executionStatus: 'RUNNING',
      }),
    ).toBe(false);
  });

  test('does not mark recycled or closed idle sessions as running', () => {
    expect(
      isAskPlusSessionRunning({
        status: 'RECYCLED',
        runtime_status: 'IDLE_RECYCLED',
      }),
    ).toBe(false);
    expect(
      isAskPlusSessionRunning({
        status: 'CLOSED',
        runtime_status: 'USER_CLOSED',
      }),
    ).toBe(false);
  });

  test('does not mark user-stopped sessions as running even with stale hints', () => {
    expect(
      isAskPlusSessionRunning({
        status: 'ACTIVE',
        runtime_status: 'USER_STOPPED',
        executionStatus: 'RUNNING',
        hasProcessingMessage: true,
        isRunning: true,
      }),
    ).toBe(false);
  });
});
