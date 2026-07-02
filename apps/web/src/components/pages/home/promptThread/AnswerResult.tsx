import { useEffect, useMemo, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { isEmpty, debounce } from 'lodash';
import { Collapse, Typography, Tabs, Tag, Tooltip } from 'antd';
import styled from 'styled-components';
import CheckCircleFilled from '@ant-design/icons/CheckCircleFilled';
import CodeFilled from '@ant-design/icons/CodeFilled';
import PieChartFilled from '@ant-design/icons/PieChartFilled';
import ShareAltOutlined from '@ant-design/icons/ShareAltOutlined';
import AuditOutlined from '@ant-design/icons/AuditOutlined';
import { RobotSVG } from '@/utils/svgs';
import { ANSWER_TAB_KEYS } from '@/utils/enum';
import { canGenerateAnswer } from '@/hooks/useAskPrompt';
import usePromptThreadStore from './store';
import { RecommendedQuestionsProps } from '@/components/pages/home/promptThread';
import RecommendedQuestions, {
  getRecommendedQuestionProps,
} from '@/components/pages/home/RecommendedQuestions';
import ViewBlock from '@/components/pages/home/promptThread/ViewBlock';
import ViewSQLTabContent from '@/components/pages/home/promptThread/ViewSQLTabContent';
import TextBasedAnswer, {
  getAnswerIsFinished,
} from '@/components/pages/home/promptThread/TextBasedAnswer';
import ChartAnswer from '@/components/pages/home/promptThread/ChartAnswer';
import Preparation from '@/components/pages/home/preparation';
import MarkdownBlock from '@/components/editor/MarkdownBlock';
import ResultActionBar from '@/components/pages/home/result/ResultActionBar';
import { hasExecutionAudit } from '@/components/pages/home/result/ResultExecutionAuditModel';
import ResultTabsShell from '@/components/pages/home/result/ResultTabsShell';
import ResultTabTitle from '@/components/pages/home/result/ResultTabTitle';
import AskOneResultTabs from '@/components/pages/home/result/AskOneResultTabs';
import { GooseLikeMessage } from '@/components/pages/home/gooseLike/GooseLikeThread';
import GooseLiveTraceView from '@/components/pages/home/gooseLike/GooseLiveTraceView';
import {
  buildAskPlusGooseLiveTrace,
  type AskPlusGooseLiveTrace,
  type AskPlusGooseTraceStatus,
} from '@/utils/askPlusGooseLiveTrace';
import { buildAskNativeEvidence } from '@/utils/askNativeEvidence';
import {
  buildAskLiteRecordsFromPreviewData,
  buildAskLiteResultMessage,
  buildAskLiteSqlPreviewArtifacts,
} from '@/utils/askLiteResultMessage';
import { sanitizeVisibleAssistantContent } from '@/utils/visibleAssistantContent';
import { ASK_THINKING_LABEL } from '@/utils/askThinkingCopy';
import {
  hasStructuredThreadResponseResult,
  isConversationalThreadResponse,
} from '@/utils/askExecutionChain';
import {
  AskingTaskStatus,
  AskingTaskType,
  ThreadResponse,
  ThreadResponseAnswerDetail,
  ThreadResponseAnswerStatus,
  ThreadResponseAdjustment,
  ThreadResponseAdjustmentType,
} from '@/apollo/client/graphql/__types__';

const adjustmentType = {
  [ThreadResponseAdjustmentType.APPLY_SQL]: '已应用用户调整的 SQL',
  [ThreadResponseAdjustmentType.REASONING]: '已调整推理步骤',
};

const ResultExecutionAudit = dynamic(
  () => import('@/components/pages/home/result/ResultExecutionAudit'),
  { ssr: false },
);

const ResultEvidencePanel = dynamic(
  () => import('@/components/pages/home/result/ResultEvidencePanel'),
  { ssr: false },
);

const knowledgeTooltip = (
  <>
    将本次回答保存为问题与 SQL，帮助 AskOne 在后续问数中更稳定地生成 SQL。
    <br />
    <Typography.Link
      className="gray-1 underline"
      href="/knowledge/question-sql-pairs"
      target="_blank"
      rel="noopener noreferrer"
    >
      了解更多
    </Typography.Link>
  </>
);

export interface Props {
  motion: boolean;
  threadResponse: ThreadResponse;
  isLastThreadResponse: boolean;
  isOpeningQuestion: boolean;
  onInitPreviewDone: () => void;
}

const Turn = styled.div`
  margin-bottom: 12px;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
`;

const AssistantMessage = ({ children }: { children: ReactNode }) => (
  <GooseLikeMessage
    role="assistant"
    label="问数助手"
    data-ask-lite-assistant-message="true"
  >
    {children}
  </GooseLikeMessage>
);

const AssistantMessageBody = styled.div`
  max-width: min(900px, 100%);
`;

const AssistantMeta = styled.div`
  margin-top: 8px;
  white-space: normal;

  .askone-trace-collapse.ant-collapse {
    overflow: hidden;
    background: transparent;
    border: 0;
    border-radius: 8px;
  }

  .askone-trace-collapse > .ant-collapse-item {
    background: transparent;
    border: 1px solid #e3e6ea;
    border-radius: 8px;
  }

  .askone-trace-collapse > .ant-collapse-item:last-child {
    border-bottom: 1px solid #e3e6ea;
  }

  .askone-trace-collapse .ant-collapse-header {
    align-items: center !important;
    padding: 8px 10px !important;
    color: #3f434b !important;
    font-size: 12px;
    font-weight: 600;
  }

  .askone-trace-collapse .ant-collapse-content {
    background: #fff;
    border-top: 1px solid #e3e6ea;
  }

  .askone-trace-collapse .ant-collapse-content-box {
    padding: 10px !important;
  }
`;

const TraceHeader = styled.span`
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
`;

const TraceBlock = styled.div`
  display: grid;
  gap: 10px;
`;

const ProcessingPanel = styled.div`
  width: min(680px, 100%);
  padding: 2px 0 0;
  white-space: normal;
  background: transparent;
  border: 0;
  box-shadow: none;
`;

const TypingIndicator = styled.div`
  display: inline-flex;
  align-items: center;
  color: var(--gray-6);
  font-weight: 500;

  .thinking-char {
    display: inline-block;
    animation: askone-thinking-wave 1.25s ease-in-out infinite;
  }

  .thinking-char:nth-child(2) {
    animation-delay: 0.08s;
  }

  .thinking-char:nth-child(3) {
    animation-delay: 0.16s;
  }

  .thinking-char:nth-child(4) {
    animation-delay: 0.24s;
  }

  @keyframes askone-thinking-wave {
    0%,
    100% {
      opacity: 0.45;
      transform: translateY(0);
    }
    45% {
      opacity: 1;
      transform: translateY(-2px);
    }
  }
`;

const AssistantTyping = () => (
  <TypingIndicator aria-label={ASK_THINKING_LABEL}>
    {ASK_THINKING_LABEL.split('').map((char, index) => (
      <span className="thinking-char" key={`${char}-${index}`}>
        {char}
      </span>
    ))}
  </TypingIndicator>
);

const AssistantThinkingMessage = ({ question }: { question?: string }) => (
  <AssistantMessage>
    <AssistantMessageBody>
      <ProcessingPanel>
        <TraceBlock>
          <AskLiteLiveTrace
            processing
            status="in_progress"
            trace={{
              visible: true,
              question: question || '',
              statusText: ASK_THINKING_LABEL,
              statusTimeText: '',
              textPreview: '',
              metrics: [],
              events: [],
              tools: [],
            }}
          />
        </TraceBlock>
      </ProcessingPanel>
    </AssistantMessageBody>
  </AssistantMessage>
);

const isPendingResponseShell = (threadResponse: ThreadResponse) =>
  !threadResponse.askingTask &&
  !threadResponse.sql &&
  !threadResponse.view &&
  !threadResponse.answerDetail &&
  !threadResponse.breakdownDetail &&
  !threadResponse.chartDetail &&
  !threadResponse.adjustment;

const QuestionTitle = (props) => {
  const { question } = props;
  return (
    <GooseLikeMessage role="user" data-ask-lite-user-message="true">
      {question}
    </GooseLikeMessage>
  );
};

const renderRecommendedQuestions = (
  isLastThreadResponse: boolean,
  recommendedQuestionProps,
  onSelect: RecommendedQuestionsProps['onSelect'],
) => {
  if (!isLastThreadResponse || !recommendedQuestionProps.show) return null;

  return (
    <RecommendedQuestions
      className="mt-5 mb-4"
      {...recommendedQuestionProps.state}
      onSelect={onSelect}
    />
  );
};

const isTerminalAskRuntimeStatus = (value: any) => {
  const status = String(value || '').toUpperCase();
  return [
    'FINISHED',
    'COMPLETED',
    'COMPLETE',
    'SUCCESS',
    'SUCCEEDED',
    'FAILED',
    'ERROR',
    'STOPPED',
    'CANCELED',
    'CANCELLED',
  ].includes(status);
};

const isRunningAskRuntimeStatus = (value: any) => {
  const status = String(value || '').toUpperCase();
  return Boolean(status) && !isTerminalAskRuntimeStatus(status);
};

const runtimeStatusToTraceStatus = (value: any): AskPlusGooseTraceStatus => {
  const status = String(value || '').toUpperCase();
  if (['FAILED', 'ERROR', 'STOPPED', 'CANCELED', 'CANCELLED'].includes(status))
    return 'failed';
  if (['PENDING', 'QUEUED', 'NOT_STARTED'].includes(status)) return 'pending';
  if (isTerminalAskRuntimeStatus(status)) return 'completed';
  return 'in_progress';
};

const terminalAskRuntimeStatusText = (value: any) => {
  const status = String(value || '').toUpperCase();
  if (['FAILED', 'ERROR'].includes(status)) return '执行失败';
  if (['STOPPED', 'CANCELED', 'CANCELLED'].includes(status)) return '已停止';
  return '执行完成';
};

const buildAskLiteFallbackEvidence = ({
  askLiteResultMessage,
  askingTask,
  question,
}: {
  askLiteResultMessage?: any;
  askingTask?: any;
  question?: string;
}) => {
  const artifacts = askLiteResultMessage?.artifacts || {};
  const runtimeStatus = artifacts.status || askingTask?.status;
  if (!runtimeStatus && !askingTask) return undefined;
  const processing = isRunningAskRuntimeStatus(runtimeStatus);
  return {
    runtimeStatus,
    runtimeKey: artifacts.trace?.runtimeKey || '',
    executionId:
      askingTask?.queryId ||
      artifacts.trace?.gooseSessionId ||
      artifacts.id ||
      '',
    traceId: askingTask?.traceId || artifacts.traceId || '',
    question: artifacts.question || question || '',
    liveActivity:
      artifacts.liveActivity ||
      (processing ? { currentActivity: ASK_THINKING_LABEL } : undefined),
    toolCalls: Array.isArray(artifacts.toolCalls) ? artifacts.toolCalls : [],
    artifactKinds: [],
    failedToolCallCount: 0,
  };
};

const renderAskNativeEvidenceMeta = (askNativeEvidence: any) => {
  if (!askNativeEvidence) return null;
  const processing = isRunningAskRuntimeStatus(askNativeEvidence.runtimeStatus);
  const messageItem = {
    role: 'assistant',
    processing,
    artifacts: {
      status: askNativeEvidence.runtimeStatus,
      question: askNativeEvidence.question,
      liveActivity: askNativeEvidence.liveActivity,
      toolCalls: askNativeEvidence.toolCalls || [],
    },
  };
  const trace = buildAskPlusGooseLiveTrace(messageItem);
  const displayTrace = processing
    ? trace
    : {
        ...trace,
        statusText: terminalAskRuntimeStatusText(
          askNativeEvidence.runtimeStatus,
        ),
      };
  const traceStatus = runtimeStatusToTraceStatus(
    askNativeEvidence.runtimeStatus,
  );
  const shouldRender =
    trace.visible ||
    askNativeEvidence.failedToolCallCount ||
    askNativeEvidence.executionId ||
    askNativeEvidence.traceId ||
    askNativeEvidence.runtimeKey;
  if (!shouldRender) return null;
  const stepCount = [
    askNativeEvidence.executionId,
    askNativeEvidence.traceId,
    ...(askNativeEvidence.artifactKinds || []),
  ].filter(Boolean).length;
  if (processing) {
    return (
      <AssistantMeta>
        <ProcessingPanel>
          <TraceBlock>
            <AskLiteLiveTrace
              trace={displayTrace}
              processing={processing}
              status={traceStatus}
            />
          </TraceBlock>
        </ProcessingPanel>
      </AssistantMeta>
    );
  }
  return (
    <AssistantMeta>
      <Collapse
        className="mt-3 mb-3 askone-trace-collapse"
        bordered={false}
        defaultActiveKey={[]}
        destroyInactivePanel
      >
        <Collapse.Panel
          header={
            <TraceHeader>
              执行过程
              {displayTrace.metrics.map((metric) => (
                <Tag key={metric}>{metric}</Tag>
              ))}
              {stepCount > 0 && <Tag className="ml-2">{stepCount} 项</Tag>}
              {askNativeEvidence.failedToolCallCount > 0 && (
                <Tag color="orange" className="ml-2">
                  {askNativeEvidence.failedToolCallCount} 次异常
                </Tag>
              )}
            </TraceHeader>
          }
          key="trace"
        >
          <TraceBlock>
            {displayTrace.visible && (
              <AskLiteLiveTrace
                trace={displayTrace}
                processing={processing}
                status={traceStatus}
              />
            )}
            <ResultEvidencePanel evidence={askNativeEvidence} />
          </TraceBlock>
        </Collapse.Panel>
      </Collapse>
    </AssistantMeta>
  );
};

export const AskLiteLiveTrace = ({
  trace,
  processing,
  status,
}: {
  trace: any;
  processing: boolean;
  status: AskPlusGooseTraceStatus;
}) => (
  <GooseLiveTraceView
    processing={processing}
    status={status}
    trace={trace as AskPlusGooseLiveTrace}
  />
);

const AdjustmentInformation = (props: {
  adjustment: ThreadResponseAdjustment;
}) => {
  const { adjustment } = props;

  return (
    <div className="rounded bg-gray-3 gray-6 py-2 px-3 mb-2">
      <div className="d-flex align-center gx-2">
        <ShareAltOutlined className="gray-7" />
        <div className="flex-grow-1 gray-7">
          已调整回答
          <Tag className="gray-6 border border-gray-5 bg-gray-3 ml-3 text-medium">
            {adjustmentType[adjustment.type]}
          </Tag>
        </div>
      </div>
    </div>
  );
};

const isNeedGenerateAnswer = (
  answerDetail?: ThreadResponseAnswerDetail | null,
) => {
  if (!answerDetail) return true;

  const isFinished = getAnswerIsFinished(answerDetail?.status);
  // it means the background task has not started yet, but answer is pending for generating
  const isProcessing = [
    ThreadResponseAnswerStatus.NOT_STARTED,
    ThreadResponseAnswerStatus.PREPROCESSING,
    ThreadResponseAnswerStatus.FETCHING_DATA,
  ].includes(answerDetail?.status);
  return answerDetail?.queryId === null && !isFinished && !isProcessing;
};

export default function AnswerResult(props: Props) {
  const { threadResponse, isLastThreadResponse, isOpeningQuestion } = props;

  const {
    onOpenSaveAsViewModal,
    onGenerateThreadRecommendedQuestions,
    onGenerateTextBasedAnswer,
    onGenerateChartAnswer,
    onOpenSaveToKnowledgeModal,
    onPreviewAskSql,
    onCreateAskSqlPair,
    onCreateAskView,
    // recommend questions
    recommendedQuestions,
    showRecommendedQuestions,
    onSelectRecommendedQuestion,
    preparation,
    executions,
  } = usePromptThreadStore();

  const {
    askingTask,
    adjustmentTask,
    answerDetail,
    breakdownDetail,
    id,
    question,
    sql,
    view,
    adjustment,
  } = threadResponse;

  const isAdjustment = !!adjustment;
  const isPendingShell = isPendingResponseShell(threadResponse);

  const recommendedQuestionProps = getRecommendedQuestionProps(
    recommendedQuestions,
    showRecommendedQuestions,
  );

  const isAnswerPrepared = !!answerDetail?.queryId || !!answerDetail?.status;
  const isBreakdownOnly = useMemo(() => {
    // we support rendering different types of answers now, so we need to check if it's old data.
    // existing thread response's answerDetail is null.
    return answerDetail === null && !isEmpty(breakdownDetail);
  }, [answerDetail, breakdownDetail]);
  const isGeneralTask = askingTask?.type === AskingTaskType.GENERAL;
  const isConversationalResponse =
    isConversationalThreadResponse(threadResponse);
  const generalAnswerContent =
    answerDetail?.content ||
    askingTask?.sqlGenerationReasoning ||
    askingTask?.intentReasoning ||
    '';
  const askNativeEvidence = buildAskNativeEvidence({
    askNative: askingTask?.askNative,
    traceId: askingTask?.traceId,
    queryId: askingTask?.queryId,
  });
  const askLiteResultMessage = useMemo(
    () => buildAskLiteResultMessage(threadResponse),
    [threadResponse],
  );
  const askLiteEvidence =
    askNativeEvidence ||
    buildAskLiteFallbackEvidence({
      askLiteResultMessage,
      askingTask,
      question,
    });
  const askLiteVisibleContent = sanitizeVisibleAssistantContent(
    askLiteResultMessage?.content || '',
  );
  const askLiteFinished =
    askLiteResultMessage?.artifacts?.status === 'FINISHED' ||
    askingTask?.status === AskingTaskStatus.FINISHED;
  const askLiteProcessingWithTrace = Boolean(
    askLiteEvidence && !askLiteFinished,
  );
  const askLiteHasStructuredResult = Boolean(
    askLiteResultMessage?.artifacts?.sql ||
      askLiteResultMessage?.artifacts?.sqlResult?.data ||
      askLiteResultMessage?.artifacts?.sqlResultError ||
      askLiteResultMessage?.artifacts?.chartSchema,
  );
  const askLiteBodyContent =
    askLiteVisibleContent ||
    (askLiteFinished && !askLiteHasStructuredResult
      ? '这轮普通 Ask 没有生成可见结果。请补充要查询的表名、字段或指标后再试。'
      : '');

  // initialize generate answer
  useEffect(() => {
    if (askLiteResultMessage) return;
    if (isConversationalResponse) return;
    if (isGeneralTask) return;
    if (isBreakdownOnly) return;
    if (
      canGenerateAnswer(askingTask, adjustmentTask) &&
      isNeedGenerateAnswer(answerDetail)
    ) {
      const debouncedGenerateAnswer = debounce(
        () => {
          onGenerateTextBasedAnswer(id);
          onGenerateThreadRecommendedQuestions();
        },
        250,
        { leading: false, trailing: true },
      );
      debouncedGenerateAnswer();

      return () => {
        debouncedGenerateAnswer.cancel();
      };
    }
  }, [
    isConversationalResponse,
    isGeneralTask,
    isBreakdownOnly,
    askLiteResultMessage,
    askingTask?.status,
    adjustmentTask?.status,
    answerDetail?.status,
  ]);

  const onTabClick = (activeKey: string) => {
    if (activeKey === ANSWER_TAB_KEYS.CHART && !threadResponse.chartDetail) {
      onGenerateChartAnswer(id);
    }
  };

  const showAnswerTabs =
    !askLiteResultMessage &&
    !isConversationalResponse &&
    hasStructuredThreadResponseResult(threadResponse) &&
    (askingTask?.status === AskingTaskStatus.FINISHED ||
      isAnswerPrepared ||
      isBreakdownOnly);

  const rephrasedQuestion =
    threadResponse?.askingTask?.rephrasedQuestion || question;

  const questionForSaveAsView = useMemo(() => {
    // use rephrased question for follow-up questions, otherwise use the original question

    if (isOpeningQuestion) return question;

    return rephrasedQuestion;
  }, [rephrasedQuestion, question, isOpeningQuestion]);

  const responseExecution = useMemo(
    () =>
      (executions || []).find(
        (item) => Number(item.threadResponseId) === Number(id),
      ),
    [executions, id],
  );
  const showExecutionAudit = hasExecutionAudit({
    execution: responseExecution,
  });
  const showPreparation =
    !askLiteResultMessage &&
    !isConversationalResponse &&
    !showAnswerTabs &&
    !(
      askingTask?.askNative && askingTask?.status === AskingTaskStatus.FINISHED
    );

  const buildAskLitePreviewUpdate = async (
    messageItem: any,
    nextSql: string,
  ) => {
    if (!onPreviewAskSql) return messageItem;
    const previewData = await onPreviewAskSql(nextSql, 50);
    return {
      ...messageItem,
      artifacts: buildAskLiteSqlPreviewArtifacts({
        artifacts: messageItem?.artifacts || {},
        sql: nextSql,
        previewData,
      }),
    };
  };

  const previewAskLiteDraftSqlResult = async (
    _messageItem: any,
    sql: string,
  ) => {
    if (!onPreviewAskSql) return null;
    const previewData = await onPreviewAskSql(sql, 50);
    const records = buildAskLiteRecordsFromPreviewData(previewData);
    return { ...previewData, records };
  };

  const saveAskLiteSqlPair = async (messageItem: any) => {
    const artifacts = messageItem?.artifacts || {};
    const currentSql = String(artifacts.sql || '').trim();
    if (!currentSql) return false;
    const currentQuestion =
      artifacts.question || rephrasedQuestion || question || 'Ask 查询';
    if (!onCreateAskSqlPair) {
      onOpenSaveToKnowledgeModal(
        {
          question: currentQuestion,
          sql: currentSql,
          responseId: id,
        },
        { isCreateMode: true },
      );
      return false;
    }
    await onCreateAskSqlPair({
      question: currentQuestion,
      sql: currentSql,
      responseId: id,
    });
    return {
      ...messageItem,
      artifacts: {
        ...artifacts,
        savedSqlPair: { id: `thread-response-${id}` },
      },
    };
  };

  const saveAskLiteResultAsView = async (messageItem: any, name: string) => {
    const artifacts = messageItem?.artifacts || {};
    if (!onCreateAskView) return false;
    await onCreateAskView({
      name,
      responseId: id,
      rephrasedQuestion: questionForSaveAsView,
    });
    return {
      ...messageItem,
      artifacts: {
        ...artifacts,
        savedView: { id: `thread-response-${id}`, name },
      },
    };
  };

  return (
    <Turn data-jsid="answerResult">
      {isAdjustment && <AdjustmentInformation adjustment={adjustment} />}
      <QuestionTitle question={question} />
      {isPendingShell ? (
        <AssistantThinkingMessage question={question} />
      ) : askLiteResultMessage ? (
        <AssistantMessage>
          <AssistantMessageBody>
            {askLiteBodyContent ? (
              <MarkdownBlock content={askLiteBodyContent} />
            ) : !askLiteFinished && !askLiteProcessingWithTrace ? (
              <AssistantTyping />
            ) : null}
          </AssistantMessageBody>
          <AskOneResultTabs
            message={askLiteResultMessage}
            resultLabel="查询结果"
            onSaveSqlPair={saveAskLiteSqlPair}
            onSaveAsView={saveAskLiteResultAsView}
            onAdjustSql={buildAskLitePreviewUpdate}
            onPreviewDraftSql={previewAskLiteDraftSqlResult}
            onPreviewSql={buildAskLitePreviewUpdate}
            variant="goose"
          />
          {renderAskNativeEvidenceMeta(askLiteEvidence)}
        </AssistantMessage>
      ) : isConversationalResponse ? (
        generalAnswerContent ? (
          <AssistantMessage>
            <AssistantMessageBody>
              <MarkdownBlock
                content={sanitizeVisibleAssistantContent(generalAnswerContent)}
              />
            </AssistantMessageBody>
          </AssistantMessage>
        ) : (
          <AssistantThinkingMessage question={question} />
        )
      ) : showPreparation ? (
        <Preparation
          className="mb-3"
          {...preparation}
          data={threadResponse}
          minimized={isAnswerPrepared}
        />
      ) : null}
      {!askLiteResultMessage && renderAskNativeEvidenceMeta(askLiteEvidence)}
      {showAnswerTabs && (
        <>
          <ResultTabsShell
            type="card"
            size="small"
            destroyInactiveTabPane
            onTabClick={onTabClick}
          >
            {!isBreakdownOnly && (
              <Tabs.TabPane
                key={ANSWER_TAB_KEYS.ANSWER}
                tab={
                  <ResultTabTitle icon={<CheckCircleFilled className="mr-2" />}>
                    回答
                  </ResultTabTitle>
                }
              >
                <TextBasedAnswer {...props} />
              </Tabs.TabPane>
            )}
            <Tabs.TabPane
              key={ANSWER_TAB_KEYS.VIEW_SQL}
              tab={
                <ResultTabTitle icon={<CodeFilled className="mr-2" />}>
                  查询 SQL
                </ResultTabTitle>
              }
            >
              <ViewSQLTabContent {...props} />
            </Tabs.TabPane>
            <Tabs.TabPane
              key="chart"
              tab={
                <ResultTabTitle icon={<PieChartFilled className="mr-2" />}>
                  图表
                </ResultTabTitle>
              }
            >
              <ChartAnswer {...props} />
            </Tabs.TabPane>
            {showExecutionAudit && (
              <Tabs.TabPane
                key="execution"
                tab={
                  <ResultTabTitle icon={<AuditOutlined className="mr-2" />}>
                    执行
                  </ResultTabTitle>
                }
              >
                <div className="p-6 pb-4">
                  <ResultExecutionAudit
                    execution={responseExecution}
                    showOutputArtifacts
                  />
                </div>
              </Tabs.TabPane>
            )}
          </ResultTabsShell>
          <div className="mt-2 d-flex align-center">
            <Tooltip
              overlayInnerStyle={{ width: 'max-content' }}
              placement="topLeft"
              title={knowledgeTooltip}
            >
              <ResultActionBar
                buttonClassName="mr-2"
                actions={[
                  {
                    key: 'save-to-knowledge',
                    label: '保存到知识库',
                    type: 'link',
                    icon: <RobotSVG />,
                    guideId: 'save-to-knowledge',
                    onClick: () =>
                      onOpenSaveToKnowledgeModal(
                        {
                          question: rephrasedQuestion,
                          sql,
                          responseId: id,
                        },
                        { isCreateMode: true },
                      ),
                  },
                ]}
              />
            </Tooltip>
            <ViewBlock
              view={view}
              onClick={() =>
                onOpenSaveAsViewModal(
                  { sql, responseId: id },
                  {
                    rephrasedQuestion: questionForSaveAsView,
                  },
                )
              }
            />
          </div>
          {renderRecommendedQuestions(
            isLastThreadResponse,
            recommendedQuestionProps,
            onSelectRecommendedQuestion,
          )}
        </>
      )}
    </Turn>
  );
}
