import {
  AskingTask,
  AskingTaskStatus,
  AskingTaskType,
  ChartTaskStatus,
  CreateThreadInput,
  CreateThreadResponseInput,
  RecommendedQuestionsTaskStatus,
  ThreadResponse,
  ThreadResponseAnswerStatus,
} from '@/apollo/client/graphql/__types__';
import {
  buildQuickAskMode,
  QuickAskModelContext,
} from '@/utils/quickAskContext';

export const getIsFinished = (status?: AskingTaskStatus) =>
  [
    AskingTaskStatus.FINISHED,
    AskingTaskStatus.FAILED,
    AskingTaskStatus.STOPPED,
  ].includes(status);

export const isRecommendedFinished = (
  status?: RecommendedQuestionsTaskStatus,
) =>
  !status ||
  [
    RecommendedQuestionsTaskStatus.FINISHED,
    RecommendedQuestionsTaskStatus.FAILED,
    RecommendedQuestionsTaskStatus.NOT_STARTED,
  ].includes(status);

export const canFetchThreadResponse = (askingTask?: AskingTask) =>
  askingTask !== null &&
  askingTask !== undefined &&
  askingTask?.status !== AskingTaskStatus.FAILED &&
  askingTask?.status !== AskingTaskStatus.STOPPED;

const hasSqlCandidate = (askingTask?: AskingTask) =>
  (askingTask?.candidates || []).some((candidate) =>
    Boolean(String(candidate?.sql || '').trim()),
  );

const hasObjectKeys = (value: any) =>
  value && typeof value === 'object' && Object.keys(value).length > 0;

const hasResponseArtifact = (value: any) => {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return Boolean(value.trim());
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
};

const getAskNativeArtifacts = (threadResponse?: ThreadResponse | null) =>
  threadResponse?.askingTask?.askNative?.artifacts;

export const hasStructuredThreadResponseResult = (
  threadResponse?: ThreadResponse | null,
) =>
  Boolean(
    threadResponse?.sql ||
      threadResponse?.view ||
      hasResponseArtifact(getAskNativeArtifacts(threadResponse)?.sql) ||
      hasResponseArtifact(
        getAskNativeArtifacts(threadResponse)?.sqlResult?.data,
      ) ||
      hasResponseArtifact(getAskNativeArtifacts(threadResponse)?.chartSchema) ||
      hasResponseArtifact(threadResponse?.breakdownDetail) ||
      hasResponseArtifact(threadResponse?.chartDetail) ||
      hasSqlCandidate(threadResponse?.askingTask),
  );

export const isConversationalThreadResponse = (
  threadResponse?: ThreadResponse | null,
) => {
  if (!threadResponse) return false;
  if (threadResponse.askingTask?.type === AskingTaskType.GENERAL) return true;
  return (
    !threadResponse.askingTask &&
    !hasStructuredThreadResponseResult(threadResponse)
  );
};

export const isReadyToThreadResponse = (askingTask?: AskingTask) =>
  askingTask?.status === AskingTaskStatus.FINISHED &&
  askingTask?.type === AskingTaskType.TEXT_TO_SQL &&
  hasSqlCandidate(askingTask);

export const shouldAutoCreateThreadResponse = ({
  showResult,
  askingTask,
  autoCreatedTaskId,
}: {
  showResult: boolean;
  askingTask?: AskingTask | null;
  autoCreatedTaskId?: string | null;
}) => {
  const queryId = askingTask?.queryId;
  if (!showResult || !queryId || autoCreatedTaskId === queryId) return false;
  if (askingTask?.type === AskingTaskType.GENERAL) return true;
  return isReadyToThreadResponse(askingTask);
};

export const buildAskRerunThreadResponseCache = (
  response: ThreadResponse,
  askingTask?: AskingTask | null,
): ThreadResponse => ({
  ...response,
  askingTask: askingTask || null,
  sql: null,
  view: null,
  answerDetail: null,
  breakdownDetail: null,
  chartDetail: null,
  adjustment: null,
});

export const getAnswerIsFinished = (status?: ThreadResponseAnswerStatus) =>
  [
    ThreadResponseAnswerStatus.FINISHED,
    ThreadResponseAnswerStatus.FAILED,
    ThreadResponseAnswerStatus.INTERRUPTED,
  ].includes(status);

export const getChartIsFinished = (status?: ChartTaskStatus) =>
  [
    ChartTaskStatus.FINISHED,
    ChartTaskStatus.FAILED,
    ChartTaskStatus.STOPPED,
  ].includes(status);

