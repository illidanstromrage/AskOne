import {
  buildUpgradeResultMessageArtifacts,
  formatUpgradeResultMessageContent,
  formatSeedMessageContent,
  formatUpgradeContext,
  normalizeSeedContext,
  summarizeUpgradeOrigin,
  summarizeUpgradeOriginFromArtifacts,
} from './upgradeContext';

describe('ask plus upgrade context', () => {
  test('normalizes fast ask context with execution metadata', () => {
    const context = normalizeSeedContext({
      sourceThreadId: 12,
      sourceThreadTitle: '客户订单分析',
      historyQuestions: ['看一下订单', '每个客户的订单数是多少'],
      conversationTurns: [
        {
          responseId: 98,
          question: '每个客户的订单数是多少',
          sql: 'SELECT customer_id, COUNT(*) FROM orders GROUP BY customer_id',
          executionStatus: 'SUCCEEDED',
        },
      ],
      latestResponse: {
        responseId: 98,
        question: '每个客户的订单数是多少',
        sql: 'SELECT customer_id, COUNT(*) FROM orders GROUP BY customer_id',
        execution: {
          id: 'aex_1',
          status: 'SUCCEEDED',
          traceId: 'trace_1',
          latencyMs: 1234,
        },
      },
    });

    expect(context).toMatchObject({
      source: 'fast_ask',
      schemaVersion: 2,
      sourceThreadId: 12,
      sourceThreadTitle: '客户订单分析',
      latestResponse: {
        execution: {
          status: 'SUCCEEDED',
          traceId: 'trace_1',
          latencyMs: 1234,
        },
      },
    });
  });

  test('formats seed and prompt text for analyst continuation', () => {
    const context = normalizeSeedContext({
      sourceThreadTitle: '客户订单分析',
      latestResponse: {
        question: '每个客户的订单数是多少',
        execution: { status: 'SUCCEEDED', traceId: 'trace_1' },
      },
    });

    expect(formatSeedMessageContent(context)).toContain('从通用问数');
    expect(formatSeedMessageContent(context)).toContain('trace_1');
    expect(formatUpgradeContext(context)).toContain(
      '请作为分析助手延续通用问数结果',
    );
    expect(formatUpgradeContext(context)).toContain('Trace=trace_1');
  });

  test('summarizes upgrade origin for session lists and detail headers', () => {
    const context = normalizeSeedContext({
      sourceThreadId: 12,
      sourceThreadTitle: '客户订单分析',
      conversationTurns: [{ question: '订单数', sql: 'select 1' }],
      latestResponse: {
        responseId: 98,
        question: '每个客户的订单数是多少',
        execution: { id: 'aex_1', traceId: 'trace_1' },
      },
    });

    expect(summarizeUpgradeOrigin(context)).toMatchObject({
      source: 'fast_ask',
      sourceThreadId: 12,
      latestResponseId: 98,
      copiedTurnCount: 1,
      executionId: 'aex_1',
      traceId: 'trace_1',
    });
    expect(
      summarizeUpgradeOriginFromArtifacts({ upgradeContext: context }),
    ).toMatchObject({
      sourceThreadTitle: '客户订单分析',
    });
  });

  test('builds copied Ask+ result artifacts from latest fast ask response', () => {
    const context = normalizeSeedContext({
      sourceThreadId: 12,
      sourceThreadTitle: '客户订单分析',
      latestResponse: {
        responseId: 98,
        question: '每个客户的订单数是多少',
        sql: 'SELECT customer_id, COUNT(*) FROM orders GROUP BY customer_id',
        answerPreview: '客户 A 有 10 单',
        chartType: 'BAR',
        chartSchema: { mark: 'bar', encoding: {} },
        execution: { id: 'aex_1', status: 'SUCCEEDED', traceId: 'trace_1' },
      },
    });

    expect(buildUpgradeResultMessageArtifacts(context)).toMatchObject({
      copiedFromFastAskResult: true,
      source: 'fast_ask',
      sourceThreadId: 12,
      sourceThreadResponseId: 98,
      question: '每个客户的订单数是多少',
      sql: 'SELECT customer_id, COUNT(*) FROM orders GROUP BY customer_id',
      chartType: 'BAR',
      status: 'SUCCEEDED',
      executionId: 'aex_1',
      traceId: 'trace_1',
    });
    expect(formatUpgradeResultMessageContent(context)).toContain(
      '可继续重新预览、调整',
    );
  });
});
