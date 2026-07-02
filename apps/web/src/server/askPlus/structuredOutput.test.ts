import { deriveStructuredOutputFromToolCalls } from './structuredOutput';

describe('ask plus structured output', () => {
  test('infers a generic result card schema from chartable query records', () => {
    const output = deriveStructuredOutputFromToolCalls([
      {
        name: 'askdata.query',
        arguments: {
          sql: 'select entity_code, revenue, net_profit from business_metrics limit 10',
        },
        result: {
          ok: true,
          data: {
            records: [
              {
                entity_code: 'A001',
                revenue: 90750000000,
                net_profit: 23640000000,
              },
              {
                entity_code: 'B002',
                revenue: 70120000000,
                net_profit: 25280000000,
              },
            ],
          },
        },
      },
    ]);

    expect(output.chartSchema).toMatchObject({
      mark: 'bar',
      encoding: {
        x: { field: 'entity_code', type: 'nominal' },
        y: { field: 'revenue', type: 'quantitative' },
      },
    });
    expect(output.chartType).toBe('BAR');
  });

  test('prefers a temporal axis for time series query records', () => {
    const output = deriveStructuredOutputFromToolCalls([
      {
        name: 'query',
        result: {
          ok: true,
          data: {
            records: [
              { trade_date: '2026-05-07', close_price: 186.3 },
              { trade_date: '2026-05-08', close_price: 185.6 },
            ],
          },
        },
      },
    ]);

    expect(output.chartSchema).toMatchObject({
      mark: 'line',
      encoding: {
        x: { field: 'trade_date', type: 'temporal' },
        y: { field: 'close_price', type: 'quantitative' },
      },
    });
    expect(output.chartType).toBe('LINE');
  });

  test('does not invent a result card when records are not chartable', () => {
    const output = deriveStructuredOutputFromToolCalls([
      {
        name: 'askdata.query',
        result: {
          ok: true,
          data: {
            records: [{ status: 'ok', note: 'no numeric metric' }],
          },
        },
      },
    ]);

    expect(output.chartSchema).toBeNull();
    expect(output.chartType).toBeNull();
  });
});