export const getThreadResponseIsFinished = (
  threadResponse?: ThreadResponse | null,
) => {
  if (!threadResponse) return false;

  const { answerDetail, breakdownDetail, chartDetail } = threadResponse;
  const askingTaskStatus = threadResponse.askingTask?.status;
  const askNativeArtifacts = getAskNativeArtifacts(threadResponse);
  if (
    askingTaskStatus === AskingTaskStatus.FAILED ||
    askingTaskStatus === AskingTaskStatus.STOPPED
  ) {
    return true;
  }
  if (
    askNativeArtifacts &&
    (askNativeArtifacts.status === 'FINISHED' ||
      askingTaskStatus === AskingTaskStatus.FINISHED)
  ) {
    return true;
  }
  if (
    askingTaskStatus === AskingTaskStatus.FINISHED &&
    threadResponse.askingTask?.type === AskingTaskType.GENERAL &&
    (threadResponse.askingTask?.sqlGenerationReasoning ||
      threadResponse.askingTask?.intentReasoning)
  ) {
    return true;
  }

  // Old responses only have breakdown detail; keep them renderable without
  // waiting for the newer text-answer task.
  const isBreakdownOnly =
    answerDetail === null && hasObjectKeys(breakdownDetail);

  let isAnswerFinished: boolean | null = isBreakdownOnly ? null : false;
  let isChartFinished: boolean | null = null;

  if (answerDetail?.queryId || answerDetail?.status) {
    isAnswerFinished = getAnswerIsFinished(answerDetail?.status);
  }

  if (chartDetail?.queryId) {
    isChartFinished = getChartIsFinished(chartDetail?.status);
  }

  return isAnswerFinished !== false && isChartFinished !== false;
};

export const shouldRefreshThreadForResponse = (
  threadResponse?: ThreadResponse | null,
) => {
  if (!threadResponse) return false;
  if (getThreadResponseIsFinished(threadResponse)) return false;
  const askingTaskStatus = threadResponse.askingTask?.status;
  return !askingTaskStatus || !getIsFinished(askingTaskStatus);
};

const limitText = (value: any, maxLength = 1200) => {
  const text = String(value || '').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
};

const inferChartMark = (chartSchema: any) => {
  const mark =
    typeof chartSchema?.mark === 'string'
      ? chartSchema.mark
      : chartSchema?.mark?.type;
  return mark || undefined;
};

export const buildAskUpgradeSeedContext = ({
  threadId,
  threadTitle,
  responses,
}: {
  threadId?: number | null;
  threadTitle?: string;
  responses?: ThreadResponse[];
}) => {
  const safeResponses = responses || [];
  const latest = safeResponses[safeResponses.length - 1];
  const conversationTurns = safeResponses.slice(-8).map((response) => ({
    responseId: response.id,
    question: response.question,
    sql: response.sql,
    status:
      response.answerDetail?.status ||
      response.askingTask?.status ||
      response.breakdownDetail?.status,
    chartStatus: response.chartDetail?.status,
    chartType:
      response.chartDetail?.chartType ||
      inferChartMark(response.chartDetail?.chartSchema),
    answerPreview: limitText(response.answerDetail?.content, 800),
    retrievedTables: response.askingTask?.retrievedTables || [],
    sqlGenerationReasoning: limitText(
      response.askingTask?.sqlGenerationReasoning,
      1200,
    ),
  }));
  const latestTurn = conversationTurns[conversationTurns.length - 1];

  return {
    schemaVersion: 2,
    source: 'fast_ask',
    sourceThreadId: threadId || undefined,
    sourceThreadTitle: threadTitle,
    summary: threadTitle,
    historyQuestions: safeResponses
      .map((response) => response.question)
      .filter(Boolean)
      .slice(-8),
    conversationTurns,
    latestResponse: latestTurn,
    question: latest?.question,
    sql: latest?.sql,
  };
};

export function buildAskCreateResponsePayload(
  question: string,
  taskId?: string,
  quickAskModel?: QuickAskModelContext | null,
): CreateThreadInput | CreateThreadResponseInput {
  const mode = buildQuickAskMode(quickAskModel);
  return mode ? { question, taskId, mode } : { question, taskId };
}

export function shouldCreateNewThreadForPayload(
  _payload: CreateThreadInput | CreateThreadResponseInput,
  hasThread: boolean,
) {
  return !hasThread;
}
