import {
  buildAskLiteSqlPreviewArtifacts,
  buildAskLiteResultMessage,
  sanitizeAskLiteStructuredAnswer,
} from './askLiteResultMessage';

describe('Ask Lite result message', () => {
  test('maps a thread response with Ask native artifacts to an Ask+ result message', () => {
    const message = buildAskLiteResultMessage({
      id: 42,
      question: 'daily_prices 有几条数据',
      askingTask: {
        queryId: 'ask-native-1',
        askNative: {
          artifacts: {
            mode: 'askLite',
            status: 'FINISHED',
            answer: 'daily_prices 共有 24 条数据。',
            sql: 'SELECT COUNT(*) AS row_count FROM daily_prices;',
            sqlResult: {
              data: {
                records: [{ row_count: 24 }],
              },
            },
          },
        },
      },
    } as any);

    expect(message).toEqual({
      id: 'ask-lite-42',
      role: 'assistant',
      content: 'daily_prices 共有 24 条数据。',
      artifacts: {
        mode: 'askLite',
        status: 'FINISHED',
        answer: 'daily_prices 共有 24 条数据。',
        sql: 'SELECT COUNT(*) AS row_count FROM daily_prices;',
        sqlResult: {
          data: {
            records: [{ row_count: 24 }],
          },
        },
      },
    });
  });

  test('maps a running Ask native task to a pending Ask Lite message', () => {
    expect(
      buildAskLiteResultMessage({
        id: 43,
        question: 'hello',
        askingTask: { queryId: 'ask-native-2', status: 'UNDERSTANDING' },
      } as any),
    ).toEqual({
      id: 'ask-lite-43',
      role: 'assistant',
      content: '',
      artifacts: {
        mode: 'askLite',
        runtimeMode: 'native_goose_acp',
        status: 'UNDERSTANDING',
        question: 'hello',
        answer: '',
        sql: null,
        sqlResult: null,
        chartSchema: null,
        toolCalls: [],
        trace: {},
      },
    });
  });

  test('infers a result card schema for chartable Ask native records', () => {
    const message = buildAskLiteResultMessage({
      id: 47,
      question: '按日期看收入趋势',
      askingTask: {
        queryId: 'ask-native-chart',
        askNative: {
          artifacts: {
            mode: 'askLite',
            status: 'FINISHED',
            answer: '收入整体上涨。',
            sql: 'SELECT trade_date, revenue FROM t',
            sqlResult: {
              data: {
                records: [
                  { trade_date: '2026-05-06', revenue: 10 },
                  { trade_date: '2026-05-07', revenue: 14 },
                ],
              },
            },
          },
        },
      },
    } as any);

    expect(message?.artifacts.chartSchema).toMatchObject({
      mark: 'line',
      encoding: {
        x: { field: 'trade_date', type: 'temporal' },
        y: { field: 'revenue', type: 'quantitative' },
      },
    });
    expect(message?.artifacts.chartType).toBe('LINE');
  });

  test('does not force a chart schema for single-row Ask native records', () => {
    const message = buildAskLiteResultMessage({
      id: 48,
      question: '一共有多少条',
      askingTask: {
        queryId: 'ask-native-count',
        askNative: {
          artifacts: {
            mode: 'askLite',
            status: 'FINISHED',
            answer: '共有 24 条。',
            sql: 'SELECT COUNT(*) AS row_count FROM t',
            sqlResult: {
              data: {
                records: [{ row_count: 24 }],
              },
            },
          },
        },
      },
    } as any);

    expect(message?.artifacts.chartSchema).toBeUndefined();
    expect(message?.artifacts.chartType).toBeUndefined();
  });

  test('maps any running ordinary Ask task to an Ask Lite message without legacy fallback', () => {
    expect(
      buildAskLiteResultMessage({
        id: 44,
        question: 'hello',
        askingTask: {
          queryId: 'legacy-task-2',
          status: 'FINISHED',
          sqlGenerationReasoning: '你好，我可以帮你查数据。',
        },
      } as any),
    ).toEqual({
      id: 'ask-lite-44',
      role: 'assistant',
      content: '你好，我可以帮你查数据。',
      artifacts: {
        mode: 'askLite',
        runtimeMode: 'native_goose_acp',
        status: 'FINISHED',
        question: 'hello',
        answer: '你好，我可以帮你查数据。',
        sql: null,
        sqlResult: null,
        chartSchema: null,
        toolCalls: [],
        trace: {},
      },
    });
  });

  test('maps a failed ordinary Ask task to a visible failure message', () => {
    const message = buildAskLiteResultMessage({
      id: 46,
      question: '统计客户数量',
      askingTask: {
        queryId: 'ask-native-failed',
        status: 'FAILED',
        error: {
          message: '{"code":-32601,"message":"Method not found"}',
        },
      },
    } as any);

    expect(message?.content).toContain('通用问数暂时无法完成这个问题');
    expect(message?.content).toContain('统计客户数量');
    expect(message?.artifacts.status).toBe('FAILED');
    expect(message?.artifacts.error.message).toContain('Method not found');
  });

  test('returns null when a thread response has no ordinary Ask task or artifacts', () => {
    expect(
      buildAskLiteResultMessage({
        id: 45,
        question: 'hello',
      } as any),
    ).toBeNull();
  });

  test('removes duplicated SQL and markdown tables when structured artifacts exist', () => {
    const content = sanitizeAskLiteStructuredAnswer(
      [
        '前 10 条数据如下：',
        '',
        '| stock_name | trade_date | close_price |',
        '| --- | --- | --- |',
        '| Tesla Inc. | 2026-05-06 | 176.9 |',
        '',
        'SQL',
        '```sql',
        'SELECT stock_name, trade_date, close_price FROM daily_prices LIMIT 10',
        '```',
        '',
        '口径：日行情表关联股票基础信息，按交易日期升序取前 10 条。',
      ].join('\n'),
      {
        sql: 'SELECT stock_name, trade_date, close_price FROM daily_prices LIMIT 10',
        sqlResult: { data: { records: [{ stock_name: 'Tesla Inc.' }] } },
        chartSchema: { mark: 'bar' },
      },
    );

    expect(content).toBe(
      '口径：日行情表关联股票基础信息，按交易日期升序取前 10 条。',
    );
    expect(content).not.toContain('SELECT');
    expect(content).not.toContain('| stock_name |');
  });

  test('removes unfenced SQL sections with comments when structured artifacts exist', () => {
    const content = sanitizeAskLiteStructuredAnswer(
      [
        '第二名是 Microsoft Corporation。',
        '',
        'SQL:',
        '',
        '-- 第二名走势',
        'SELECT s.stock_name, s.ticker, dp.trade_date,',
        '       dp.open_price, dp.high_price, dp.low_price,',
        '       dp.close_price, dp.volume',
        'FROM askdata_pg_stock_demo_daily_prices dp',
        'JOIN askdata_pg_stock_demo_stocks s ON dp.stock_id = s.stock_id',
        'WHERE dp.stock_id = 2',
        'ORDER BY dp.trade_date ASC',
        'LIMIT 50',
        '',
        '口径：按净利润排名第二的股票拉取最近交易日走势。',
      ].join('\n'),
      {
        sql: 'SELECT s.stock_name FROM askdata_pg_stock_demo_daily_prices dp',
        sqlResult: { data: { records: [{ stock_name: 'Microsoft' }] } },
      },
    );

    expect(content).toBe(
      [
        '第二名是 Microsoft Corporation。',
        '',
        '口径：按净利润排名第二的股票拉取最近交易日走势。',
      ].join('\n'),
    );
    expect(content).not.toContain('SQL');
    expect(content).not.toContain('SELECT');
    expect(content).not.toContain('-- 第二名走势');
  });

  test('keeps ordinary text answers unchanged when no structured artifacts exist', () => {
    expect(
      sanitizeAskLiteStructuredAnswer('请补充要查询的指标或时间范围。', {
        sql: null,
        sqlResult: null,
        chartSchema: null,
      }),
    ).toBe('请补充要查询的指标或时间范围。');
  });

  test('rebuilds result card artifacts when ordinary Ask SQL is manually refreshed', () => {
    const artifacts = buildAskLiteSqlPreviewArtifacts({
      artifacts: {
        sql: 'select count(*) total_rows from stock_trades',
        chartSchema: { mark: 'bar', encoding: {} },
        chartType: 'BAR',
        savedView: { id: 1 },
      },
      sql: 'select trade_time, quantity from stock_trades limit 10',
      previewData: {
        records: [
          { trade_time: '2026-05-08T09:35:00', quantity: 100 },
          { trade_time: '2026-05-08T09:36:00', quantity: 120 },
        ],
      },
    });

    expect(artifacts).toMatchObject({
      sql: 'select trade_time, quantity from stock_trades limit 10',
      chartSchema: {
        mark: 'line',
        encoding: {
          x: { field: 'trade_time', type: 'temporal' },
          y: { field: 'quantity', type: 'quantitative' },
        },
      },
      chartType: 'LINE',
      sqlResult: {
        data: {
          rowCount: {
            returned: 2,
            total: 2,
          },
        },
      },
    });
    expect(artifacts.savedView).toBeUndefined();
  });
});
