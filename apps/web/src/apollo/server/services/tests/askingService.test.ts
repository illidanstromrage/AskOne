import {
  buildFinishedGeneralAnswerDetail,
  buildLocalGeneralAnswerDetail,
  constructCteSql,
  filterAskHistoryResponses,
  mergeAskTaskDetailsIntoHistoryResponses,
  ThreadResponseAnswerStatus,
} from '../askingService';
import { AskResultStatus, AskResultType } from '@server/models/adaptor';

jest.mock('../../backgrounds', () => {
  const Tracker = class {
    addTask() {}
    isExist() {
      return false;
    }
    getTasks() {
      return {};
    }
  };
  return {
    AdjustmentBackgroundTaskTracker: Tracker,
    ChartAdjustmentBackgroundTracker: Tracker,
    ChartBackgroundTracker: Tracker,
    ThreadRecommendQuestionBackgroundTracker: Tracker,
  };
});

jest.mock('../../backgrounds/textBasedAnswerBackgroundTracker', () => ({
  TextBasedAnswerBackgroundTracker: class {
    addTask() {}
    getTasks() {
      return {};
    }
  },
}));

describe('AskingService', () => {
  describe('utility: buildFinishedGeneralAnswerDetail', () => {
    test('normalizes local GENERAL answer content for immediate thread response writes', () => {
      expect(
        buildLocalGeneralAnswerDetail(
          '当前通用问数可以围绕这些范围提问：\n- orders',
        ),
      ).toMatchObject({
        status: 'FINISHED',
        content: '当前通用问数可以围绕这些范围提问： - orders',
        numRowsUsedInLLM: 0,
      });
    });

    test('returns undefined for blank local GENERAL answer content', () => {
      expect(buildLocalGeneralAnswerDetail('   ')).toBeUndefined();
    });

    test('persists finished GENERAL task content as thread answer detail', () => {
      expect(
        buildFinishedGeneralAnswerDetail({
          taskId: 1,
          queryId: 'local-general',
          question: '我可以问什么指标',
          type: AskResultType.GENERAL,
          status: AskResultStatus.FINISHED,
          response: [],
          error: null,
          sqlGenerationReasoning:
            '当前通用问数可以围绕这些范围提问：\n- orders',
        } as any),
      ).toMatchObject({
        status: 'FINISHED',
        content: '当前通用问数可以围绕这些范围提问： - orders',
        numRowsUsedInLLM: 0,
      });
    });

    test('does not turn SQL-producing results into conversational answer detail', () => {
      expect(
        buildFinishedGeneralAnswerDetail({
          taskId: 2,
          queryId: 'sql-task',
          question: '最近一天成交量',
          type: AskResultType.TEXT_TO_SQL,
          status: AskResultStatus.FINISHED,
          response: [{ sql: 'select sum(volume) from prices' }],
          error: null,
          sqlGenerationReasoning: '生成 SQL',
        } as any),
      ).toBeUndefined();
    });
  });

  describe('utility: constructCteSql', () => {
    test('oneline sql', () => {
      const sql = 'SELECT * FROM test';
      const steps = [{ sql, summary: 'test', cteName: '' }];
      const result = constructCteSql(steps);
      expect(result).toBe(`-- test\nSELECT * FROM test`);
    });

    test('2 steps of sql', () => {
      const steps = [
        {
          sql: 'SELECT * FROM test',
          summary: 'test1 summary',
          cteName: 'test1',
        },
        { sql: 'SELECT * FROM test2', summary: 'test2', cteName: '' },
      ];
      const result = constructCteSql(steps);
      expect(result).toBe(
        `WITH test1 AS\n-- test1 summary\n(SELECT * FROM test)\n-- test2\nSELECT * FROM test2`,
      );
    });

    test('3 steps of sql', () => {
      const steps = [
        {
          sql: 'SELECT * FROM test',
          summary: 'test1 summary',
          cteName: 'test1',
        },
        {
          sql: 'SELECT * FROM test2',
          summary: 'test2 summary',
          cteName: 'test2',
        },
        { sql: 'SELECT * FROM test3', summary: 'test3', cteName: '' },
      ];
      const result = constructCteSql(steps);
      expect(result).toBe(
        `WITH test1 AS\n-- test1 summary\n(SELECT * FROM test),` +
          `test2 AS\n-- test2 summary\n(SELECT * FROM test2)\n-- test3\nSELECT * FROM test3`,
      );
    });

    test('2 steps of sql with stepIndex=0', () => {
      const steps = [
        {
          sql: 'SELECT * FROM test',
          summary: 'test1 summary',
          cteName: 'test1',
        },
        { sql: 'SELECT * FROM test2', summary: 'test2', cteName: '' },
      ];
      const result = constructCteSql(steps, 0);
      expect(result).toBe(`-- test1 summary\nSELECT * FROM test`);
    });

    test('2 steps of sql with stepIndex=1', () => {
      const steps = [
        {
          sql: 'SELECT * FROM test',
          summary: 'test1 summary',
          cteName: 'test1',
        },
        { sql: 'SELECT * FROM test2', summary: 'test2', cteName: '' },
      ];
      const result = constructCteSql(steps, 1);
      expect(result).toBe(
        `WITH test1 AS\n-- test1 summary\n(SELECT * FROM test)\n-- test2\nSELECT * FROM test2`,
      );
    });

    test('3 steps of sql with stepIndex=1', () => {
      const steps = [
        {
          sql: 'SELECT * FROM test',
          summary: 'test1 summary',
          cteName: 'test1',
        },
        {
          sql: 'SELECT * FROM test2',
          summary: 'test2 summary',
          cteName: 'test2',
        },
        { sql: 'SELECT * FROM test3', summary: 'test3', cteName: '' },
      ];
      const result = constructCteSql(steps, 1);
      expect(result).toBe(
        `WITH test1 AS\n-- test1 summary\n(SELECT * FROM test)` +
          `\n-- test2 summary\nSELECT * FROM test2`,
      );
    });
  });

  describe('utility: filterAskHistoryResponses', () => {
    test('keeps only completed output-bearing turns and excludes the active response', () => {
      const responses = [
        {
          id: 1,
          question: '上一轮统计',
          sql: 'select count(*) from orders',
          answerDetail: null,
        },
        {
          id: 2,
          question: '上一轮澄清',
          sql: null,
          answerDetail: {
            status: ThreadResponseAnswerStatus.FINISHED,
            content: '请确认要看哪张表。',
          },
        },
        {
          id: 3,
          question: '当前问题',
          sql: null,
          answerDetail: null,
        },
        {
          id: 4,
          question: '另一个未完成回答',
          sql: null,
          answerDetail: {
            status: ThreadResponseAnswerStatus.STREAMING,
            content: '正在生成',
          },
        },
      ];

      expect(
        filterAskHistoryResponses(responses as any, {
          excludeThreadResponseId: 3,
        }).map((response) => response.id),
      ).toEqual([2, 1]);
    });

    test('recovers prior assistant answers from asking task details for context', () => {
      const responses = mergeAskTaskDetailsIntoHistoryResponses(
        [
          {
            id: 10,
            question: '财务报告这个吧',
            askingTaskId: 88,
            sql: null,
            answerDetail: null,
          },
        ] as any,
        new Map([
          [
            88,
            {
              type: AskResultType.GENERAL,
              status: AskResultStatus.FINISHED,
              response: [],
              error: null,
              askNative: {
                artifacts: {
                  answer: '好的，已确认使用财务报告（financial_reports）表。',
                },
              },
            },
          ],
        ]),
      );

      expect(
        filterAskHistoryResponses(responses as any).map((response) => ({
          id: response.id,
          answer: response.answerDetail?.content,
        })),
      ).toEqual([
        {
          id: 10,
          answer: '好的，已确认使用财务报告（financial_reports）表。',
        },
      ]);
    });
  });
});
