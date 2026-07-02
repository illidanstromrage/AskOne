import {
  buildSqlPairCandidatePromotionArtifacts,
  isPromotableSqlPairCandidate,
  summarizeSqlPairCandidate,
} from './sqlPairCandidates';

const baseExecution = {
  id: 'aex_1',
  project_id: 23,
  thread_id: 11,
  thread_response_id: 45,
  executor_type: 'FAST_ASK',
  status: 'SUCCEEDED',
  input_context: JSON.stringify({
    question: '每个客户的订单数是多少',
  }),
  output_artifacts: JSON.stringify({
    sql: 'SELECT customer_id, COUNT(*) AS order_count FROM orders GROUP BY customer_id',
    sqlPersistence: {
      recommended: true,
      reason: 'successful_business_question',
    },
  }),
  created_at: '2026-05-28T00:00:00.000Z',
};

describe('sql pair candidates', () => {
  test('summarizes a promotable fast ask execution', () => {
    expect(summarizeSqlPairCandidate(baseExecution)).toMatchObject({
      id: 'aex_1',
      executionId: 'aex_1',
      projectId: 23,
      threadResponseId: 45,
      question: '每个客户的订单数是多少',
      status: 'candidate',
      recommended: true,
      reason: 'successful_business_question',
    });
    expect(isPromotableSqlPairCandidate(baseExecution)).toBe(true);
  });

  test('rejects already promoted or exploratory candidates', () => {
    expect(
      isPromotableSqlPairCandidate({
        ...baseExecution,
        output_artifacts: JSON.stringify({
          sql: 'SELECT * FROM orders LIMIT 10',
          sqlPersistence: {
            recommended: false,
            reason: 'exploratory_query',
          },
        }),
      }),
    ).toBe(false);

    expect(
      isPromotableSqlPairCandidate({
        ...baseExecution,
        output_artifacts: JSON.stringify({
          sql: 'SELECT customer_id, COUNT(*) AS order_count FROM orders GROUP BY customer_id',
          sqlPersistence: {
            recommended: true,
            promotedSqlPairId: 99,
          },
        }),
      }),
    ).toBe(false);
  });

  test('marks output artifacts as promoted', () => {
    expect(
      buildSqlPairCandidatePromotionArtifacts({
        outputArtifacts: { sqlPersistence: { recommended: true } },
        sqlPairId: 99,
        userEmail: 'admin@example.com',
        promotedAt: '2026-05-28T01:00:00.000Z',
      }),
    ).toEqual({
      sqlPersistence: {
        recommended: true,
        promotedSqlPairId: 99,
        promotedAt: '2026-05-28T01:00:00.000Z',
        promotedBy: 'admin@example.com',
      },
    });
  });
});
