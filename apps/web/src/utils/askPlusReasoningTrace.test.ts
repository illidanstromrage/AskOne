import { buildAskPlusReasoningTrace } from './askPlusReasoningTrace';

describe('buildAskPlusReasoningTrace', () => {
  test('builds an auditable reasoning trace from Ask+ artifacts and tool logs', () => {
    const steps = buildAskPlusReasoningTrace({
      message: {
        artifacts: {
          trace: {
            route: {
              intent: 'analysis',
              reason: '用户要求深度分析收入变化',
            },
            createdSession: true,
            gooseSessionId: 'sess_1',
          },
        },
      },
      execution: {
        outputArtifacts: {
          retrievedTables: ['orders', 'customers'],
          intentReasoning: '识别为经营分析问题',
          sqlGenerationReasoning: '按订单日期聚合收入',
          sql: 'select * from orders',
          chartType: 'bar',
          artifactCount: 2,
          sqlPersistence: { recommended: true, reason: '高复用问题' },
          stages: [
            {
              key: 'ask',
              label: '生成 SQL',
              status: 'SUCCEEDED',
              meta: { latencyMs: 1234 },
            },
          ],
        },
      },
      toolLogs: [
        {
          toolName: 'query_preview',
          status: 'SUCCEEDED',
          latencyMs: 89,
          argumentsSummary: {
            authorization: 'Bearer secret',
            contentBase64: 'AA==',
            sql: 'select * from orders',
          },
          resultSummary: { rowCount: 20 },
        },
        {
          toolName: 'chart_generate',
          status: 'FAILED',
          error: { message: 'schema invalid' },
        },
      ],
    });

    expect(steps.map((step) => step.title)).toEqual([
      '理解问题',
      '上下文',
      '数据范围',
      '查询依据',
      '工具过程',
      '结果',
      '耗时',
    ]);
    expect(steps[0].summary).toContain('analysis');
    expect(steps[2].items).toContain('使用数据：orders、customers');
    expect(steps[3].details).toContain('按订单日期聚合收入');
    expect(steps[4].items).toContain('失败工具 1 次');
    expect(JSON.stringify(steps)).not.toContain('Bearer secret');
    expect(JSON.stringify(steps)).not.toContain('AA==');
    expect(JSON.stringify(steps)).not.toContain('authorization');
  });

  test('returns no steps when no auditable signals are available', () => {
    expect(buildAskPlusReasoningTrace({})).toEqual([]);
  });

  test('summarizes quick ask audit metadata from output artifacts', () => {
    const steps = buildAskPlusReasoningTrace({
      execution: {
        outputArtifacts: {
          quickAsk: {
            scoped: true,
            modelCount: 2,
            tables: ['orders'],
          },
        },
      },
    });

    expect(steps).toEqual([
      expect.objectContaining({
        key: 'models',
        summary: '已按当前通用问数范围处理。',
        items: ['使用数据：orders', '可用数据范围：2 个'],
      }),
    ]);
  });
});
