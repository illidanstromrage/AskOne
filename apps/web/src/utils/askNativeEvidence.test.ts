import { buildAskNativeEvidence } from './askNativeEvidence';

describe('ask native evidence', () => {
  test('maps native Goose ACP trace to Ask+ evidence fields', () => {
    const evidence = buildAskNativeEvidence({
      traceId: 'ask-native:q-1:trace',
      queryId: 'q-1',
      askNative: {
        runtimeMode: 'ask_native_goose_acp',
        artifacts: {
          question: '统计销售额',
          liveActivity: {
            currentActivity: '模型正在组织回答',
          },
        },
        trace: {
          runtimeKey: 'ask-native-project-23-llm-default_generation',
          runtimeStatus: 'running',
          mcpServers: [{ name: 'askone' }, { name: 'weather' }],
        },
        toolCalls: [
          { name: 'askdata.metadata', result: { ok: true } },
          { name: 'askdata.query', result: { ok: false } },
        ],
      },
    });

    expect(evidence).toEqual({
      runtimeStatus: 'ask_native_goose_acp',
      runtimeKey: 'ask-native-project-23-llm-default_generation',
      executionId: 'q-1',
      traceId: 'ask-native:q-1:trace',
      question: '统计销售额',
      liveActivity: {
        currentActivity: '模型正在组织回答',
      },
      toolCalls: [
        { name: 'askdata.metadata', result: { ok: true } },
        { name: 'askdata.query', result: { ok: false } },
      ],
      artifactKinds: [
        'mcp:askone',
        'mcp:weather',
        'tool:askdata.metadata',
        'tool:askdata.query',
      ],
      failedToolCallCount: 1,
    });
  });

  test('returns undefined when native evidence is missing', () => {
    expect(buildAskNativeEvidence({})).toBeUndefined();
  });
});
