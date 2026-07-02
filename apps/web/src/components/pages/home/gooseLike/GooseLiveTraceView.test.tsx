import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import GooseLiveTraceView from './GooseLiveTraceView';

describe('GooseLiveTraceView', () => {
  test('renders the shared Goose-style live trace for a running turn', () => {
    const markup = renderToStaticMarkup(
      <GooseLiveTraceView
        processing
        trace={{
          visible: true,
          question: '统计销售额',
          statusText: '模型正在组织回答',
          statusTimeText: '12:00:01',
          textPreview: '已查询数据，正在整理结论。',
          metrics: ['events 3', 'chunks 1', 'tools 1'],
          tools: [
            {
              key: 'tool-1',
              title: 'askdata.query',
              kind: 'tool',
              status: 'in_progress',
              statusLabel: 'running...',
              timeText: '12:00:00',
              detail: 'SELECT SUM(amount) FROM sales',
            },
          ],
          events: [
            {
              key: 'event-1',
              type: 'content',
              label: '正文生成',
              text: '已查询数据',
              status: 'in_progress',
              timeText: '12:00:01',
            },
          ],
        }}
      />,
    );

    expect(markup).toContain('❯');
    expect(markup).toContain('统计销售额');
    expect(markup).toContain('模型正在组织回答');
    expect(markup).toContain('◐');
    expect(markup).toContain('events 3');
    expect(markup).toContain('chunks 1');
    expect(markup).toContain('tools 1');
    expect(markup).toContain('askdata.query');
    expect(markup).toContain('正文生成');
  });

  test('renders a terminal trace without the running spinner', () => {
    const markup = renderToStaticMarkup(
      <GooseLiveTraceView
        processing={false}
        status="completed"
        trace={{
          visible: true,
          question: '统计销售额',
          statusText: '执行完成',
          statusTimeText: '',
          textPreview: '',
          metrics: ['events 4'],
          tools: [],
          events: [],
        }}
      />,
    );

    expect(markup).toContain('执行完成');
    expect(markup).toContain('events 4');
    expect(markup).not.toContain('◐');
  });
});
