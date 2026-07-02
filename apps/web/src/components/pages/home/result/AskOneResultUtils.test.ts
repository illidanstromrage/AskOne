import {
  askOneArtifactDataUrl,
  buildDefaultChartSchema,
  buildChartSchemaFromControls,
  collectAskOneArtifacts,
  formatSqlForDisplay,
  getChartControlsFromSchema,
  normalizeSqlText,
} from './AskOneResultUtils';

describe('ask one result utils', () => {
  test('collects inline and stored artifacts by stable id', () => {
    expect(
      collectAskOneArtifacts(
        {
          toolCalls: [
            {
              result: {
                data: {
                  artifacts: [
                    {
                      artifactId: 'a1',
                      filename: 'old.csv',
                      mimeType: 'text/csv',
                    },
                  ],
                },
              },
            },
          ],
        },
        [
          {
            artifactId: 'a1',
            filename: 'new.csv',
            downloadUrl: '/download/a1',
          },
          {
            id: 'a2',
            filename: 'chart.png',
          },
        ],
      ),
    ).toEqual([
      {
        artifactId: 'a1',
        filename: 'new.csv',
        mimeType: 'text/csv',
        downloadUrl: '/download/a1',
      },
      {
        id: 'a2',
        filename: 'chart.png',
      },
    ]);
  });

  test('collects registered top-level Ask+ artifacts when tool payloads are compacted', () => {
    expect(
      collectAskOneArtifacts({
        artifacts: [
          {
            id: 'art_docx',
            filename: '经营分析报告.docx',
            kind: 'docx',
            mimeType:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            downloadUrl: '/api/artifacts/art_docx',
          },
        ],
      }),
    ).toEqual([
      {
        id: 'art_docx',
        filename: '经营分析报告.docx',
        kind: 'docx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        downloadUrl: '/api/artifacts/art_docx',
      },
    ]);
  });

  test('normalizes SQL whitespace for executed SQL comparison', () => {
    expect(normalizeSqlText(' select  *\nfrom orders ')).toBe(
      'select * from orders',
    );
  });

  test('formats single-line SQL for readable display', () => {
    expect(
      formatSqlForDisplay(
        'select a, b, sum(c) from orders where status = 1 and dt >= current_date group by a, b order by sum(c) desc limit 10',
      ),
    ).toContain('\nFROM orders\nWHERE status = 1\n  AND dt');
  });

  test('builds a sensible default chart schema from records', () => {
    expect(
      buildDefaultChartSchema([
        { month: 'Jan', revenue: 10 },
        { month: 'Feb', revenue: 15 },
      ]),
    ).toMatchObject({
      mark: 'bar',
      encoding: {
        x: { field: 'month', type: 'nominal', sort: '-y' },
        y: { field: 'revenue', type: 'quantitative' },
      },
    });
  });

  test('builds a pie chart by default for composition share records', () => {
    expect(
      buildDefaultChartSchema([
        { broker: 'Goldman Sachs', turnover_amount: 10422980, pct: 41.8969 },
        { broker: 'Morgan Stanley', turnover_amount: 7090820, pct: 28.5027 },
        {
          broker: 'Interactive Brokers',
          turnover_amount: 6744900,
          pct: 27.1122,
        },
        { broker: 'Robinhood', turnover_amount: 380592, pct: 1.5299 },
        { broker: 'Charles Schwab', turnover_amount: 238410, pct: 0.9583 },
      ]),
    ).toMatchObject({
      mark: 'arc',
      encoding: {
        theta: { field: 'pct', type: 'quantitative' },
        color: { field: 'broker', type: 'nominal' },
      },
    });
  });

  test('uses first dimension and first measure when numeric columns appear before dates', () => {
    expect(
      buildDefaultChartSchema([
        {
          volume: 54800000,
          turnover: 10170880000,
          low_price: 184.8,
          trade_date: '2026-05-08',
          close_price: 185.6,
        },
        {
          volume: 60100000,
          turnover: 11193630000,
          low_price: 183.5,
          trade_date: '2026-05-07',
          close_price: 186.3,
        },
      ]),
    ).toMatchObject({
      mark: 'line',
      encoding: {
        x: {
          field: 'trade_date',
          type: 'temporal',
          timeUnit: 'yearmonthdate',
        },
        y: { field: 'volume', type: 'quantitative' },
      },
    });
  });

  test('treats identifier-like numeric fields as dimensions for defaults', () => {
    expect(
      buildDefaultChartSchema([
        { stock_id: 1, close_price: 185.6, volume: 54800000 },
        { stock_id: 2, close_price: 410.2, volume: 60100000 },
      ]),
    ).toMatchObject({
      mark: 'bar',
      encoding: {
        x: { field: 'stock_id', type: 'nominal' },
        y: { field: 'close_price', type: 'quantitative' },
      },
    });
  });

  test('reads chart controls from existing schema', () => {
    expect(
      getChartControlsFromSchema(
        {
          mark: 'arc',
          encoding: {
            theta: { field: 'revenue' },
            color: { field: 'region' },
          },
        },
        [{ region: 'East', revenue: 10 }],
      ),
    ).toEqual({
      chartType: 'arc',
      dimensionFields: ['region'],
      metricFields: ['revenue'],
      xField: 'region',
      yField: 'revenue',
      colorField: 'region',
    });
  });

  test('builds fold transform for multiple metrics', () => {
    expect(
      buildChartSchemaFromControls(
        {
          chartType: 'line',
          dimensionFields: ['trade_date'],
          metricFields: ['open_price', 'close_price'],
        },
        [
          { trade_date: '2026-01-01', open_price: 10, close_price: 12 },
          { trade_date: '2026-01-02', open_price: 11, close_price: 13 },
        ],
      ),
    ).toMatchObject({
      mark: 'line',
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
    });
  });

  test('formats date-only x axes at day granularity', () => {
    expect(
      buildChartSchemaFromControls(
        {
          chartType: 'line',
          dimensionFields: ['trade_date'],
          metricFields: ['low_price'],
        },
        [
          { trade_date: '2026-05-06', low_price: 181.9 },
          { trade_date: '2026-05-07', low_price: 183.5 },
          { trade_date: '2026-05-08', low_price: 184.8 },
        ],
      ),
    ).toMatchObject({
      encoding: {
        x: {
          field: 'trade_date',
          type: 'temporal',
          timeUnit: 'yearmonthdate',
          axis: {
            format: '%Y-%m-%d',
            tickMinStep: 86400000,
          },
        },
      },
    });
  });

  test('formats month-only x axes at month granularity', () => {
    expect(
      buildChartSchemaFromControls(
        {
          chartType: 'line',
          dimensionFields: ['trade_month'],
          metricFields: ['revenue'],
        },
        [
          { trade_month: '2026-04', revenue: 10 },
          { trade_month: '2026-05', revenue: 15 },
        ],
      ),
    ).toMatchObject({
      encoding: {
        x: {
          field: 'trade_month',
          type: 'temporal',
          timeUnit: 'yearmonth',
          axis: {
            format: '%Y-%m',
          },
        },
      },
    });
  });

  test('keeps datetime x axes at datetime granularity', () => {
    const schema = buildChartSchemaFromControls(
      {
        chartType: 'line',
        dimensionFields: ['trade_time'],
        metricFields: ['price'],
      },
      [
        { trade_time: '2026-05-08T09:30:00', price: 10 },
        { trade_time: '2026-05-08T10:30:00', price: 11 },
      ],
    );

    expect(schema).toMatchObject({
      encoding: {
        x: {
          field: 'trade_time',
          type: 'temporal',
          axis: {
            format: '%Y-%m-%d %H:%M',
          },
        },
      },
    });
    expect((schema as any)?.encoding?.x?.timeUnit).toBeUndefined();
  });

  test('builds inline artifact data urls', () => {
    expect(
      askOneArtifactDataUrl({
        mimeType: 'text/plain',
        contentBase64: 'aGVsbG8=',
      }),
    ).toBe('data:text/plain;base64,aGVsbG8=');
  });
});
