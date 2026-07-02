import { AskResultStatus, AskResultType } from '@server/models/adaptor';
import { NativeGooseAskAdaptor } from './adaptor';
import { runAskNativeGoose } from './runtime';

jest.mock('./runtime', () => ({
  runAskNativeGoose: jest.fn(),
  buildAskNativeFailureResult: jest.fn((error: any, traceId: string) => ({
    type: AskResultType.TEXT_TO_SQL,
    status: AskResultStatus.FAILED,
    response: [],
    error: { message: error?.message || String(error) },
    traceId,
  })),
}));

const mockedRunAskNativeGoose = runAskNativeGoose as jest.Mock;

describe('NativeGooseAskAdaptor live activity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('exposes Goose live activity before the native Ask run finishes', async () => {
    let releaseRun!: () => void;
    let activitySent!: () => void;
    const runReleased = new Promise<void>((resolve) => {
      releaseRun = resolve;
    });
    const activitySentPromise = new Promise<void>((resolve) => {
      activitySent = resolve;
    });

    mockedRunAskNativeGoose.mockImplementation(
      async (_input: any, _queryId: string, options?: any) => {
        await options?.onActivity?.(
          {
            currentActivity: '模型正在组织回答',
            eventCount: 3,
            textChunkCount: 2,
            visibleTextPreview: '正在整理可用数据。',
            recentEvents: [
              {
                key: 'event-1',
                type: 'content',
                label: '正文生成',
                text: '正在整理可用数据。',
                occurredAt: '2026-06-29T01:00:00.000Z',
              },
            ],
          },
          [
            {
              id: 'tool-1',
              name: 'askdata.metadata',
              status: 'running',
            },
          ],
        );
        activitySent();
        await runReleased;
        return {
          gooseSessionId: 'goose-session-1',
          trace: { runtimeKey: 'ask-runtime-1' },
          toolCalls: [],
          artifacts: {
            status: 'FINISHED',
            question: '有哪些数据可以用',
            liveActivity: {
              currentActivity: '执行完成',
              eventCount: 3,
              textChunkCount: 2,
              recentEvents: [],
            },
            toolCalls: [],
            trace: { runtimeKey: 'ask-runtime-1' },
          },
          askResult: {
            type: AskResultType.GENERAL,
            status: AskResultStatus.FINISHED,
            response: [],
            error: null,
            intentReasoning: '已有可用数据。',
          },
        };
      },
    );

    const adaptor = new NativeGooseAskAdaptor();
    const { queryId } = await adaptor.ask({
      query: '有哪些数据可以用',
      projectId: 23,
      userId: 'u1',
    } as any);

    try {
      await activitySentPromise;
      const running = await adaptor.getAskResult(queryId);

      expect(mockedRunAskNativeGoose).toHaveBeenCalledWith(
        expect.any(Object),
        queryId,
        expect.objectContaining({ onActivity: expect.any(Function) }),
      );
      expect(running.status).toBe(AskResultStatus.UNDERSTANDING);
      expect((running as any).askNative).toMatchObject({
        runtimeMode: 'ask_native_goose_acp',
        artifacts: {
          status: 'RUNNING',
          question: '有哪些数据可以用',
          liveActivity: {
            currentActivity: '模型正在组织回答',
            visibleTextPreview: '正在整理可用数据。',
            eventCount: 3,
          },
          toolCalls: [{ name: 'askdata.metadata', status: 'running' }],
        },
      });
    } finally {
      releaseRun();
      await new Promise((resolve) => setImmediate(resolve));
    }
  });
});
