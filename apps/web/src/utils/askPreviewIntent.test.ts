import {
  getDataPreviewIntent,
  hasAggregationSql,
  isDataPreviewIntent,
  readDataPreviewLimit,
} from './askPreviewIntent';

describe('data preview intent', () => {
  test('detects explicit table preview questions', () => {
    expect(
      isDataPreviewIntent({
        question: '查看 daily_prices 前 10 条数据',
        sql: 'select * from daily_prices limit 10',
      }),
    ).toBe(true);
  });

  test('detects deterministic select-star limit SQL', () => {
    expect(
      isDataPreviewIntent({
        question: '看看这个表',
        sql: 'SELECT * FROM stock_market.daily_prices LIMIT 20',
      }),
    ).toBe(true);
  });

  test('detects table-name plus this-data preview shorthand', () => {
    expect(
      isDataPreviewIntent({
        question: 'askdata_pg_stock_demo_stock_trades这个数据',
      }),
    ).toBe(true);

    expect(
      isDataPreviewIntent({
        question: 'askdata_pg.stock_demo.stock_trades 这个表',
      }),
    ).toBe(true);
  });

  test('keeps analysis questions on the normal answer and chart path', () => {
    expect(
      isDataPreviewIntent({
        question: '分析近 30 天成交额趋势',
        sql: 'select trade_date, sum(amount) amount from t group by trade_date limit 30',
      }),
    ).toBe(false);
  });

  test('keeps explicit count-only questions out of preview mode', () => {
    expect(
      isDataPreviewIntent({
        question: 'askdata_pg.stock_demo.stock_trades 一共有多少条数据',
      }),
    ).toBe(false);
  });

  test('detects aggregation SQL', () => {
    expect(
      hasAggregationSql(
        'select count(*) total_rows, min(trade_time) from stock_trades',
      ),
    ).toBe(true);
    expect(hasAggregationSql('select * from stock_trades limit 10')).toBe(
      false,
    );
  });

  test('returns a preview intent spec with configurable default limit', () => {
    expect(readDataPreviewLimit('看下 dw.orders 这个表', 25)).toBe(25);
    expect(readDataPreviewLimit('看下 dw.orders 前 7 条', 25)).toBe(7);

    expect(
      getDataPreviewIntent({
        question: 'dw.orders 这个表',
        defaultLimit: 25,
      }),
    ).toMatchObject({
      isPreview: true,
      limit: 25,
      explicitCountOnly: false,
    });
  });
});
