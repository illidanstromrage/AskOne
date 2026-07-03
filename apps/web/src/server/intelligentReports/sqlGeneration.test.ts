import { extractSqlGenerationResult } from './sqlGeneration';

describe('intelligent report SQL generation', () => {
  test('extracts SQL from a JSON response', () => {
    expect(
      extractSqlGenerationResult(
        '{"sql":"select count(*) as order_count from orders","notes":"按订单计数"}',
      ),
    ).toEqual({
      sql: 'select count(*) as order_count from orders',
      notes: '按订单计数',
    });
  });

  test('extracts SQL from fenced JSON', () => {
    expect(
      extractSqlGenerationResult(
        '```json\n{"sql":"with x as (select * from orders) select * from x"}\n```',
      ).sql,
    ).toBe('with x as (select * from orders) select * from x');
  });

  test('rejects model output without SQL', () => {
    expect(() => extractSqlGenerationResult('{"notes":"no sql"}')).toThrow(
      '没有返回 SQL',
    );
  });
});
