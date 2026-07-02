import { isExploratorySql, recommendSqlPersistence } from './sqlKnowledge';

describe('sql knowledge persistence heuristics', () => {
  describe('isExploratorySql', () => {
    test('treats a bare select as exploratory', () => {
      expect(isExploratorySql('SELECT * FROM orders LIMIT 20')).toBe(true);
    });

    test('ignores analytical words inside quoted strings and comments', () => {
      expect(
        isExploratorySql(`
          -- where count sum
          SELECT 'where count(*)' AS note, id FROM orders
        `),
      ).toBe(true);
    });

    test('does not treat filtered, grouped, cte, aggregate, or multi statements as exploratory', () => {
      expect(isExploratorySql('SELECT * FROM orders WHERE status = 1')).toBe(
        false,
      );
      expect(
        isExploratorySql('SELECT customer_id FROM orders GROUP BY customer_id'),
      ).toBe(false);
      expect(
        isExploratorySql(
          'WITH recent AS (SELECT * FROM orders) SELECT * FROM recent',
        ),
      ).toBe(false);
      expect(isExploratorySql('SELECT COUNT(*) FROM orders')).toBe(false);
      expect(
        isExploratorySql('SELECT * FROM orders; SELECT * FROM users'),
      ).toBe(false);
    });

    test('checks top-level clauses without descending into subqueries', () => {
      expect(
        isExploratorySql(
          'SELECT * FROM (SELECT * FROM orders WHERE status = 1) AS filtered_orders',
        ),
      ).toBe(true);
    });
  });

  describe('recommendSqlPersistence', () => {
    test('recommends storing successful analytical questions', () => {
      expect(
        recommendSqlPersistence({
          status: 'SUCCEEDED',
          question: '每个客户的订单数是多少',
          sql: 'SELECT customer_id, COUNT(*) AS order_count FROM orders GROUP BY customer_id',
        }),
      ).toMatchObject({
        recommended: true,
        reason: 'successful_business_question',
        isExploratory: false,
      });
    });

    test('skips exploratory and failed executions', () => {
      expect(
        recommendSqlPersistence({
          status: 'SUCCEEDED',
          question: '看一下订单表',
          sql: 'SELECT * FROM orders LIMIT 10',
        }),
      ).toMatchObject({
        recommended: false,
        reason: 'exploratory_query',
        isExploratory: true,
      });

      expect(
        recommendSqlPersistence({
          status: 'FAILED',
          question: '每个客户的订单数是多少',
          sql: 'SELECT customer_id, COUNT(*) FROM orders GROUP BY customer_id',
        }),
      ).toMatchObject({
        recommended: false,
        reason: 'execution_not_succeeded',
      });
    });

    test('requires both natural language question and sql', () => {
      expect(
        recommendSqlPersistence({
          status: 'SUCCEEDED',
          question: '',
          sql: 'SELECT COUNT(*) FROM orders',
        }),
      ).toMatchObject({
        recommended: false,
        reason: 'missing_natural_language_question',
      });

      expect(
        recommendSqlPersistence({
          status: 'SUCCEEDED',
          question: '订单数是多少',
          sql: '',
        }),
      ).toMatchObject({
        recommended: false,
        reason: 'missing_sql',
      });
    });
  });
});
