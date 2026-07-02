import {
  resolveAskingTaskIdForStop,
  resolveScopedAskingTask,
} from './useAskPrompt';
import {
  AskingTaskStatus,
  AskingTaskType,
} from '@/apollo/client/graphql/__types__';

describe('useAskPrompt helpers', () => {
  test('prefers the explicit task id for stop requests', () => {
    expect(
      resolveAskingTaskIdForStop({
        explicitTaskId: 'explicit-task',
        createdTask: { id: 'created-task' },
        fetchedTask: { queryId: 'fetched-task' },
      }),
    ).toBe('explicit-task');
  });

  test('falls back to the fetched task query id for restored running work', () => {
    expect(
      resolveAskingTaskIdForStop({
        createdTask: null,
        fetchedTask: { queryId: 'restored-task' },
      }),
    ).toBe('restored-task');
  });

  test('hides stale fetched tasks when no active task is scoped to the thread', () => {
    expect(
      resolveScopedAskingTask({
        activeTaskId: null,
        fetchedTask: {
          queryId: 'old-task',
          status: AskingTaskStatus.UNDERSTANDING,
        },
      }),
    ).toBeNull();
  });

  test('uses only the fetched task matching the active task id', () => {
    expect(
      resolveScopedAskingTask({
        activeTaskId: 'new-task',
        fetchedTask: {
          queryId: 'old-task',
          status: AskingTaskStatus.UNDERSTANDING,
        },
        createdTask: {
          id: 'new-task',
          askingTask: {
            queryId: 'new-task',
            status: AskingTaskStatus.FINISHED,
            type: AskingTaskType.GENERAL,
          },
        },
      }),
    ).toMatchObject({
      queryId: 'new-task',
      status: AskingTaskStatus.FINISHED,
    });
  });
});
