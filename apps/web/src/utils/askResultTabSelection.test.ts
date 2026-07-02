import {
  getDefaultResultTabKey,
  isExplicitChartResultRequest,
} from './askResultTabSelection';

describe('ask result tab selection', () => {
  test('opens the result card first for explicit chart requests', () => {
    expect(
      getDefaultResultTabKey({
        question: '各 broker（券商）成交占比饼图',
        visibleHasSqlResult: true,
        visibleHasSql: true,
        visibleHasChart: true,
      }),
    ).toBe('chart');
  });

  test('keeps ordinary query results on the data tab', () => {
    expect(
      getDefaultResultTabKey({
        question: '看下 stock_trades 这个表的数据',
        visibleHasSqlResult: true,
        visibleHasSql: true,
        visibleHasChart: true,
      }),
    ).toBe('data');
  });

  test('recognizes chart intent without table-specific words', () => {
    expect(isExplicitChartResultRequest('按部门做结构占比可视化')).toBe(true);
    expect(isExplicitChartResultRequest('把最近 30 天趋势画出来')).toBe(true);
    expect(isExplicitChartResultRequest('我有哪些数据可以用')).toBe(false);
  });
});
