import {
  buildAskExecutionActionArtifacts,
  buildFastAskExecutionOutputArtifacts,
  buildFastAskExecutionStages,
  getFastAskStatus,
  normalizeAskExecutionError,
} from './askExecution';

describe('ask execution audit', () => {
  test('builds stage audit for a successful fast Ask response', () => {
    const stages = buildFastAskExecutionStages({
      status: 'SUCCEEDED',
      threadResponse: {
        id: 1,
        question: '查收入',
        sql: 'select sum(revenue) from orders',
        answerDetail: {
          status: 'FINISHED',
          queryId: 'answer-1',
          content: '收入为 100',
          numRowsUsedInLLM: 1,
        },
        chartDetail: {
          status: 'FINISHED',
          queryId: 'chart-1',
          chartType: 'BAR',
        },
      },
      askingTask: {
        id: 'ask-1',
        type: 'TEXT_TO_SQL',
        detail: {
          status: 'FINISHED',
          rephrasedQuestion: '统计收入',
          retrievedTables: ['orders'],
        },
      },
      sqlPersistence: {
        recommended: true,
        reason: 'successful_business_question',
        isExploratory: false,
      },
      previewData: {
        status: 'SUCCEEDED',
        rowCount: 1,
        columnCount: 1,
        latencyMs: 12,
      },
    });

    expect(stages.map((stage) => [stage.key, stage.status])).toEqual([
      ['understand', 'SUCCEEDED'],
      ['sql', 'SUCCEEDED'],
      ['preview', 'SUCCEEDED'],
      ['answer', 'SUCCEEDED'],
      ['chart', 'SUCCEEDED'],
      ['knowledge', 'RECOMMENDED'],
    ]);
    expect(stages[2]).toMatchObject({
      key: 'preview',
      meta: { rowCount: 1, columnCount: 1, latencyMs: 12 },
    });
  });

  test('marks missing optional work as waiting or skipped', () => {
    const stages = buildFastAskExecutionStages({
      status: 'RUNNING',
      threadResponse: {
        id: 1,
        question: '查收入',
        sql: 'select sum(revenue) from orders',
      },
      askingTask: {
        id: 'ask-1',
        detail: {
          status: 'SEARCHING',
        },
      },
      sqlPersistence: {
        recommended: false,
        reason: 'execution_not_succeeded',
      },
    });

    expect(stages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'preview', status: 'READY' }),
        expect.objectContaining({ key: 'answer', status: 'PENDING' }),
        expect.objectContaining({ key: 'chart', status: 'SKIPPED' }),
        expect.objectContaining({ key: 'knowledge', status: 'SKIPPED' }),
      ]),
    );
  });

  test('marks a failed Ask task without SQL as failed instead of running', () => {
    expect(
      getFastAskStatus(
        {
          id: 1,
          question: '查不存在的数据',
          sql: null,
          answerDetail: null,
          chartDetail: null,
          breakdownDetail: null,
        },
        {
          detail: {
            status: 'FAILED',
            error: { shortMessage: '未找到匹配数据' },
          },
        },
      ),
    ).toBe('FAILED');
  });

  test('normalizes preview errors and keeps diagnostic metadata in stages', () => {
    const stages = buildFastAskExecutionStages({
      status: 'SUCCEEDED',
      threadResponse: {
        id: 1,
        question: '查收入',
        sql: 'select sum(revenue) from orders',
      },
      previewData: {
        status: 'FAILED',
        limit: 50,
        latencyMs: 120,
        error: {
          message: 'Request failed with status code 405',
          extensions: {
            code: 'IBIS_SERVER_ERROR',
            shortMessage: '数据连接错误',
            other: {
              correlationId: 'cor-1',
              processTime: '15ms',
            },
          },
          response: {
            status: 405,
            headers: {},
          },
        },
      },
    });

    const previewStage = stages.find((stage) => stage.key === 'preview');
    expect(previewStage).toMatchObject({
      status: 'FAILED',
      error: '数据连接错误',
      meta: {
        limit: 50,
        latencyMs: 120,
        errorCode: 'IBIS_SERVER_ERROR',
        httpStatus: 405,
        correlationId: 'cor-1',
        processTime: '15ms',
      },
    });
  });

  test('normalizes axios-like errors without storing circular fields', () => {
    const normalized = normalizeAskExecutionError({
      message: 'Request failed with status code 500',
      code: 'ERR_BAD_RESPONSE',
      config: {
        url: 'http://core-api:8000/v1/query/preview',
        method: 'post',
      },
      response: {
        status: 500,
        data: {
          detail: 'SQL execution failed',
        },
        headers: {
          'x-correlation-id': 'cor-2',
          'x-process-time': '31ms',
        },
      },
    });

    expect(normalized).toEqual({
      code: 'ERR_BAD_RESPONSE',
      message: 'SQL execution failed',
      httpStatus: 500,
      correlationId: 'cor-2',
      processTime: '31ms',
      url: 'http://core-api:8000/v1/query/preview',
      method: 'POST',
    });
  });

  test('keeps the latest action audit entries with compact metadata', () => {
    const previousActions = Array.from({ length: 101 }, (_, index) => ({
      action: `old_${index}`,
      occurredAt: `2026-01-01T00:00:${String(index).padStart(2, '0')}Z`,
    }));

    const artifacts = buildAskExecutionActionArtifacts(
      {
        answerStatus: 'FINISHED',
        actionAudit: previousActions,
      },
      {
        action: 'save_to_knowledge',
        status: 'success',
        actorEmail: 'admin@local.askone',
        resourceType: 'sql_pair',
        resourceId: 42,
        metadata: {
          source: 'graphql_create_sql_pair',
        },
        occurredAt: '2026-05-28T10:38:00.000Z',
      },
    );

    expect(artifacts.answerStatus).toBe('FINISHED');
    expect(artifacts.actionAudit).toHaveLength(100);
    expect(artifacts.actionAudit[0].action).toBe('old_2');
    expect(
      artifacts.actionAudit[artifacts.actionAudit.length - 1],
    ).toMatchObject({
      action: 'save_to_knowledge',
      status: 'success',
      actorEmail: 'admin@local.askone',
      resourceType: 'sql_pair',
      resourceId: '42',
      occurredAt: '2026-05-28T10:38:00.000Z',
      metadata: {
        source: 'graphql_create_sql_pair',
      },
    });
    expect(artifacts.actionSummary).toMatchObject({
      total: 100,
      latestAction: 'save_to_knowledge',
      latestStatus: 'success',
    });
  });

  test('includes quick ask audit metadata in fast ask output artifacts', () => {
    const artifacts = buildFastAskExecutionOutputArtifacts({
      previousOutputArtifacts: {
        previewData: { status: 'SUCCEEDED', rowCount: 2 },
      },
      threadResponse: {
        id: 1,
        question: '查订单',
        sql: 'select * from orders',
        answerDetail: { status: 'FINISHED' },
      },
      askingTask: {
        detail: {
          retrievedTables: ['orders'],
          sqlGenerationReasoning: '使用订单模型',
          quickAsk: {
            scoped: true,
            modelCount: 2,
            tables: ['orders'],
          },
        },
      },
      status: 'SUCCEEDED',
    });

    expect(artifacts.quickAsk).toEqual({
      scoped: true,
      modelCount: 2,
      tables: ['orders'],
    });
    expect(artifacts.retrievedTables).toEqual(['orders']);
    expect(artifacts.stages.map((stage) => stage.key)).toContain('sql');
  });
});
