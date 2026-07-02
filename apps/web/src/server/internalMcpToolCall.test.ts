import {
  assertSqlReferencesKnownModels,
  extractSqlTableReferences,
} from '@/pages/api/internal/mcp/tools/call';

describe('internal MCP query SQL model guard', () => {
  const models = [
    {
      displayName: '股票日行情',
      referenceName: 'daily_prices',
      sourceTableName: 'askdata_pg.stock_demo.daily_prices',
    },
  ];
  const manifest = {
    models: [{ name: 'daily_prices' }],
  };

  test('extracts project table references from select joins', () => {
    expect(
      extractSqlTableReferences(
        'SELECT t.stock_code FROM stock_trade_data t JOIN stock_info s ON t.stock_code = s.stock_code',
      ),
    ).toEqual(['stock_trade_data', 'stock_info']);
  });

  test('allows known semantic model references and cte aliases', () => {
    expect(() =>
      assertSqlReferencesKnownModels({
        sql: 'WITH latest AS (SELECT * FROM daily_prices LIMIT 10) SELECT * FROM latest',
        models,
        manifest,
      }),
    ).not.toThrow();
  });

  test('blocks guessed tables before the query reaches the datasource', () => {
    expect(() =>
      assertSqlReferencesKnownModels({
        sql: 'SELECT * FROM stock_trade_data t JOIN stock_info s ON t.stock_code = s.stock_code',
        models,
        manifest,
      }),
    ).toThrow(
      'SQL 引用了当前项目 metadata 未确认的数据模型或表：stock_trade_data、stock_info',
    );
  });
});
