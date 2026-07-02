import {
  isTerminalAskPlusArtifacts,
  mergeAskPlusLiveProgressArtifacts,
} from './liveProgress';

describe('Ask+ live progress artifacts', () => {
  test('does not merge late live progress into a finished message', () => {
    const result = mergeAskPlusLiveProgressArtifacts({
      artifacts: {
        processing: false,
        status: 'FINISHED',
        answer: '当前项目包含股票行情数据。',
      },
      liveActivity: {
        currentActivity: '正在执行工具调用',
        eventCount: 284,
      },
      toolCalls: [{ id: 'metadata-1', status: 'finished' }],
    });

    expect(result).toBeNull();
  });

  test('merges live progress while the message is still running', () => {
    const result = mergeAskPlusLiveProgressArtifacts({
      artifacts: {
        processing: true,
        status: 'RUNNING',
      },
      liveActivity: {
        currentActivity: '模型正在组织回答',
        textChunkCount: 3,
      },
    });

    expect(result).toMatchObject({
      processing: true,
      status: 'RUNNING',
      liveActivity: {
        currentActivity: '模型正在组织回答',
        textChunkCount: 3,
      },
    });
  });

  test('treats terminal statuses as immutable even without processing flag', () => {
    expect(isTerminalAskPlusArtifacts({ status: 'FAILED' })).toBe(true);
    expect(isTerminalAskPlusArtifacts({ status: 'RUNNING' })).toBe(false);
  });
});
