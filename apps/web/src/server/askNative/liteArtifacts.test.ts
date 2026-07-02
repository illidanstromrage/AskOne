import { buildAskNativeLiteArtifacts } from './liteArtifacts';

describe('Ask native lite artifacts', () => {
  test('builds Ask+ compatible artifacts from a verified query tool call', () => {
    const artifacts = buildAskNativeLiteArtifacts({
      question: 'daily_prices 有几条数据',
      answer: 'daily_prices 共有 24 条数据。',
      toolCalls: [
        {
          id: 'tool-1',
          name: 'askdata.query',
          arguments: {
            sql: 'SELECT COUNT(*) AS row_count FROM daily_prices;',
          },
          result: {
            ok: true,
            data: {
              columns: [{ name: 'row_count', type: 'integer' }],
              records: [{ row_count: 24 }],
              rowCount: { total: 1, returned: 1 },
              executedSql: 'SELECT COUNT(*) AS row_count FROM daily_prices;',
            },
          },
        },
      ],
      trace: {
        runtimeMode: 'ask_native_goose_acp',
        runtimeKey: 'project-23',
      },
    });

    expect(artifacts.mode).toBe('askLite');
    expect(artifacts.status).toBe('FINISHED');
    expect(artifacts.answer).toBe('daily_prices 共有 24 条数据。');
    expect(artifacts.sql).toBe(
      'SELECT COUNT(*) AS row_count FROM daily_prices;',
    );
    expect(artifacts.sqlResult.data.records).toEqual([{ row_count: 24 }]);
    expect(artifacts.trace.runtimeMode).toBe('ask_native_goose_acp');
    expect(artifacts.toolCalls).toHaveLength(1);
  });

  test('falls back to SQL fenced in the visible answer when no query result exists', () => {
    const artifacts = buildAskNativeLiteArtifacts({
      question: 'daily_prices 有几条数据',
      answer:
        '```sql\nSELECT COUNT(*) AS total_records\nFROM askdata_pg.stock_demo.daily_prices;\n```',
      toolCalls: [],
    });

    expect(artifacts.sql).toBe(
      'SELECT COUNT(*) AS total_records\nFROM askdata_pg.stock_demo.daily_prices;',
    );
    expect(artifacts.sqlResult).toBeNull();
  });

  test('uses the question intent when building a pie result card', () => {
    const artifacts = buildAskNativeLiteArtifacts({
      question: '各渠道成交占比饼图',
      answer: '按渠道汇总成交占比。',
      toolCalls: [
        {
          name: 'askdata.query',
          result: {
            ok: true,
            data: {
              records: [
                { channel: 'A', amount: 100, amount_pct: 40 },
                { channel: 'B', amount: 80, amount_pct: 32 },
                { channel: 'C', amount: 70, amount_pct: 28 },
              ],
            },
          },
        },
      ],
    });

    expect(artifacts.chartSchema).toMatchObject({
      mark: 'arc',
      encoding: {
        theta: { field: 'amount_pct', type: 'quantitative' },
        color: { field: 'channel', type: 'nominal' },
      },
    });
    expect(artifacts.chartType).toBe('PIE');
  });
});
