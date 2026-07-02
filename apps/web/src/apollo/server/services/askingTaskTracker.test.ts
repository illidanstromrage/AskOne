import { AskResultStatus, AskResultType } from '@server/models/adaptor';
import {
  AskingTaskTracker,
  mergeAskResultAuditMetadata,
} from './askingTaskTracker';

const waitFor = async (predicate: () => boolean) => {
  for (let index = 0; index < 20; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for asking task tracker assertion');
};

describe('asking task tracker audit metadata', () => {
  test('merges audit metadata without replacing ask result fields', () => {
    expect(
      mergeAskResultAuditMetadata(
        {
          type: AskResultType.TEXT_TO_SQL,
          status: AskResultStatus.FINISHED,
          response: [],
          error: null,
          retrievedTables: ['orders'],
        },
        {
          quickAsk: {
            scoped: true,
            modelCount: 2,
            tables: ['orders'],
          },
          retrievedTables: ['should-not-overwrite'],
        },
      ),
    ).toMatchObject({
      status: AskResultStatus.FINISHED,
      retrievedTables: ['orders'],
      quickAsk: {
        scoped: true,
        modelCount: 2,
        tables: ['orders'],
      },
    });
  });
});

describe('asking task tracker pending thread binding', () => {
  test('persists and binds a running ask task to an existing thread response', async () => {
    const askingTaskRepository = {
      createOne: jest.fn(async (data) => ({ id: 42, ...data })),
      findOneBy: jest.fn(),
      findByQueryId: jest.fn(),
      updateOne: jest.fn(),
    };
    const threadResponseRepository = {
      updateOne: jest.fn(async (_id, data) => data),
    };
    const tracker = new AskingTaskTracker({
      wrenAIAdaptor: {
        ask: jest.fn(async () => ({ queryId: 'ask-query-1' })),
      } as any,
      askingTaskRepository: askingTaskRepository as any,
      threadResponseRepository: threadResponseRepository as any,
      viewRepository: {} as any,
      pollingInterval: 60_000,
    });

    try {
      await expect(
        tracker.createAskingTask({
          query: '最新一天的成交量',
          deployId: 'deploy-1',
          threadId: 7,
          threadResponseId: 11,
        }),
      ).resolves.toEqual({ queryId: 'ask-query-1' });

      expect(askingTaskRepository.createOne).toHaveBeenCalledWith(
        expect.objectContaining({
          queryId: 'ask-query-1',
          question: '最新一天的成交量',
          threadId: 7,
          threadResponseId: 11,
          detail: expect.objectContaining({
            status: AskResultStatus.UNDERSTANDING,
          }),
        }),
      );
      expect(threadResponseRepository.updateOne).toHaveBeenCalledWith(11, {
        askingTaskId: 42,
      });
    } finally {
      tracker.stopPolling();
    }
  });

  test('persists finalized general answers to the bound thread response', async () => {
    const askingTaskRepository = {
      createOne: jest.fn(async (data) => ({ id: 43, ...data })),
      findOneBy: jest.fn(),
      findByQueryId: jest.fn(async () => ({
        id: 43,
        queryId: 'ask-general-1',
        detail: {
          type: AskResultType.GENERAL,
          status: AskResultStatus.UNDERSTANDING,
          response: [],
          error: null,
        },
      })),
      updateOne: jest.fn(),
    };
    const threadResponseRepository = {
      findOneBy: jest.fn(async () => ({
        id: 12,
        askingTaskId: 43,
        answerDetail: null,
      })),
      updateOne: jest.fn(async (_id, data) => data),
    };
    const tracker = new AskingTaskTracker({
      wrenAIAdaptor: {
        ask: jest.fn(async () => ({ queryId: 'ask-general-1' })),
        getAskResult: jest.fn(async () => ({
          type: AskResultType.GENERAL,
          status: AskResultStatus.FINISHED,
          response: [],
          error: null,
          sqlGenerationReasoning:
            '好的，已确认使用财务报告（financial_reports）表。',
        })),
      } as any,
      askingTaskRepository: askingTaskRepository as any,
      threadResponseRepository: threadResponseRepository as any,
      viewRepository: {} as any,
      pollingInterval: 60_000,
    });

    try {
      await tracker.createAskingTask({
        query: '财务报告这个吧',
        deployId: 'deploy-1',
        threadId: 7,
        threadResponseId: 12,
      });

      (tracker as any).pollTasks();
      await waitFor(() =>
        threadResponseRepository.updateOne.mock.calls.some(
          ([id, data]) => id === 12 && data?.answerDetail?.content,
        ),
      );

      expect(threadResponseRepository.updateOne).toHaveBeenCalledWith(12, {
        answerDetail: {
          status: 'FINISHED',
          content: '好的，已确认使用财务报告（financial_reports）表。',
          numRowsUsedInLLM: 0,
        },
      });
    } finally {
      tracker.stopPolling();
    }
  });

  test('persists native live activity while ordinary Ask is still running', async () => {
    const askingTaskRepository = {
      createOne: jest.fn(async (data) => ({ id: 44, ...data })),
      findOneBy: jest.fn(),
      findByQueryId: jest.fn(async () => ({
        id: 44,
        queryId: 'ask-live-1',
        detail: {
          type: null,
          status: AskResultStatus.UNDERSTANDING,
          response: [],
          error: null,
        },
      })),
      updateOne: jest.fn(),
    };
    const threadResponseRepository = {
      updateOne: jest.fn(async (_id, data) => data),
    };
    const tracker = new AskingTaskTracker({
      wrenAIAdaptor: {
        ask: jest.fn(async () => ({ queryId: 'ask-live-1' })),
        getAskResult: jest.fn(async () => ({
          type: null,
          status: AskResultStatus.UNDERSTANDING,
          response: [],
          error: null,
          askNative: {
            runtimeMode: 'ask_native_goose_acp',
            artifacts: {
              status: 'RUNNING',
              question: '有哪些数据可以用',
              liveActivity: {
                currentActivity: '模型正在组织回答',
                visibleTextPreview: '正在整理可用数据。',
                eventCount: 5,
                textChunkCount: 3,
              },
              toolCalls: [{ name: 'askdata.metadata', status: 'running' }],
            },
          },
        })),
      } as any,
      askingTaskRepository: askingTaskRepository as any,
      threadResponseRepository: threadResponseRepository as any,
      viewRepository: {} as any,
      pollingInterval: 60_000,
    });

    try {
      await tracker.createAskingTask({
        query: '有哪些数据可以用',
        deployId: 'deploy-1',
        threadId: 7,
        threadResponseId: 13,
      });

      (tracker as any).pollTasks();
      await waitFor(() =>
        askingTaskRepository.updateOne.mock.calls.some(
          ([, data]) =>
            data?.detail?.status === AskResultStatus.UNDERSTANDING &&
            data?.detail?.askNative?.artifacts?.liveActivity
              ?.visibleTextPreview === '正在整理可用数据。',
        ),
      );

      expect(askingTaskRepository.updateOne).toHaveBeenCalledWith(
        44,
        expect.objectContaining({
          detail: expect.objectContaining({
            status: AskResultStatus.UNDERSTANDING,
            askNative: expect.objectContaining({
              artifacts: expect.objectContaining({
                status: 'RUNNING',
                liveActivity: expect.objectContaining({
                  eventCount: 5,
                  textChunkCount: 3,
                }),
              }),
            }),
          }),
        }),
      );
    } finally {
      tracker.stopPolling();
    }
  });
});

describe('asking task tracker concurrency and memory isolation', () => {
  const createRepositories = () => {
    let nextId = 100;
    const tasksById = new Map<number, any>();
    const tasksByQueryId = new Map<string, any>();
    const responsesById = new Map<number, any>([
      [101, { id: 101, sql: null, answerDetail: null, chartDetail: null }],
      [202, { id: 202, sql: null, answerDetail: null, chartDetail: null }],
    ]);

    const askingTaskRepository = {
      createOne: jest.fn(async (data) => {
        const task = { id: nextId++, ...data };
        tasksById.set(task.id, task);
        tasksByQueryId.set(task.queryId, task);
        return task;
      }),
      findOneBy: jest.fn(async ({ id }) => tasksById.get(id) || null),
      findByQueryId: jest.fn(
        async (queryId) => tasksByQueryId.get(queryId) || null,
      ),
      updateOne: jest.fn(async (id, data) => {
        const current = tasksById.get(id) || { id };
        const next = { ...current, ...data };
        tasksById.set(id, next);
        if (next.queryId) tasksByQueryId.set(next.queryId, next);
        return next;
      }),
    };
    const threadResponseRepository = {
      findOneBy: jest.fn(async ({ id }) => responsesById.get(id) || null),
      updateOne: jest.fn(async (id, data) => {
        const next = { ...(responsesById.get(id) || { id }), ...data };
        responsesById.set(id, next);
        return next;
      }),
    };

    return {
      askingTaskRepository,
      threadResponseRepository,
      tasksById,
      tasksByQueryId,
      responsesById,
    };
  };

  test('polls concurrent tasks without mixing query ids, threads, or SQL results', async () => {
    const repositories = createRepositories();
    const wrenAIAdaptor = {
      ask: jest.fn(async ({ query }) => ({
        queryId: query.includes('A') ? 'ask-query-a' : 'ask-query-b',
      })),
      getAskResult: jest.fn(async (queryId) => ({
        type: AskResultType.TEXT_TO_SQL,
        status: AskResultStatus.FINISHED,
        response: [
          {
            sql:
              queryId === 'ask-query-a'
                ? 'select * from tenant_a_assets'
                : 'select * from tenant_b_assets',
          },
        ],
        error: null,
      })),
    };
    const tracker = new AskingTaskTracker({
      wrenAIAdaptor: wrenAIAdaptor as any,
      askingTaskRepository: repositories.askingTaskRepository as any,
      threadResponseRepository: repositories.threadResponseRepository as any,
      viewRepository: {} as any,
      pollingInterval: 60_000,
    });

    try {
      await Promise.all([
        tracker.createAskingTask({
          query: '用户A 最近一天总资产',
          deployId: 'deploy-a',
          threadId: 1,
          threadResponseId: 101,
        }),
        tracker.createAskingTask({
          query: '用户B 最近一天总资产',
          deployId: 'deploy-b',
          threadId: 2,
          threadResponseId: 202,
        }),
      ]);

      (tracker as any).pollTasks();
      await waitFor(
        () =>
          repositories.threadResponseRepository.updateOne.mock.calls.length >=
          4,
      );

      expect(repositories.askingTaskRepository.createOne).toHaveBeenCalledWith(
        expect.objectContaining({
          queryId: 'ask-query-a',
          question: '用户A 最近一天总资产',
          threadId: 1,
          threadResponseId: 101,
        }),
      );
      expect(repositories.askingTaskRepository.createOne).toHaveBeenCalledWith(
        expect.objectContaining({
          queryId: 'ask-query-b',
          question: '用户B 最近一天总资产',
          threadId: 2,
          threadResponseId: 202,
        }),
      );
      expect(repositories.responsesById.get(101)).toMatchObject({
        sql: 'select * from tenant_a_assets',
      });
      expect(repositories.responsesById.get(202)).toMatchObject({
        sql: 'select * from tenant_b_assets',
      });
      expect(wrenAIAdaptor.getAskResult).toHaveBeenCalledWith('ask-query-a');
      expect(wrenAIAdaptor.getAskResult).toHaveBeenCalledWith('ask-query-b');
    } finally {
      tracker.stopPolling();
    }
  });

  test('persists finalized general answers so thread creation does not fall back to catalog output', async () => {
    const repositories = createRepositories();
    const wrenAIAdaptor = {
      ask: jest.fn(async () => ({ queryId: 'ask-query-chat' })),
      getAskResult: jest.fn(async () => ({
        type: AskResultType.GENERAL,
        status: AskResultStatus.FINISHED,
        response: [],
        error: null,
        intentReasoning: '纯会话问题，不需要查询数据模型。',
      })),
    };
    const tracker = new AskingTaskTracker({
      wrenAIAdaptor: wrenAIAdaptor as any,
      askingTaskRepository: repositories.askingTaskRepository as any,
      threadResponseRepository: repositories.threadResponseRepository as any,
      viewRepository: {} as any,
      pollingInterval: 60_000,
    });

    try {
      await tracker.createAskingTask({
        query: '你好',
        deployId: 'deploy-chat',
        threadId: 1,
        threadResponseId: 101,
      });

      (tracker as any).pollTasks();
      await waitFor(() =>
        repositories.askingTaskRepository.updateOne.mock.calls.some(
          ([, data]) => data?.detail?.type === AskResultType.GENERAL,
        ),
      );

      expect(repositories.tasksByQueryId.get('ask-query-chat')).toMatchObject({
        detail: expect.objectContaining({
          type: AskResultType.GENERAL,
          status: AskResultStatus.FINISHED,
          intentReasoning: '纯会话问题，不需要查询数据模型。',
        }),
      });
      expect(repositories.responsesById.get(101).sql).toBeNull();
    } finally {
      tracker.stopPolling();
    }
  });

  test('expires finalized tasks from both query and task id memory indexes', async () => {
    const repositories = createRepositories();
    const tracker = new AskingTaskTracker({
      wrenAIAdaptor: {
        ask: jest.fn(async () => ({ queryId: 'ask-query-expire' })),
        getAskResult: jest.fn(),
      } as any,
      askingTaskRepository: repositories.askingTaskRepository as any,
      threadResponseRepository: repositories.threadResponseRepository as any,
      viewRepository: {} as any,
      pollingInterval: 60_000,
      memoryRetentionTime: 1,
    });

    try {
      await tracker.createAskingTask({
        query: '需要清理的任务',
        deployId: 'deploy-1',
        threadId: 1,
        threadResponseId: 101,
      });
      const task = (tracker as any).trackedTasks.get('ask-query-expire');
      task.isFinalized = true;
      task.lastPolled = Date.now() - 10;

      (tracker as any).pollTasks();
      await waitFor(
        () =>
          !(tracker as any).trackedTasks.has('ask-query-expire') &&
          !(tracker as any).trackedTasksById.has(task.taskId),
      );

      expect((tracker as any).trackedTasks.has('ask-query-expire')).toBe(false);
      expect((tracker as any).trackedTasksById.has(task.taskId)).toBe(false);
    } finally {
      tracker.stopPolling();
    }
  });
});
