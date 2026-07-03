import { buildAskPlusGooseLiveTrace } from './askPlusGooseLiveTrace';

describe('buildAskPlusGooseLiveTrace', () => {
  test('builds a Goose CLI style live turn from Ask+ running artifacts', () => {
    const trace = buildAskPlusGooseLiveTrace({
      processing: true,
      artifacts: {
        question: '统计最近 30 天销售额并生成柱状图',
        status: 'RUNNING',
        liveActivity: {
          currentActivity: '模型正在组织回答',
          eventCount: 8,
          textChunkCount: 3,
          toolEventCount: 2,
          lastEventAt: '2026-06-28T10:00:03.000Z',
          visibleTextPreview: '已完成数据查询，正在整理图表说明。',
          recentEvents: [
            {
              key: 'status:1',
              type: 'status',
              label: 'Compacting context',
              occurredAt: '2026-06-28T10:00:00.000Z',
            },
            {
              key: 'content:2',
              type: 'content',
              label: '正文生成',
              text: '已完成数据查询',
              occurredAt: '2026-06-28T10:00:02.000Z',
            },
          ],
        },
        toolCalls: [
          {
            id: 'tool-1',
            title: 'askdata.query',
            kind: 'execute',
            status: 'in_progress',
            arguments: {
              sql: 'select date, sum(amount) from orders group by date',
            },
          },
        ],
      },
    });

    expect(trace.visible).toBe(true);
    expect(trace.question).toContain('最近 30 天销售额');
    expect(trace.statusText).toBe('模型正在组织回答');
    expect(trace.textPreview).toContain('正在整理图表说明');
    expect(trace.metrics).toEqual(['events 8', 'chunks 3', 'tools 1']);
    expect(trace.events.map((event) => event.type)).toEqual([
      'status',
      'content',
    ]);
    expect(trace.tools[0]).toMatchObject({
      title: 'askdata.query',
      kind: 'execute',
      status: 'in_progress',
      statusLabel: 'running...',
    });
  });

  test('returns hidden trace when no live signal exists', () => {
    const trace = buildAskPlusGooseLiveTrace({
      role: 'assistant',
      artifacts: { status: 'FINISHED' },
    });

    expect(trace.visible).toBe(false);
    expect(trace.tools).toEqual([]);
    expect(trace.events).toEqual([]);
  });

  test('builds replay trace for intelligent report sessions', () => {
    const trace = buildAskPlusGooseLiveTrace({
      role: 'assistant',
      created_at: '2026-07-03T10:00:00.000Z',
      artifacts: {
        kind: 'intelligent_report',
        prompt: '按客户统计订单金额',
        sql: 'select customer, sum(amount) from orders group by customer',
        stage: 'created',
        status: 'FINISHED',
        chartConfig: {
          chartType: 'bar',
          chartTitle: '客户订单金额',
          dashboardTitle: '客户订单报表',
        },
        supersetDraft: {
          datasetId: 3,
          chartId: 51,
          dashboardId: 34,
        },
        runtimeMetrics: {
          generate: {
            totalMs: 1200,
            steps: {
              metadataMs: 120,
              businessTermsMs: 80,
              sqlExamplesMs: 60,
              llmGenerateMs: 940,
            },
          },
          preview: {
            totalMs: 200,
            steps: {
              queryMs: 200,
            },
          },
          create: {
            totalMs: 900,
            steps: {
              authMs: 100,
              resolveDatasetMs: 90,
              chartCreateMs: 300,
              dashboardCreateMs: 220,
              dashboardLinkMs: 190,
            },
          },
        },
      },
    });

    expect(trace.visible).toBe(true);
    expect(trace.question).toContain('按客户统计订单金额');
    expect(trace.statusText).toContain('图表和报表已创建');
    expect(trace.metrics).toContain('total 2300 ms');
    expect(trace.textPreview).toContain('Dataset ID: 3');
    expect(trace.tools.map((tool) => tool.title)).toContain(
      'superset.chart.create',
    );
    expect(
      trace.tools.find((tool) => tool.key === 'create:chart'),
    ).toMatchObject({
      detail: '客户订单金额',
      status: 'completed',
    });
  });
});
