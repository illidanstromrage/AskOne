import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AnswerResult, { AskLiteLiveTrace } from './AnswerResult';
import { ThreadResponseAnswerStatus } from '@/apollo/client/graphql/__types__';

jest.mock('./store', () => ({
  __esModule: true,
  default: () => ({
    onOpenSaveAsViewModal: jest.fn(),
    onGenerateThreadRecommendedQuestions: jest.fn(),
    onGenerateTextBasedAnswer: jest.fn(),
    onGenerateChartAnswer: jest.fn(),
    onOpenSaveToKnowledgeModal: jest.fn(),
    onPreviewAskSql: jest.fn(),
    onCreateAskSqlPair: jest.fn(),
    onCreateAskView: jest.fn(),
    recommendedQuestions: null,
    showRecommendedQuestions: false,
    onSelectRecommendedQuestion: jest.fn(),
    preparation: {},
    executions: [],
  }),
}));

jest.mock('@/components/pages/home/RecommendedQuestions', () => ({
  __esModule: true,
  default: () => null,
  getRecommendedQuestionProps: () => ({ show: false, state: {} }),
}));

jest.mock('@/components/pages/home/promptThread/ViewBlock', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/components/pages/home/promptThread/ViewSQLTabContent', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/components/pages/home/promptThread/TextBasedAnswer', () => ({
  __esModule: true,
  default: () => null,
  getAnswerIsFinished: () => false,
}));

jest.mock('@/components/pages/home/promptThread/ChartAnswer', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/components/pages/home/preparation', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/components/editor/MarkdownBlock', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <div>{content}</div>,
}));

jest.mock('@/components/pages/home/result/ResultActionBar', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/components/pages/home/result/ResultExecutionAudit', () => ({
  __esModule: true,
  default: () => null,
  hasExecutionAudit: () => false,
}));

