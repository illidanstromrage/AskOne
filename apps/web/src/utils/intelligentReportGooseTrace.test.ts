import { buildIntelligentReportGooseTrace } from './intelligentReportGooseTrace';

describe('buildIntelligentReportGooseTrace', () => {
  test('builds a visible Goose-style trace for report steps', () => {
    const result = buildIntelligentReportGooseTrace({
      question: '按地区统计订单金额',
      currentActivity: '正在生成 SQL',
      processing: true,
      totalMs: 120,
      steps: [
        {
          key: 'metadata',
          title: 'askdata.metadata',
          kind: 'mcp',
          status: 'completed',
          durationMs: 12,
        },
        {
          key: 'llm',
          title: 'llm.generate',
          kind: 'llm',
          status: 'in_progress',
        },
      ],
      textPreview: 'SELECT region, SUM(revenue) FROM sales_orders',
    });

    expect(result.processing).toBe(true);
    expect(result.trace.visible).toBe(true);
    expect(result.trace.metrics).toContain('total 120 ms');
    expect(result.trace.tools[0]).toMatchObject({
      title: 'askdata.metadata',
      timeText: '12 ms',
      status: 'completed',
    });
  });
});
