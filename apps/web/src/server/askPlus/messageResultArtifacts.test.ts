import { buildAskPlusSqlResultArtifacts } from './messageResultArtifacts';

describe('ask plus message result artifacts', () => {
  test('rebuilds a result card schema after adjusted SQL changes', () => {
    const result = buildAskPlusSqlResultArtifacts({
      artifacts: {
        sql: 'select count(*) total_rows from stock_trades',
        chartSchema: { mark: 'bar', encoding: {} },
        chartType: 'BAR',
        savedView: { id: 1 },
        pinnedDashboardItem: { id: 2 },
      },
      action: 'adjust-sql',
      sql: 'select trade_time, quantity from stock_trades limit 10',
      data: {
        records: [
          { trade_time: '2026-05-08T09:35:00', quantity: 100 },
          { trade_time: '2026-05-08T09:36:00', quantity: 120 },
        ],
      },
      userEmail: 'analyst@example.com',
      now: '2026-06-23T10:00:00.000Z',
    });

    expect(result.nextArtifacts).toMatchObject({
      sql: 'select trade_time, quantity from stock_trades limit 10',
      chartSchema: {
        mark: 'line',
        encoding: {
          x: { field: 'trade_time', type: 'temporal' },
          y: { field: 'quantity', type: 'quantitative' },
        },
      },
      chartType: 'LINE',
      sqlResultStatus: 'SUCCEEDED',
      adjustedSql: true,
    });
    expect(result.nextArtifacts.savedView).toBeUndefined();
    expect(result.nextArtifacts.pinnedDashboardItem).toBeUndefined();
    expect(result.outputArtifactPatch).toMatchObject({
      chartSchema: result.nextArtifacts.chartSchema,
      chartType: 'LINE',
    });
  });

  test('does not invent a result card when refreshed records are not chartable', () => {
    const result = buildAskPlusSqlResultArtifacts({
      artifacts: {
        sql: 'select status from jobs',
        chartSchema: { mark: 'bar', encoding: {} },
        chartType: 'BAR',
      },
      action: 'adjust-sql',
      sql: 'select status, note from jobs limit 10',
      data: {
        records: [
          { status: 'ok', note: 'first' },
          { status: 'pending', note: 'second' },
        ],
      },
      userEmail: 'analyst@example.com',
      now: '2026-06-23T10:00:00.000Z',
    });

    expect(result.nextArtifacts.chartSchema).toBeNull();
    expect(result.nextArtifacts.chartType).toBeNull();
    expect(result.outputArtifactPatch).toMatchObject({
      chartSchema: null,
      chartType: null,
    });
  });
});
