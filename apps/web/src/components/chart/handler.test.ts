import { getChartSpecOptionValues } from './handler';

describe('chart handler', () => {
  test('returns multi-select axis values from folded metrics', () => {
    expect(
      getChartSpecOptionValues({
        status: 'FINISHED',
        chartType: 'MULTI_LINE',
        chartSchema: {
          mark: { type: 'line' },
          encoding: {
            x: { field: 'trade_date', type: 'temporal' },
            y: { field: 'Value', type: 'quantitative' },
            color: { field: 'Metric', type: 'nominal' },
          },
          transform: [
            {
              fold: ['open_price', 'close_price'],
              as: ['Metric', 'Value'],
            },
          ],
        },
      } as any),
    ).toMatchObject({
      chartType: 'MULTI_LINE',
      xAxis: ['trade_date'],
      yAxis: ['open_price', 'close_price'],
    });
  });
});
