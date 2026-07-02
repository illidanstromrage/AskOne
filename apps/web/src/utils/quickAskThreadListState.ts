type QuickAskThreadLike = {
  latestAskingTaskStatus?: string | null;
  latestAnswerStatus?: string | null;
  latestBreakdownStatus?: string | null;
  latestChartStatus?: string | null;
  hasPendingResponse?: boolean | null;
  hasOpenResponse?: boolean | null;
  workStatus?: string | null;
  isRunning?: boolean | null;
};

type QuickAskThreadWorkSources = QuickAskThreadLike & {
  askingTaskStatuses?: Array<string | null | undefined>;
  answerStatuses?: Array<string | null | undefined>;
  breakdownStatuses?: Array<string | null | undefined>;
  chartStatuses?: Array<string | null | undefined>;
};

const normalizeStatus = (status?: string | null) =>
  String(status || '')
    .trim()
    .toUpperCase();

const RUNNING_ASKING_STATUSES = new Set([
  'UNDERSTANDING',
  'SEARCHING',
  'PLANNING',
  'GENERATING',
  'CORRECTING',
]);

const RUNNING_ANSWER_STATUSES = new Set([
  'NOT_STARTED',
  'FETCHING_DATA',
  'PREPROCESSING',
]);

const RUNNING_CHART_STATUSES = new Set(['FETCHING', 'GENERATING']);

export const getQuickAskThreadWorkStatus = (
  thread: QuickAskThreadLike = {},
) => {
  if (normalizeStatus(thread.workStatus) === 'RUNNING') return 'RUNNING';
  if (thread.isRunning === true) return 'RUNNING';
  if (thread.hasPendingResponse === true) {
    return 'RUNNING';
  }
  if (
    RUNNING_ASKING_STATUSES.has(normalizeStatus(thread.latestAskingTaskStatus))
  ) {
    return 'RUNNING';
  }
  if (
    RUNNING_ASKING_STATUSES.has(normalizeStatus(thread.latestBreakdownStatus))
  ) {
    return 'RUNNING';
  }
  if (RUNNING_ANSWER_STATUSES.has(normalizeStatus(thread.latestAnswerStatus))) {
    return 'RUNNING';
  }
  if (RUNNING_CHART_STATUSES.has(normalizeStatus(thread.latestChartStatus))) {
    return 'RUNNING';
  }
  return null;
};

export const isQuickAskThreadRunning = (thread: QuickAskThreadLike = {}) =>
  getQuickAskThreadWorkStatus(thread) === 'RUNNING';

const firstStatus = (statuses?: Array<string | null | undefined>) =>
  statuses?.find((status) => Boolean(normalizeStatus(status))) || null;

const hasRunningStatus = (
  statuses: Array<string | null | undefined> | undefined,
  runningStatuses: Set<string>,
) =>
  (statuses || []).some((status) =>
    runningStatuses.has(normalizeStatus(status)),
  );

export const getQuickAskThreadWorkState = (
  sources: QuickAskThreadWorkSources = {},
) => {
  const state = {
    latestAskingTaskStatus:
      firstStatus(sources.askingTaskStatuses) ||
      sources.latestAskingTaskStatus ||
      null,
    latestAnswerStatus:
      firstStatus(sources.answerStatuses) || sources.latestAnswerStatus || null,
    latestBreakdownStatus:
      firstStatus(sources.breakdownStatuses) ||
      sources.latestBreakdownStatus ||
      null,
    latestChartStatus:
      firstStatus(sources.chartStatuses) || sources.latestChartStatus || null,
    hasPendingResponse: sources.hasPendingResponse || false,
    hasOpenResponse: sources.hasOpenResponse || false,
    workStatus: sources.workStatus || null,
    isRunning: sources.isRunning || false,
  };
  const running =
    hasRunningStatus(sources.askingTaskStatuses, RUNNING_ASKING_STATUSES) ||
    hasRunningStatus(sources.answerStatuses, RUNNING_ANSWER_STATUSES) ||
    hasRunningStatus(sources.breakdownStatuses, RUNNING_ASKING_STATUSES) ||
    hasRunningStatus(sources.chartStatuses, RUNNING_CHART_STATUSES) ||
    getQuickAskThreadWorkStatus(state) === 'RUNNING';

  return {
    ...state,
    workStatus: running ? 'RUNNING' : null,
    isRunning: running,
  };
};