jest.mock('@/components/pages/home/result/ResultEvidencePanel', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/components/pages/home/result/ResultTabsShell', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock('@/components/pages/home/result/ResultTabTitle', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

jest.mock('@/components/pages/home/result/AskOneResultTabs', () => ({
  __esModule: true,
  default: ({ variant }: { variant?: string }) => (
    <div data-testid="ask-result-tabs" data-variant={variant || ''} />
  ),
}));

const renderAnswerResult = (threadResponse: any) =>
  renderToStaticMarkup(
    <AnswerResult
      motion={false}
      isLastThreadResponse
      isOpeningQuestion={false}
      onInitPreviewDone={jest.fn()}
      threadResponse={threadResponse}
    />,
  );

describe('AnswerResult thinking presentation', () => {
  test('renders empty conversational responses with a Goose-like execution row', () => {
    const markup = renderAnswerResult({
      id: 18,
      question: '继续',
      answerDetail: {
        status: ThreadResponseAnswerStatus.NOT_STARTED,
      },
      breakdownDetail: null,
      chartDetail: null,
      askingTask: null,
      sql: null,
      view: null,
    });

    expect(markup).toContain('问数助手');
    expect(markup).toContain('模型正在组织回答');
    expect(markup).not.toContain('thinking...');
    expect(markup).not.toContain('正在思考');
    expect(markup).toContain('data-role="user"');
    expect(markup).toContain('goose-like-user-message');
    expect(markup).toContain('data-role="assistant"');
    expect(markup).toContain('goose-like-assistant-message');
    expect(markup).toContain('data-ask-lite-assistant-message="true"');
    expect(markup).toContain('❯');
  });

  test('renders ordinary Ask result tabs with Goose visual variant', () => {
    const markup = renderAnswerResult({
      id: 19,
      question: '看下这个表的数据',
      askingTask: {
        status: 'FINISHED',
        queryId: 'ask-native-result',
        askNative: {
          artifacts: {
            status: 'FINISHED',
            answer: '返回前 2 行。',
            question: '看下这个表的数据',
            sql: 'SELECT trade_date, revenue FROM t LIMIT 2',
            sqlResult: {
              data: {
                records: [
                  { trade_date: '2026-05-06', revenue: 10 },
                  { trade_date: '2026-05-07', revenue: 14 },
                ],
              },
            },
            toolCalls: [],
            trace: {},
          },
        },
      },
      answerDetail: null,
      breakdownDetail: null,
      chartDetail: null,
      sql: null,
      view: null,
    });

    expect(markup).toContain('data-testid="ask-result-tabs"');
    expect(markup).toContain('data-variant="goose"');
  });

  test('renders successful ordinary Ask execution process from native trace', () => {
    const markup = renderAnswerResult({
      id: 20,
      question: '统计销售额',
      askingTask: {
        status: 'FINISHED',
        queryId: 'ask-native-trace',
        traceId: 'trace-20',
        askNative: {
          artifacts: {
            status: 'FINISHED',
            question: '统计销售额',
            answer: '销售额为 24。',
            sql: 'SELECT SUM(amount) AS amount FROM sales',
            sqlResult: {
              data: {
                records: [{ amount: 24 }],
              },
            },
            liveActivity: {
              currentActivity: '模型正在组织回答',
              eventCount: 4,
              textChunkCount: 2,
              visibleTextPreview: '已完成查询，正在整理结论。',
              recentEvents: [
                {
                  key: 'event-1',
                  type: 'content',
                  label: '正文生成',
                  text: '已完成查询',
                  occurredAt: '2026-06-28T12:00:00.000Z',
                },
              ],
            },
            toolCalls: [
              {
                id: 'tool-1',
                name: 'askdata.query',
                status: 'finished',
                arguments: { sql: 'SELECT SUM(amount) AS amount FROM sales' },
              },
            ],
            trace: {
              runtimeKey: 'ask-lite-runtime',
              gooseSessionId: 'goose-session-1',
            },
          },
        },
      },
      answerDetail: null,
      breakdownDetail: null,
      chartDetail: null,
      sql: null,
      view: null,
    });

    expect(markup).toContain('执行过程');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('events 4');
    expect(markup).toContain('chunks 2');
    expect(markup).toContain('tools 1');
    expect(markup).not.toContain('askdata.query');
    expect(markup).not.toContain('模型正在组织回答');
  });

  test('renders running ordinary Ask process as the inline Goose trace', () => {
    const markup = renderAnswerResult({
      id: 21,
      question: '统计销售额',
      askingTask: {
        status: 'RUNNING',
        queryId: 'ask-native-running',
        traceId: 'trace-21',
        askNative: {
          artifacts: {
            status: 'RUNNING',
            question: '统计销售额',
            answer: '',
            liveActivity: {
              currentActivity: '模型正在组织回答',
              eventCount: 3,
              textChunkCount: 1,
              visibleTextPreview: '已找到销售表，正在汇总销售额。',
              recentEvents: [
                {
                  key: 'event-running-1',
                  type: 'status',
                  label: '已接收任务',
                  occurredAt: '2026-06-28T12:00:00.000Z',
                },
              ],
            },
            toolCalls: [
              {
                id: 'tool-running-1',
                name: 'askdata.query',
                status: 'running',
                arguments: { sql: 'SELECT SUM(amount) AS amount FROM sales' },
              },
            ],
            trace: {
              runtimeKey: 'ask-lite-runtime',
              gooseSessionId: 'goose-session-1',
            },
          },
        },
      },
      answerDetail: null,
      breakdownDetail: null,
      chartDetail: null,
      sql: null,
      view: null,
    });

    expect(markup).toContain('❯');
    expect(markup).toContain('模型正在组织回答');
    expect(markup).toContain('已找到销售表，正在汇总销售额。');
    expect(markup).not.toContain('thinking...');
    expect(markup).toContain('events 3');
    expect(markup).toContain('chunks 1');
    expect(markup).toContain('askdata.query');
    expect(markup).not.toContain('aria-expanded="true"');
  });

  test('renders running ordinary Ask process even before live activity arrives', () => {
    const markup = renderAnswerResult({
      id: 22,
      question: '我在时一下啊',
      askingTask: {
        status: 'RUNNING',
        queryId: 'ask-native-starting',
        traceId: 'trace-22',
        askNative: null,
      },
      answerDetail: null,
      breakdownDetail: null,
      chartDetail: null,
      sql: null,
      view: null,
    });

    expect(markup).toContain('❯');
    expect(markup).toContain('我在时一下啊');
    expect(markup).toContain('模型正在组织回答');
    expect(markup).not.toContain('thinking...');
  });

  test('uses a static terminal status row in ordinary Ask trace details', () => {
    const markup = renderToStaticMarkup(
      <AskLiteLiveTrace
        processing={false}
        status="completed"
        trace={{
          visible: true,
          question: '统计销售额',
          statusText: '执行完成',
          statusTimeText: '',
          textPreview: '',
          metrics: [],
          events: [],
          tools: [],
        }}
      />,
    );

    expect(markup).toContain('执行完成');
    expect(markup).not.toContain('模型正在组织回答');
    expect(markup).not.toContain('◐');
  });
});
