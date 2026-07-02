import {
  buildAskLiteMessageViewModel,
  buildAskPlusMessageViewModel,
} from './askMessageViewModel';

describe('AskOne message view model', () => {
  test('normalizes Ask+ assistant messages into Goose-like view state', () => {
    const view = buildAskPlusMessageViewModel({
      id: 'apm_1',
      role: 'assistant',
      content: [
        '共有 24 条。',
        '',
        '```sql',
        'select count(*) from daily_prices',
        '```',
      ].join('\n'),
      artifacts: JSON.stringify({
        status: 'FINISHED',
        sql: 'select count(*) from daily_prices',
        sqlResult: { data: { records: [{ count: 24 }] } },
        trace: { runtimeKey: 'user-u1-project-23' },
      }),
      execution: { id: 'aex_1', traceId: 'trace_1' },
      storedArtifacts: [],
    });

    expect(view).toMatchObject({
      id: 'apm_1',
      mode: 'deepAnalysis',
      role: 'assistant',
      processing: false,
      resultTabsVisible: true,
      runtime: {
        runtimeKey: 'user-u1-project-23',
      },
    });
    expect(view.visibleContent).toBe('共有 24 条。');
    expect(view.visibleContent).not.toContain('select count');
    expect(view.statusChips).toEqual(
      expect.arrayContaining([
        { key: 'status', label: '完成', tone: 'success' },
        { key: 'sql', label: 'SQL', tone: 'default' },
        { key: 'data', label: '数据', tone: 'default' },
        { key: 'runtime', label: 'Runtime', tone: 'default' },
      ]),
    );
  });

  test('marks running Ask+ messages as processing', () => {
    expect(
      buildAskPlusMessageViewModel({
        id: 'apm_2',
        role: 'assistant',
        content: '正在分析...',
        artifacts: { status: 'RUNNING', processing: true },
      }),
    ).toMatchObject({
      processing: true,
      resultTabsVisible: false,
      statusChips: [{ key: 'status', label: '执行中', tone: 'active' }],
    });
  });

  test('summarizes artifacts, chart, and tool activity as compact chips', () => {
    const view = buildAskPlusMessageViewModel({
      id: 'apm_3',
      role: 'assistant',
      content: '已生成文件和结果卡片。',
      artifacts: {
        status: 'FINISHED',
        chartSchema: { type: 'bar' },
        artifacts: [{ id: 'art_1', filename: 'report.xlsx' }],
        toolCalls: [{ name: 'askdata.query' }, { name: 'askdata.python' }],
      },
      storedArtifacts: [{ id: 'stored_1', filename: 'plot.png' }],
    });

    expect(view.statusChips).toEqual(
      expect.arrayContaining([
        { key: 'chart', label: '结果卡片', tone: 'default' },
        { key: 'files', label: '产物 2', tone: 'default' },
        { key: 'tools', label: '工具 2', tone: 'default' },
      ]),
    );
  });

  test('normalizes ordinary Ask native artifacts through the same shape', () => {
    const view = buildAskLiteMessageViewModel({
      id: 42,
      question: 'daily_prices 有几条数据',
      askingTask: {
        askNative: {
          artifacts: {
            mode: 'askLite',
            status: 'FINISHED',
            answer: '共有 24 条。',
            sql: 'select count(*) from daily_prices',
            sqlResult: { data: { records: [{ count: 24 }] } },
          },
        },
      },
    } as any);

    expect(view).toMatchObject({
      id: 'ask-lite-42',
      mode: 'askLite',
      role: 'assistant',
      visibleContent: '共有 24 条。',
      resultTabsVisible: true,
    });
  });
});
