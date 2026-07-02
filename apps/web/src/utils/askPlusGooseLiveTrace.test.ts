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
});
