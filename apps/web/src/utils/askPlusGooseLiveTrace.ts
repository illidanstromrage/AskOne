import { buildRecordsFromPreviewData } from '@/components/pages/home/result/ResultDataUtils';
import { ASK_THINKING_LABEL } from './askThinkingCopy';
import { buildIntelligentReportGooseTrace } from './intelligentReportGooseTrace';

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

const previewRecordsSnippet = (records: Record<string, any>[]) =>
  records?.length ? JSON.stringify(records.slice(0, 5), null, 2) : '';

const completedOrPendingStatus = (value: any): AskPlusGooseTraceStatus =>
  value !== undefined ? 'completed' : 'pending';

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

const buildIntelligentReportReplayTrace = (
  message: any,
): AskPlusGooseLiveTrace | null => {
  const artifacts = readArtifacts(message);
  if (String(artifacts.kind || '') !== 'intelligent_report') return null;
  const runtimeMetrics = artifacts.runtimeMetrics || {};
  const chartConfig = artifacts.chartConfig || {};
  const sql = String(artifacts.sql || '').trim();
  const previewData = artifacts.previewData;
  const previewRecords = Array.isArray(previewData?.records)
    ? previewData.records
    : buildRecordsFromPreviewData(previewData);
  const status = String(artifacts.status || '').toUpperCase();
  const stage = String(artifacts.stage || '').toLowerCase();
  const processing = status === 'RUNNING' || Boolean(artifacts.processing);
  const steps = [
    runtimeMetrics.generate
      ? [
          {
            key: 'generate:metadata',
            title: 'askdata.metadata',
            kind: 'mcp',
            detail: '读取相关表、字段与模型上下文',
            durationMs: runtimeMetrics.generate?.steps?.metadataMs,
            status: completedOrPendingStatus(
              runtimeMetrics.generate?.steps?.metadataMs,
            ),
          },
          {
            key: 'generate:businessTerms',
            title: 'askdata.business_terms',
            kind: 'mcp',
            detail: '加载业务术语与口径映射',
            durationMs: runtimeMetrics.generate?.steps?.businessTermsMs,
            status: completedOrPendingStatus(
              runtimeMetrics.generate?.steps?.businessTermsMs,
            ),
          },
          {
            key: 'generate:sqlExamples',
            title: 'askdata.sql_examples',
            kind: 'mcp',
            detail: '参考历史 SQL 案例',
            durationMs: runtimeMetrics.generate?.steps?.sqlExamplesMs,
            status: completedOrPendingStatus(
              runtimeMetrics.generate?.steps?.sqlExamplesMs,
            ),
          },
          {
            key: 'generate:llmGenerate',
            title: 'llm.generate',
            kind: 'llm',
            detail: '组织 SQL 与说明',
            durationMs: runtimeMetrics.generate?.steps?.llmGenerateMs,
            status: completedOrPendingStatus(
              runtimeMetrics.generate?.steps?.llmGenerateMs,
            ),
          },
        ]
      : [],
    runtimeMetrics.preview
      ? [
          {
            key: 'preview:query',
            title: 'askdata.query',
            kind: 'mcp',
            detail: '执行只读 SQL 预览',
            durationMs: runtimeMetrics.preview?.steps?.queryMs,
            status: completedOrPendingStatus(
              runtimeMetrics.preview?.steps?.queryMs,
            ),
          },
        ]
      : [],
    runtimeMetrics.create
      ? [
          {
            key: 'create:auth',
            title: 'superset.auth.exchange',
            kind: 'mcp',
            detail: '连接 Superset 会话',
            durationMs: runtimeMetrics.create?.steps?.authMs,
            status: completedOrPendingStatus(
              runtimeMetrics.create?.steps?.authMs,
            ),
          },
          {
            key: 'create:dataset',
            title: 'superset.dataset.resolve',
            kind: 'mcp',
            detail: '解析当前数据源',
            durationMs: runtimeMetrics.create?.steps?.resolveDatasetMs,
            status: completedOrPendingStatus(
              runtimeMetrics.create?.steps?.resolveDatasetMs,
            ),
          },
          {
            key: 'create:chart',
            title: 'superset.chart.create',
            kind: 'mcp',
            detail: String(chartConfig.chartTitle || '智能报表图表'),
            durationMs: runtimeMetrics.create?.steps?.chartCreateMs,
            status: completedOrPendingStatus(
              runtimeMetrics.create?.steps?.chartCreateMs,
            ),
          },
          {
            key: 'create:dashboard',
            title: 'superset.dashboard.create',
            kind: 'mcp',
            detail: String(chartConfig.dashboardTitle || '智能报表'),
            durationMs: runtimeMetrics.create?.steps?.dashboardCreateMs,
            status: completedOrPendingStatus(
              runtimeMetrics.create?.steps?.dashboardCreateMs,
            ),
          },
          {
            key: 'create:link',
            title: 'superset.dashboard.add_chart',
            kind: 'mcp',
            detail: '将图表挂到报表布局',
            durationMs: runtimeMetrics.create?.steps?.dashboardLinkMs,
            status: completedOrPendingStatus(
              runtimeMetrics.create?.steps?.dashboardLinkMs,
            ),
          },
        ]
      : [],
  ].flat();
  if (!steps.length) return null;

  const currentActivity =
    status === 'FAILED'
      ? artifacts.error || '执行失败'
      : stage === 'created'
        ? '图表和报表已创建，结果继续留在 AskOne 展示'
        : stage === 'previewed'
          ? '预览数据已返回'
          : processing
            ? 'Goose 正在处理智能报表请求'
            : 'SQL 已生成，Goose 已返回候选结果';
  const textPreview =
    stage === 'created'
      ? `Dataset ID: ${artifacts.supersetDraft?.datasetId || '-'}\nChart ID: ${
          artifacts.supersetDraft?.chartId || '-'
        }\nDashboard ID: ${artifacts.supersetDraft?.dashboardId || '-'}`
      : stage === 'previewed'
        ? previewRecordsSnippet(previewRecords)
        : sql;
  const totalMs =
    Number(runtimeMetrics.generate?.totalMs || 0) +
    Number(runtimeMetrics.preview?.totalMs || 0) +
    Number(runtimeMetrics.create?.totalMs || 0);
  let traceStatus: 'failed' | 'in_progress' | 'completed' = 'completed';
  if (status === 'FAILED') traceStatus = 'failed';
  else if (processing) traceStatus = 'in_progress';

  return buildIntelligentReportGooseTrace({
    currentActivity,
    processing,
    question: String(artifacts.prompt || ''),
    startedAt: message?.created_at || artifacts.startedAt,
    status: traceStatus,
    steps,
    textPreview,
    totalMs,
  }).trace;
};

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
  const intelligentReportTrace = buildIntelligentReportReplayTrace(message);
  if (intelligentReportTrace) return intelligentReportTrace;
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
