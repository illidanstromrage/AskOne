import {
  getQuickAskThreadWorkState,
  getQuickAskThreadWorkStatus,
  isQuickAskThreadRunning,
} from './quickAskThreadListState';

describe('quick ask thread list state', () => {
  test('marks a thread with an active asking task as running', () => {
    const thread = {
      latestAskingTaskStatus: 'SEARCHING',
      latestAnswerStatus: null,
    };

    expect(getQuickAskThreadWorkStatus(thread)).toBe('RUNNING');
    expect(isQuickAskThreadRunning(thread)).toBe(true);
  });

  test('does not keep a thread running only because answer content is streaming to the client', () => {
    const thread = {
      latestAskingTaskStatus: 'FINISHED',
      latestAnswerStatus: 'STREAMING',
    };

    expect(getQuickAskThreadWorkStatus(thread)).toBeNull();
  });

  test('does not mark finished or failed threads as running', () => {
    expect(
      isQuickAskThreadRunning({
        latestAskingTaskStatus: 'FINISHED',
        latestAnswerStatus: 'FINISHED',
      }),
    ).toBe(false);
    expect(
      isQuickAskThreadRunning({
        latestAskingTaskStatus: 'FAILED',
        latestAnswerStatus: 'FAILED',
      }),
    ).toBe(false);
  });

  test('accepts precomputed running state from thread list data', () => {
    expect(isQuickAskThreadRunning({ workStatus: 'RUNNING' })).toBe(true);
    expect(isQuickAskThreadRunning({ isRunning: true })).toBe(true);
  });

  test('keeps a thread running when any response artifact is still active', () => {
    const state = getQuickAskThreadWorkState({
      askingTaskStatuses: ['FINISHED'],
      answerStatuses: ['FINISHED', 'STREAMING'],
      breakdownStatuses: ['FINISHED'],
      chartStatuses: ['FINISHED'],
    });

    expect(state.workStatus).toBeNull();
    expect(state.isRunning).toBe(false);
  });

  test('does not mark SQL-only open response shells as running', () => {
    expect(
      isQuickAskThreadRunning({
        hasOpenResponse: true,
      }),
    ).toBe(false);
  });
});
