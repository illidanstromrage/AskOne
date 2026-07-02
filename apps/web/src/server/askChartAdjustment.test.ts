import {
  buildLocalChartAdjustmentDetail,
  shouldUseLocalChartAdjustment,
  splitChartAxisSelection,
} from './askChartAdjustment';

describe('ask chart adjustment', () => {
  test('parses comma-separated multi-axis selections', () => {
    expect(splitChartAxisSelection('trade_date, close_price')).toEqual([
      'trade_date',
      'close_price',
    ]);
    expect(
      shouldUseLocalChartAdjustment({ chartType: 'LINE', yAxis: 'a,b' }),
    ).toBe(true);
    expect(
      shouldUseLocalChartAdjustment({ chartType: 'LINE', yAxis: 'a' }),
    ).toBe(false);
  });

  test('builds a local fold chart for multiple selected metrics', () => {
    const detail = buildLocalChartAdjustmentDetail({
      chartDetail: {
        status: 'FINISHED',
        chartType: 'LINE',
        chartSchema: {
          data: { values: [] },
          mark: { type: 'line' },
          encoding: {
            x: { field: 'trade_date', type: 'temporal' },
            y: { field: 'close_price', type: 'quantitative' },
          },
        },
      },
      adjustment: {
        chartType: 'LINE',
        xAxis: 'trade_date',
        yAxis: 'open_price,close_price',
      },
    });

    expect(detail).toMatchObject({
      status: 'FINISHED',
      chartType: 'LINE',
      adjustment: true,
      chartSchema: {
        mark: { type: 'line' },
        transform: [
          {
            fold: ['open_price', 'close_price'],
            as: ['Metric', 'Value'],
          },
        ],
        encoding: {
          x: { field: 'trade_date', type: 'temporal' },
          y: { field: 'Value', type: 'quantitative' },
          color: { field: 'Metric', type: 'nominal' },
        },
      },
    });
  });
});
