import type {
  AskPlusGooseLiveTrace,
  AskPlusGooseTraceEvent,
  AskPlusGooseTraceStatus,
  AskPlusGooseTraceTool,
} from './askPlusGooseLiveTrace';

export type IntelligentReportTraceStep = {
  key: string;
  title: string;
  kind?: string;
  detail?: string;
  durationMs?: number;
  status: AskPlusGooseTraceStatus;
};

export type IntelligentReportGooseTrace = {
  processing: boolean;
  status: AskPlusGooseTraceStatus;
  trace: AskPlusGooseLiveTrace;
};

type BuildIntelligentReportGooseTraceArgs = {
  currentActivity: string;
  processing?: boolean;
  question?: string;
  startedAt?: number | string;
  status?: AskPlusGooseTraceStatus;
  steps?: IntelligentReportTraceStep[];
  textPreview?: string;
  totalMs?: number;
};

const MAX_TRACE_EVENTS = 12;

const compactText = (value: any, limit = 180) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 3)).trimEnd()}...`;
};

const multilinePreview = (value: any, limit = 1200) => {
  const text = String(value || '').trim();
  if (!text) return '';
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 12)).trimEnd()}\n...[截断]`;
};

const formatClock = (value?: number | string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
};

const statusLabel = (status: AskPlusGooseTraceStatus) => {
  if (status === 'completed') return 'completed';
  if (status === 'failed') return 'failed';
  if (status === 'pending') return 'pending';
  return 'running...';
};

const buildMetrics = (
  steps: IntelligentReportTraceStep[],
  totalMs?: number,
) => {
  const completedCount = steps.filter(
    (step) => step.status === 'completed',
  ).length;
  const failedCount = steps.filter((step) => step.status === 'failed').length;
  const runningCount = steps.filter(
    (step) => step.status === 'in_progress',
  ).length;
  return [
    totalMs !== undefined ? `total ${Number(totalMs)} ms` : '',
    steps.length ? `steps ${steps.length}` : '',
    completedCount ? `done ${completedCount}` : '',
    runningCount ? `running ${runningCount}` : '',
    failedCount ? `failed ${failedCount}` : '',
  ].filter(Boolean);
};

const buildTools = (
  steps: IntelligentReportTraceStep[],
): AskPlusGooseTraceTool[] =>
  steps.map((step) => ({
    key: step.key,
    title: step.title,
    kind: step.kind || 'tool',
    status: step.status,
    statusLabel: statusLabel(step.status),
    timeText:
      step.durationMs !== undefined ? `${Number(step.durationMs)} ms` : '',
    detail: compactText(step.detail || '', 180),
  }));

const buildEvents = (
  steps: IntelligentReportTraceStep[],
  startedAt?: number | string,
): AskPlusGooseTraceEvent[] => {
  const timeText = formatClock(startedAt || Date.now());
  return steps
    .slice(-8)
    .map((step) => ({
      key: `event:${step.key}`,
      type: step.kind || 'tool',
      label: step.title,
      text:
        step.durationMs !== undefined
          ? `${Number(step.durationMs)} ms`
          : step.detail || '',
      status: step.status,
      timeText,
    }))
    .slice(-MAX_TRACE_EVENTS);
};

export const buildIntelligentReportGooseTrace = ({
  currentActivity,
  processing = true,
  question = '',
  startedAt,
  status = processing ? 'in_progress' : 'completed',
  steps = [],
  textPreview = '',
  totalMs,
}: BuildIntelligentReportGooseTraceArgs): IntelligentReportGooseTrace => ({
  processing,
  status,
  trace: {
    visible: Boolean(
      question || currentActivity || steps.length || textPreview,
    ),
    question: compactText(question, 260),
    statusText: compactText(currentActivity, 140),
    statusTimeText: formatClock(startedAt || Date.now()),
    textPreview: multilinePreview(textPreview),
    metrics: buildMetrics(steps, totalMs),
    events: buildEvents(steps, startedAt),
    tools: buildTools(steps),
  },
});
