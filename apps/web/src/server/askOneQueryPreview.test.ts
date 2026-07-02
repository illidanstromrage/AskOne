import {
  buildCountSql,
  buildQueryRowCount,
  detectTrailingSqlLimit,
  readCountValue,
  resolveQueryPreviewLimit,
  stripTrailingSqlLimit,
} from './askOneQueryPreview';

describe('askOne query preview limit', () => {
  test('keeps preview page size separate from result totals', () => {
    expect(
      resolveQueryPreviewLimit(undefined, {
        defaultLimit: 50,
        maxLimit: 500,
      }),
    ).toMatchObject({
      requestedLimit: 50,
      appliedLimit: 50,
      defaultLimit: 50,
      maxLimit: 500,
      capped: false,
    });
  });

  test('caps very large previews with explicit metadata', () => {
    expect(
      resolveQueryPreviewLimit(5000, {
        defaultLimit: 50,
        maxLimit: 500,
      }),
    ).toMatchObject({
      requestedLimit: 5000,
      appliedLimit: 500,
      capped: true,
    });
  });

  test('detects explicit trailing SQL limits without treating them as totals', () => {
    expect(detectTrailingSqlLimit('select * from customers limit 50')).toBe(50);
    expect(
      detectTrailingSqlLimit('select * from customers limit 50 offset 10;'),
    ).toBe(50);
    expect(detectTrailingSqlLimit('select * from customers')).toBeUndefined();
  });

  test('builds count SQL from the unbounded form of a select', () => {
    expect(
      stripTrailingSqlLimit('select * from customers order by id limit 50;'),
    ).toBe('select * from customers order by id');
    expect(buildCountSql('select * from customers limit 50')).toBe(
      'SELECT COUNT(*) AS total_rows FROM (select * from customers) AS askone_count_source',
    );
  });

  test('reads count values from common count result aliases', () => {
    expect(readCountValue({ total_rows: '218' })).toBe(218);
    expect(readCountValue({ count: 99 })).toBe(99);
  });

  test('builds row count metadata for preview pages', () => {
    const limit = resolveQueryPreviewLimit(undefined, {
      defaultLimit: 50,
      maxLimit: 500,
    });

    expect(
      buildQueryRowCount({
        returnedRows: 50,
        totalRows: 218,
        limit,
        sql: 'select * from customers limit 50',
      }),
    ).toMatchObject({
      returned: 50,
      total: 218,
      hasMore: true,
      appliedLimit: 50,
      sqlLimit: 50,
      scope: 'result_page',
    });
  });
});
