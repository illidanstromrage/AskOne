import {
  AskingTaskStatus,
  AskingTaskType,
  ChartTaskStatus,
  RecommendedQuestionsTaskStatus,
  ThreadResponseAnswerStatus,
} from '@/apollo/client/graphql/__types__';
import {
  buildAskUpgradeSeedContext,
  buildAskRerunThreadResponseCache,
  buildAskCreateResponsePayload,
  canFetchThreadResponse,
  getThreadResponseIsFinished,
  shouldRefreshThreadForResponse,
  hasStructuredThreadResponseResult,
  getIsFinished,
  isConversationalThreadResponse,
  isReadyToThreadResponse,
  isRecommendedFinished,
  shouldAutoCreateThreadResponse,
} from './askExecutionChain';

describe('ask execution chain', () => {
  test('Ask payload carries question and existing task id', () => {
    expect(buildAskCreateResponsePayload('查营收', 'task-1')).toEqual({
      question: '查营收',
      taskId: 'task-1',
    });
  });

  test('Ask payload carries selected quick ask model when provided', () => {
    const payload = buildAskCreateResponsePayload('查营收', 'task-1', {
      id: 12,
      referenceName: 'orders',
      displayName: '订单',
    });

    expect(payload).toMatchObject({
      question: '查营收',
      taskId: 'task-1',
    });
    expect(JSON.parse((payload as any).mode)).toEqual({
      quickAsk: {
        selectedModel: {
          id: 12,
          referenceName: 'orders',
          displayName: '订单',
        },
      },
    });
  });

  test('recommended questions stop polling on empty, failed, finished and not-started states', () => {
    expect(isRecommendedFinished(undefined)).toBe(true);
    expect(isRecommendedFinished(RecommendedQuestionsTaskStatus.FAILED)).toBe(
      true,
    );
    expect(isRecommendedFinished(RecommendedQuestionsTaskStatus.FINISHED)).toBe(
      true,
    );
    expect(
      isRecommendedFinished(RecommendedQuestionsTaskStatus.NOT_STARTED),
    ).toBe(true);
    expect(
      isRecommendedFinished(RecommendedQuestionsTaskStatus.GENERATING),
    ).toBe(false);
  });

  test('Ask task status gates polling and response creation', () => {
    expect(getIsFinished(AskingTaskStatus.FINISHED)).toBe(true);
    expect(getIsFinished(AskingTaskStatus.SEARCHING)).toBe(false);
    expect(
      canFetchThreadResponse({ status: AskingTaskStatus.FAILED } as any),
    ).toBe(false);
    expect(
      canFetchThreadResponse({ status: AskingTaskStatus.SEARCHING } as any),
    ).toBe(true);
    expect(
      isReadyToThreadResponse({
        status: AskingTaskStatus.SEARCHING,
        type: AskingTaskType.TEXT_TO_SQL,
      } as any),
    ).toBe(false);
    expect(
      isReadyToThreadResponse({
        status: AskingTaskStatus.FINISHED,
        type: AskingTaskType.TEXT_TO_SQL,
        candidates: [{ sql: 'select 1' }],
      } as any),
    ).toBe(true);
  });

  test('auto response creation waits until the Ask task is ready', () => {
    expect(
      shouldAutoCreateThreadResponse({
        showResult: true,
        askingTask: {
          queryId: 'task-1',
          type: AskingTaskType.TEXT_TO_SQL,
          status: AskingTaskStatus.UNDERSTANDING,
        } as any,
      }),
    ).toBe(false);
    expect(
      shouldAutoCreateThreadResponse({
        showResult: true,
        askingTask: {
          queryId: 'task-1',
          type: AskingTaskType.TEXT_TO_SQL,
          status: AskingTaskStatus.SEARCHING,
        } as any,
      }),
    ).toBe(false);
    expect(
      shouldAutoCreateThreadResponse({
        showResult: true,
        askingTask: {
          queryId: 'task-1',
          type: AskingTaskType.TEXT_TO_SQL,
          status: AskingTaskStatus.FINISHED,
          candidates: [{ sql: 'select 1' }],
        } as any,
      }),
    ).toBe(true);
    expect(
      shouldAutoCreateThreadResponse({
        showResult: true,
        askingTask: {
          queryId: 'task-1',
          type: AskingTaskType.GENERAL,
          status: AskingTaskStatus.FINISHED,
        } as any,
        autoCreatedTaskId: 'task-1',
      }),
    ).toBe(false);
  });

  test('rerun cache state clears stale response artifacts immediately', () => {
    expect(
      buildAskRerunThreadResponseCache(
        {
          id: 1,
          threadId: 1,
          question: '查收入',
          sql: 'select * from orders',
          view: { id: 1, name: 'v', displayName: 'v', statement: 'select 1' },
          answerDetail: { status: ThreadResponseAnswerStatus.FINISHED },
          breakdownDetail: { status: AskingTaskStatus.FINISHED },
          chartDetail: { status: ChartTaskStatus.FINISHED },
          adjustment: { type: 'APPLY_SQL', payload: {} },
        } as any,
        {
          queryId: 'task-2',
          status: AskingTaskStatus.SEARCHING,
          type: AskingTaskType.TEXT_TO_SQL,
        } as any,
      ),
    ).toMatchObject({
      sql: null,
      view: null,
      answerDetail: null,
      breakdownDetail: null,
      chartDetail: null,
      adjustment: null,
      askingTask: {
        queryId: 'task-2',
        status: AskingTaskStatus.SEARCHING,
      },
    });
  });

  test('thread response is unfinished until text answer or chart tasks finish', () => {
    expect(getThreadResponseIsFinished(null)).toBe(false);
    expect(
      getThreadResponseIsFinished({
        id: 1,
        threadId: 1,
        question: '查收入',
        answerDetail: {
          status: ThreadResponseAnswerStatus.FETCHING_DATA,
        },
      } as any),
    ).toBe(false);
    expect(
      getThreadResponseIsFinished({
        id: 1,
        threadId: 1,
        question: '查收入',
        answerDetail: {
          status: ThreadResponseAnswerStatus.FINISHED,
          queryId: 'answer-1',
        },
        chartDetail: {
          status: ChartTaskStatus.GENERATING,
          queryId: 'chart-1',
        },
      } as any),
    ).toBe(false);
    expect(
      getThreadResponseIsFinished({
        id: 1,
        threadId: 1,
        question: '查收入',
        answerDetail: {
          status: ThreadResponseAnswerStatus.FINISHED,
          queryId: 'answer-1',
        },
        chartDetail: {
          status: ChartTaskStatus.FINISHED,
          queryId: 'chart-1',
        },
      } as any),
    ).toBe(true);
  });

  test('thread response is finished when its Ask task failed before SQL is available', () => {
    expect(
      getThreadResponseIsFinished({
        id: 1,
        threadId: 1,
        question: '查不存在的数据',
        sql: null,
        answerDetail: null,
        chartDetail: null,
        breakdownDetail: null,
        askingTask: {
          status: AskingTaskStatus.FAILED,
          type: AskingTaskType.TEXT_TO_SQL,
        },
      } as any),
    ).toBe(true);
  });

  test('thread response is finished when a general Ask task has completed with direct content', () => {
    expect(
      getThreadResponseIsFinished({
        id: 1,
        threadId: 1,
        question: '你好',
        answerDetail: null,
        chartDetail: null,
        breakdownDetail: null,
        askingTask: {
          status: AskingTaskStatus.FINISHED,
          type: AskingTaskType.GENERAL,
          sqlGenerationReasoning: '你好，我在。',
        },
      } as any),
    ).toBe(true);
  });

  test('Ask native artifacts finish ordinary Ask responses without legacy answer details', () => {
    const response = {
      id: 1,
      threadId: 1,
      question: 'financial_reports 这个吧',
      answerDetail: null,
      chartDetail: null,
      breakdownDetail: null,
      sql: null,
      view: null,
      askingTask: {
        status: AskingTaskStatus.FINISHED,
        type: AskingTaskType.TEXT_TO_SQL,
        askNative: {
          artifacts: {
            status: 'FINISHED',
            answer: '已查询 financial_reports。',
            sql: 'SELECT * FROM financial_reports LIMIT 10',
            sqlResult: {
              data: {
                records: [{ report_id: 1 }],
              },
            },
          },
        },
      },
    } as any;

    expect(hasStructuredThreadResponseResult(response)).toBe(true);
    expect(isConversationalThreadResponse(response)).toBe(false);
    expect(getThreadResponseIsFinished(response)).toBe(true);
  });

  test('pending empty thread responses are conversational and not structured', () => {
    const pending = {
      id: 1,
      threadId: 1,
      question: '我有哪些指标可以问',
      answerDetail: {},
      breakdownDetail: null,
      chartDetail: null,
      askingTask: null,
      sql: null,
      view: null,
    } as any;

    expect(hasStructuredThreadResponseResult(pending)).toBe(false);
    expect(isConversationalThreadResponse(pending)).toBe(true);
    expect(getThreadResponseIsFinished(pending)).toBe(false);
    expect(shouldRefreshThreadForResponse(pending)).toBe(true);
  });

  test('plain no-SQL answer details stay conversational without chart tabs', () => {
    const noSqlAnswer = {
      id: 1,
      threadId: 1,
      question: '聊天',
      answerDetail: {
        status: ThreadResponseAnswerStatus.FINISHED,
        content: '可以，咱们先聊。',
      },
      breakdownDetail: null,
      chartDetail: null,
      askingTask: null,
      sql: null,
      view: null,
    } as any;

    expect(hasStructuredThreadResponseResult(noSqlAnswer)).toBe(false);
    expect(isConversationalThreadResponse(noSqlAnswer)).toBe(true);
    expect(getThreadResponseIsFinished(noSqlAnswer)).toBe(true);
    expect(shouldRefreshThreadForResponse(noSqlAnswer)).toBe(false);
  });

  test('finished Ask native responses do not need thread-level refresh', () => {
    expect(
      shouldRefreshThreadForResponse({
        id: 1,
        threadId: 1,
        question: 'askdata_pg.stock_demo.sectors',
        answerDetail: null,
        breakdownDetail: null,
        chartDetail: null,
        sql: null,
        view: null,
        askingTask: {
          status: AskingTaskStatus.FINISHED,
          type: AskingTaskType.GENERAL,
          askNative: {
            artifacts: {
              status: 'FINISHED',
              answer: 'sectors 表包含 5 个字段。',
            },
          },
        },
      } as any),
    ).toBe(false);
  });

  test('builds rich fast Ask upgrade seed context from recent responses', () => {
    expect(
      buildAskUpgradeSeedContext({
        threadId: 9,
        threadTitle: '收入分析',
        responses: [
          {
            id: 11,
            threadId: 9,
            question: '查收入',
            sql: 'select revenue from orders',
            answerDetail: {
              status: ThreadResponseAnswerStatus.FINISHED,
              content: '收入为 100',
            },
            chartDetail: {
              status: ChartTaskStatus.FINISHED,
              chartType: 'BAR',
            },
            askingTask: {
              retrievedTables: ['orders'],
              sqlGenerationReasoning: '使用订单表汇总收入',
            },
          } as any,
        ],
      }),
    ).toMatchObject({
      schemaVersion: 2,
      source: 'fast_ask',
      sourceThreadId: 9,
      sourceThreadTitle: '收入分析',
      historyQuestions: ['查收入'],
      question: '查收入',
      sql: 'select revenue from orders',
      latestResponse: {
        responseId: 11,
        question: '查收入',
        sql: 'select revenue from orders',
        answerPreview: '收入为 100',
        retrievedTables: ['orders'],
      },
    });
  });

  test('keeps fast Ask seed context bounded to recent turns with compact previews', () => {
    const longText = '明细说明'.repeat(300);
    const context = buildAskUpgradeSeedContext({
      threadId: 77,
      threadTitle: '多人通用问数会话',
      responses: Array.from({ length: 10 }, (_, index) => ({
        id: index + 1,
        threadId: 77,
        question: `问题${index + 1}`,
        sql: `select ${index + 1}`,
        answerDetail: {
          status: ThreadResponseAnswerStatus.FINISHED,
          content: longText,
        },
        askingTask: {
          retrievedTables: [`table_${index + 1}`],
          sqlGenerationReasoning: longText,
        },
      })) as any,
    });

    expect(context.historyQuestions).toEqual([
      '问题3',
      '问题4',
      '问题5',
      '问题6',
      '问题7',
      '问题8',
      '问题9',
      '问题10',
    ]);
    expect(context.conversationTurns).toHaveLength(8);
    expect(context.conversationTurns[0].responseId).toBe(3);
    expect(context.latestResponse).toMatchObject({
      responseId: 10,
      question: '问题10',
      sql: 'select 10',
      retrievedTables: ['table_10'],
    });
    expect(context.latestResponse.answerPreview.length).toBeLessThanOrEqual(
      803,
    );
    expect(
      context.latestResponse.sqlGenerationReasoning.length,
    ).toBeLessThanOrEqual(1203);
  });
});
