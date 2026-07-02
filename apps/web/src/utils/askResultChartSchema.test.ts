import {
  inferDashboardChartType,
  inferResultCardSchema,
} from './askResultChartSchema';

describe('ask result chart schema inference', () => {
  test('uses a share metric as a pie result card when records describe composition', () => {
    const chartSchema = inferResultCardSchema([
      {
        broker: 'Goldman Sachs',
        turnover_amount: 10422980,
        trade_count: 4,
        turnover_pct: 41.8969,
      },
      {
        broker: 'Morgan Stanley',
        turnover_amount: 7090820,
        trade_count: 4,
        turnover_pct: 28.5027,
      },
      {
        broker: 'Interactive Brokers',
        turnover_amount: 6744900,
        trade_count: 3,
        turnover_pct: 27.1122,
      },
      {
        broker: 'Robinhood',
        turnover_amount: 380592,
        trade_count: 3,
        turnover_pct: 1.5299,
      },
      {
        broker: 'Charles Schwab',
        turnover_amount: 238410,
        trade_count: 2,
        turnover_pct: 0.9583,
      },
    ]);

    expect(chartSchema).toMatchObject({
      mark: 'arc',
      encoding: {
        theta: { field: 'turnover_pct', type: 'quantitative' },
        color: { field: 'broker', type: 'nominal' },
      },
    });
    expect(inferDashboardChartType(chartSchema)).toBe('PIE');
  });

  test('keeps ordinary dimension and metric results as bar cards', () => {
    const chartSchema = inferResultCardSchema([
      { region: 'East', revenue: 10 },
      { region: 'West', revenue: 15 },
    ]);

    expect(chartSchema).toMatchObject({
      mark: 'bar',
      encoding: {
        x: { field: 'region', type: 'nominal' },
        y: { field: 'revenue', type: 'quantitative' },
      },
    });
  });
});
