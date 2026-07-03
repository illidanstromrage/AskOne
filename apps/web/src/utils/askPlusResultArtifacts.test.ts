import {
  buildPinnedDashboardItemArtifact,
  buildSavedSqlPairArtifact,
  buildSavedViewArtifact,
  buildAskPlusVisibleAssistantContent,
  clearAskPlusDashboardPinArtifact,
  clearAskPlusSqlDependentArtifacts,
  getAskPlusResultSavedState,
  hasAskPlusSqlChanged,
  mergeAskPlusResultArtifactPatch,
  normalizeAskPlusMessageItem,
} from './askPlusResultArtifacts';

describe('ask plus result artifacts', () => {
  test('normalizes message artifacts from JSON strings', () => {
    expect(
      normalizeAskPlusMessageItem({
        id: 'm1',
        artifacts: '{"sql":"select 1"}',
      }),
    ).toMatchObject({
      id: 'm1',
      artifacts: { sql: 'select 1' },
    });
  });

  test('promotes raw result card JSON from assistant content into artifacts', () => {
    const message = normalizeAskPlusMessageItem({
      id: 'm-card',
      role: 'assistant',
      content: [
        '结果组件：',
        JSON.stringify({
          type: 'result_card',
          chartType: 'line',
          title: '收入趋势',
          data: [
            { month: '2026-01', revenue: 10 },
            { month: '2026-02', revenue: 16 },
          ],
          xAxis: 'month',
          yAxis: 'revenue',
        }),
        '',
        '已生成趋势图。',
      ].join('\n'),
      artifacts: '{}',
    });

    expect(message.artifacts.sqlResult.data.records).toHaveLength(2);
    expect(message.artifacts.chartSchema).toMatchObject({
      mark: 'line',
      title: '收入趋势',
      encoding: {
        x: { field: 'month' },
        y: { field: 'revenue' },
      },
    });

    expect(buildAskPlusVisibleAssistantContent(message)).toBe('已生成趋势图。');
  });

  test('hydrates intelligent report artifacts into replayable sql/data/chart result state', () => {
    const message = normalizeAskPlusMessageItem({
      id: 'm-report',
      role: 'assistant',
      content: '已创建智能报表，可在 AskOne 或 Ask+ 中继续查看。',
      artifacts: {
        kind: 'intelligent_report',
        prompt: '按月份统计订单金额',
        sql: 'select month, amount from orders',
        previewData: {
          columns: [
            { name: 'month', type: 'STRING' },
            { name: 'amount', type: 'DOUBLE' },
          ],
          data: [['2026-01', 10]],
        },
        chartConfig: {
          chartType: 'line',
          chartTitle: '订单金额趋势',
        },
      },
    });

    expect(message.artifacts.sqlResult?.data?.records).toEqual([
      { month: '2026-01', amount: 10 },
    ]);
    expect(message.artifacts.chartSchema).toMatchObject({
      mark: 'line',
      title: '订单金额趋势',
    });
    expect(message.artifacts.chartType).toBe('LINE');
  });

  test('compares SQL semantically by whitespace', () => {
    expect(
      hasAskPlusSqlChanged('select  *\nfrom orders', 'select * from orders'),
    ).toBe(false);
    expect(
      hasAskPlusSqlChanged(
        'select * from orders',
        'select count(*) from orders',
      ),
    ).toBe(true);
  });

  test('clears chart and persisted states when SQL changes', () => {
    expect(
      clearAskPlusSqlDependentArtifacts({
        sql: 'select * from orders',
        chartSchema: { mark: 'bar' },
        chartType: 'BAR',
        chartAdjustedAt: 'old',
        savedSqlPair: { id: 1 },
        savedView: { id: 2 },
        pinnedDashboardItem: { id: 3 },
        sqlResult: { data: { records: [] } },
      }),
    ).toEqual({
      sql: 'select * from orders',
      sqlResult: { data: { records: [] } },
    });
  });

  test('clears only dashboard pin when chart is edited', () => {
    expect(
      clearAskPlusDashboardPinArtifact({
        savedSqlPair: { id: 1 },
        savedView: { id: 2 },
        pinnedDashboardItem: { id: 3 },
      }),
    ).toEqual({
      savedSqlPair: { id: 1 },
      savedView: { id: 2 },
    });
  });

  test('builds persisted result metadata patches', () => {
    const savedAt = '2026-05-28T00:00:00.000Z';
    expect(
      mergeAskPlusResultArtifactPatch(
        { sql: 'select 1' },
        buildSavedSqlPairArtifact({
          item: { id: 11 },
          question: '查收入',
          savedAt,
          savedBy: 'admin@example.com',
        }),
      ),
    ).toEqual({
      sql: 'select 1',
      savedSqlPair: {
        id: 11,
        question: '查收入',
        savedAt,
        savedBy: 'admin@example.com',
      },
    });
    expect(
      buildSavedViewArtifact({
        item: { id: 12, name: 'ask_plus_view' },
        displayName: '收入视图',
        savedAt,
      }),
    ).toMatchObject({ savedView: { id: 12, displayName: '收入视图' } });
    expect(
      buildPinnedDashboardItemArtifact({
        item: { id: 13, dashboardId: 5 },
        displayName: '收入图表',
        savedAt,
      }),
    ).toMatchObject({
      pinnedDashboardItem: { id: 13, dashboardId: 5, displayName: '收入图表' },
    });
  });

  test('reads saved-state flags from artifacts', () => {
    expect(
      getAskPlusResultSavedState({
        savedSqlPair: { id: 1 },
        savedView: { id: 2 },
        pinnedDashboardItem: { id: 3 },
      }),
    ).toEqual({
      sqlPairSaved: true,
      viewSaved: true,
      dashboardPinned: true,
    });
  });

  test('removes echoed SQL from visible assistant content when structured result artifacts exist', () => {
    const content = buildAskPlusVisibleAssistantContent({
      role: 'assistant',
      content: [
        '净利润排名第二的是 Microsoft Corporation。',
        '',
        'SQL:',
        '',
        '-- 第二名走势',
        'SELECT s.stock_name, s.ticker, dp.trade_date,',
        '       dp.close_price',
        'FROM askdata_pg_stock_demo_daily_prices dp',
        'JOIN askdata_pg_stock_demo_stocks s ON dp.stock_id = s.stock_id',
        'WHERE dp.stock_id = 2',
        'ORDER BY dp.trade_date ASC',
        'LIMIT 50',
        '',
        '口径：按净利润排序后取第二名，再拉取走势。',
      ].join('\n'),
      artifacts: {
        sql: 'SELECT s.stock_name FROM askdata_pg_stock_demo_daily_prices dp',
        sqlResult: { data: { records: [{ stock_name: 'Microsoft' }] } },
        chartSchema: { mark: 'line' },
      },
    });

    expect(content).toBe(
      [
        '净利润排名第二的是 Microsoft Corporation。',
        '',
        '口径：按净利润排序后取第二名，再拉取走势。',
      ].join('\n'),
    );
    expect(content).not.toContain('SQL');
    expect(content).not.toContain('SELECT');
    expect(content).not.toContain('-- 第二名走势');
  });
});
