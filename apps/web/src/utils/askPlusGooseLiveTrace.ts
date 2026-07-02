import { ASK_THINKING_LABEL } from './askThinkingCopy';

export type AskPlusGooseTraceStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed';

export type AskPlusGooseTraceEvent = {
  key: string;
  type: string;
  label: string;
  text?: string;
  status?: AskPlusGooseTraceStatus;
  timeText: string;
};

export type AskPlusGooseTraceTool = {
  key: string;
  title: string;
  kind: string;
  status: AskPlusGooseTraceStatus;
  statusLabel: string;
  timeText: string;
  detail: string;
};

export type AskPlusGooseLiveTrace = {
  visible: boolean;
  question: string;
  statusText: string;
  statusTimeText: string;
  textPreview: string;
  metrics: string[];
  events: AskPlusGooseTraceEvent[];
  tools: AskPlusGooseTraceTool[];
};

const compactText = (value: any, limit = 320) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 3)).trimEnd()}...`;
};

const multilinePreview = (value: any, limit = 1200) => {
  const text = String(value || '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
  if (!text) return '';
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 12)).trimEnd()}\n...[截断]`;
};

const formatTime = (value: any) => {
  const text = String(value || '');
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
};

const normalizeStatus = (value: any): AskPlusGooseTraceStatus => {
  const status = String(value || '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase();
  if (
    ['failed', 'error', 'cancelled', 'canceled', 'stopped'].includes(status)
  ) {
    return 'failed';
  }
  if (
    ['completed', 'complete', 'success', 'succeeded', 'finished'].includes(
      status,
    )
  ) {
    return 'completed';
  }
  if (['pending', 'queued', 'created'].includes(status)) return 'pending';
  return 'in_progress';
};

const statusLabel = (status: AskPlusGooseTraceStatus) => {
  if (status === 'completed') return 'completed';
  if (status === 'failed') return 'failed';
  if (status === 'pending') return 'pending';
  return 'running...';
};

const readArtifacts = (message: any) => message?.artifacts || {};

const readQuestion = (message: any) => {
  const artifacts = readArtifacts(message);
  return compactText(
    artifacts.question ||
      message?.execution?.inputContext?.question ||
      artifacts.trace?.question ||
      message?.question ||
      '',
    260,
  );
};

const buildMetrics = (activity: any, toolCount: number) => {
  const contextUsage = activity?.contextUsage || {};
  return [
    activity?.eventCount ? `events ${Number(activity.eventCount)}` : '',
    activity?.textChunkCount ? `chunks ${Number(activity.textChunkCount)}` : '',
    toolCount || activity?.toolEventCount
      ? `tools ${toolCount || Number(activity.toolEventCount || 0)}`
      : '',
    contextUsage.used ? `tokens ${Number(contextUsage.used)}` : '',
    contextUsage.percent ? `context ${Number(contextUsage.percent)}%` : '',
  ].filter(Boolean);
};

const buildEvents = (activity: any): AskPlusGooseTraceEvent[] => {
  const events = Array.isArray(activity?.recentEvents)
    ? activity.recentEvents
    : [];
  return events
    .map((event: any, index: number) => ({
      key: String(event?.key || `event:${index}`),
      type: String(event?.type || 'status'),
      label: compactText(event?.label || event?.type || 'event', 120),
      text: event?.text ? compactText(event.text, 180) : undefined,
      status: event?.status ? normalizeStatus(event.status) : undefined,
      timeText: formatTime(event?.occurredAt),
    }))
    .filter((event) => event.label || event.text)
    .slice(-8);
};

const readToolDetail = (tool: any) => {
  const args = tool?.arguments || tool?.rawInput || {};
  const result = tool?.result || {};
  return compactText(
    args.sql ||
      args.query ||
      args.question ||
      args.filename ||
      args.path ||
      result?.error ||
      result?.data?.summary ||
      '',
    180,
  );
};

const buildTools = (message: any): AskPlusGooseTraceTool[] => {
  const toolCalls = readArtifacts(message).toolCalls;
  if (!Array.isArray(toolCalls)) return [];
  return toolCalls.slice(-8).map((tool: any, index: number) => {
    const status = normalizeStatus(
      tool?.status ||
        (tool?.result?.ok === false ? 'failed' : tool?.result && 'completed'),
    );
    return {
      key: String(tool?.id || tool?.toolId || tool?.toolCallId || index),
      title: compactText(
        tool?.title || tool?.name || tool?.toolName || 'tool call',
        120,
      ),
      kind: compactText(tool?.kind || tool?.extensionName || 'tool', 80),
      status,
      statusLabel: statusLabel(status),
      timeText: formatTime(tool?.startedAt || tool?.finishedAt),
      detail: readToolDetail(tool),
    };
  });
};

export const buildAskPlusGooseLiveTrace = (
  message: any,
): AskPlusGooseLiveTrace => {
  const artifacts = readArtifacts(message);
  const activity = artifacts.liveActivity || {};
  const tools = buildTools(message);
  const isRunning =
    Boolean(message?.processing || artifacts.processing) ||
    String(artifacts.status || '').toUpperCase() === 'RUNNING';
  const textPreview = multilinePreview(
    activity.visibleTextPreview || activity.recentTextPreview || '',
  );
  const events = buildEvents(activity);
  const hasLiveSignals =
    Boolean(activity.currentActivity) ||
    Boolean(activity.eventCount) ||
    Boolean(textPreview) ||
    Boolean(events.length) ||
    Boolean(tools.length);
  const statusText = compactText(
    activity.currentActivity ||
      (isRunning ? ASK_THINKING_LABEL : artifacts.status || 'ready'),
    140,
  );
  const trace = {
    visible: isRunning || hasLiveSignals,
    question: readQuestion(message),
    statusText,
    statusTimeText: formatTime(activity.lastEventAt || artifacts.startedAt),
    textPreview,
    metrics: buildMetrics(activity, tools.length),
    events,
    tools,
  };
  return trace;
};
