import { humanizeExecutionToolLabel } from './askExecutionPresentation';

export type AskPlusExecutionProgressStatus =
  | 'pending'
  | 'active'
  | 'done'
  | 'failed';

export type AskPlusExecutionProgressStep = {
  key: string;
  label: string;
  description: string;
  status: AskPlusExecutionProgressStatus;
  details?: string[];
  occurredAt?: string;
};

export type AskPlusProcessingDisplayStep = AskPlusExecutionProgressStep & {
  displayTimeLabel: string;
  displayDelayMs: number;
};

export type AskPlusProcessingNotice = {
  visible?: boolean;
  title: string;
  summary: string;
  reassurance: string;
  nextStep: string;
};

export type AskPlusExecutionTimelineItem = {
  key: string;
  label: string;
  summary: string;
  status: AskPlusExecutionProgressStatus;
  timeText: string;
  durationText: string;
  details: string[];
  sql?: string;
  startedAt?: string;
  finishedAt?: string;
};

type BuildInput = {
  message?: any;
  execution?: any;
  toolLogs?: any[];
};

const normalizeStatus = (value: any) => String(value || '').toUpperCase();

const isDoneStatus = (status: string) =>
  ['SUCCEEDED', 'FINISHED', 'SUCCESS'].includes(status);

const isRunningStatus = (status: string) =>
  ['RUNNING', 'PROCESSING', 'STARTED'].includes(status);

const isQueuedStatus = (status: string) =>
  ['QUEUED', 'CREATED'].includes(status);

const readExecution = (input: BuildInput) =>
  input.execution || input.message?.execution || null;

const readArtifacts = (input: BuildInput) => input.message?.artifacts || {};

const readLiveActivity = (input: BuildInput) =>
  input.message?.artifacts?.liveActivity || null;

const mapGooseToolCallStatus = (toolCall: any) => {
  const status = normalizeStatus(toolCall?.status || toolCall?.state || '');
  if (['RUNNING', 'STARTED', 'PROCESSING', 'PENDING'].includes(status)) {
    return 'RUNNING';
  }
  if (
    ['FAILED', 'ERROR', 'CANCELLED', 'CANCELED', 'STOPPED'].includes(status)
  ) {
    return 'FAILED';
  }
  if (
    ['SUCCEEDED', 'SUCCESS', 'FINISHED', 'COMPLETED', 'COMPLETE'].includes(
      status,
    )
  ) {
    return 'SUCCEEDED';
  }
  if (toolCall?.result?.ok === false || toolCall?.result?.error)
    return 'FAILED';
  if (toolCall?.result) return 'SUCCEEDED';
  return 'RUNNING';
};

const readToolLogs = (input: BuildInput) => {
  if (Array.isArray(input.toolLogs)) return input.toolLogs;
  if (Array.isArray(input.message?.toolLogs)) return input.message.toolLogs;
  const toolCalls = input.message?.artifacts?.toolCalls;
  if (!Array.isArray(toolCalls)) return [];
  return toolCalls.map((toolCall: any) => ({
    toolName: toolCall.name,
    status: mapGooseToolCallStatus(toolCall),
    latencyMs: toolCall.latencyMs || toolCall.durationMs,
    startedAt: toolCall.startedAt,
    finishedAt: toolCall.finishedAt,
    argumentsSummary: toolCall.arguments || toolCall.rawInput || {},
    outputArtifactIds: toolCall?.result?.data?.artifacts?.map(
      (artifact: any) => artifact.id || artifact.artifactId,
    ),
    resultSummary: toolCall?.result?.data,
    error: toolCall?.result?.error ? { message: toolCall.result.error } : null,
  }));
};

const readAttachmentCount = (execution: any, artifacts: any) => {
  const inputContext = execution?.inputContext || {};
  const fromContext = Number(inputContext.attachmentCount || 0);
  if (fromContext > 0) return fromContext;
  if (Array.isArray(inputContext.attachments))
    return inputContext.attachments.length;
  if (Array.isArray(artifacts.attachments)) return artifacts.attachments.length;
  return 0;
};

const readInputContext = (execution: any) => execution?.inputContext || {};

const compactDetail = (value: any, limit = 120) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}...`;
};

const compactJsonValue = (value: any, limit = 160) => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return compactDetail(value, limit);
  try {
    return compactDetail(JSON.stringify(value), limit);
  } catch {
    return compactDetail(String(value), limit);
  }
};

const readNestedErrorText = (value: any): string => {
  if (!value) return '';
  if (typeof value !== 'string') {
    return value?.message || value?.details || compactJsonValue(value, 300);
  }
  try {
    const parsed = JSON.parse(value);
    return [parsed.message, parsed.details, parsed.originalSql]
      .filter(Boolean)
      .join(' ');
  } catch {
    return value;
  }
};

const humanizeToolError = (value: any) => {
  const text = readNestedErrorText(value);
  if (!text) return '';
  if (/table ['"]?[^'"]+['"]? not found/i.test(text)) {
    return '当前项目未找到相关表，已继续尝试其他可用模型。';
  }
  if (/INVALID_SQL|SQL_PLANNING|查询服务返回 HTTP 400/i.test(text)) {
    return '查询语句未通过校验，已继续尝试其他可用方式。';
  }
  if (/timeout|timed out/i.test(text)) {
    return '工具执行超时，已继续处理可用结果。';
  }
  if (/permission|denied|unauthorized|forbidden/i.test(text)) {
    return '当前权限不足，无法完成该工具步骤。';
  }
  return compactDetail(text, 120);
};

const toFiniteNumber = (value: any) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const formatLatency = (value: any) => {
  const ms = toFiniteNumber(value);
  if (ms === null || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
};

export const formatAskPlusTimelineTime = (value: any) => {
  const text = String(value || '');
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
};

const readStartedAt = (value: any) =>
  value?.startedAt ||
  value?.createdAt ||
  value?.timestamp ||
  value?.receivedAt ||
  value?._askoneReceivedAt ||
  '';

const readFinishedAt = (value: any) =>
  value?.finishedAt || value?.completedAt || value?.endedAt || '';

const runningContextDetails = ({
  execution,
  artifacts,
  attachmentCount,
}: {
  execution: any;
  artifacts: any;
  attachmentCount: number;
}) => {
  const inputContext = readInputContext(execution);
  const enabledTools = Array.isArray(inputContext.enabledTools)
    ? inputContext.enabledTools
    : [];
  return [
    inputContext.question
      ? `问题：${compactDetail(inputContext.question, 80)}`
      : '',
    attachmentCount > 0 ? `附件 ${attachmentCount} 个` : '',
    enabledTools.length ? `可用工具 ${enabledTools.length} 个` : '',
    inputContext.runtimeKey || artifacts.trace?.runtimeKey
      ? `运行时：${inputContext.runtimeKey || artifacts.trace?.runtimeKey}`
      : '',
    inputContext.payloadBuildStatus
      ? `上下文构建：${inputContext.payloadBuildStatus}`
      : '',
  ].filter(Boolean);
};

const humanizeToolLabel = (tool: any, index: number) =>
  humanizeExecutionToolLabel(tool, index);

const latestTool = (tools: any[]) => tools[tools.length - 1] || null;

const readToolInput = (tool: any) =>
  tool?.argumentsSummary || tool?.arguments || tool?.input || {};

const summarizeToolInput = (tool: any) => {
  const input = readToolInput(tool);
  const details: string[] = [];
  if (input?.sql) details.push(`SQL：${compactDetail(input.sql, 180)}`);
  if (input?.question)
    details.push(`问题：${compactDetail(input.question, 120)}`);
  if (input?.query && !input?.question) {
    details.push(`查询：${compactDetail(input.query, 120)}`);
  }
  if (input?.filename)
    details.push(`文件：${compactDetail(input.filename, 80)}`);
  if (input?.path) details.push(`路径：${compactDetail(input.path, 100)}`);
  if (input?.prompt && !input?.question) {
    details.push(`提示：${compactDetail(input.prompt, 120)}`);
  }
  return details;
};

const readToolSql = (tool: any) => {
  const input = readToolInput(tool);
  return input?.sql || tool?.sql || tool?.executedSql || '';
};

const summarizeToolResult = (tool: any) => {
  const details: string[] = [];
  const latency = formatLatency(tool?.latencyMs || tool?.durationMs);
  if (latency) details.push(`耗时：${latency}`);
  if (Array.isArray(tool?.outputArtifactIds) && tool.outputArtifactIds.length) {
    details.push(`产物：${tool.outputArtifactIds.length} 个`);
  }
  if (tool?.resultSummary && Object.keys(tool.resultSummary).length) {
    details.push(`结果：${compactJsonValue(tool.resultSummary, 160)}`);
  }
  const error = tool?.error?.message || tool?.error || tool?.result?.error;
  if (error) details.push(`错误：${humanizeToolError(error)}`);
  return details;
};

const buildToolDetails = (tools: any[]) => {
  const attempts = tools.length > 1 ? [`尝试：${tools.length} 次`] : [];
  const tool = latestTool(tools);
  if (!tool) return attempts;
  return [
    ...attempts,
    ...summarizeToolInput(tool),
    ...summarizeToolResult(tool),
  ].slice(0, 5);
};

const toolStatus = (
  tool: any,
  executionStatus: string,
  recoveredByLaterSuccess = false,
): AskPlusExecutionProgressStatus => {
  const status = normalizeStatus(tool?.status);
  if (isRunningStatus(status)) return 'active';
  if (
    ['SUCCEEDED', 'SUCCESS', 'FINISHED', 'COMPLETED', 'COMPLETE'].includes(
      status,
    )
  ) {
    return 'done';
  }
  if (
    ['FAILED', 'ERROR', 'CANCELLED', 'CANCELED', 'STOPPED'].includes(status)
  ) {
    return recoveredByLaterSuccess ? 'done' : 'failed';
  }
  if (tool?.result?.ok === false || tool?.result?.error) {
    return recoveredByLaterSuccess ? 'done' : 'failed';
  }
  if (tool?.result) return 'done';
  if (isRunningStatus(executionStatus)) return 'active';
  return 'pending';
};

const buildToolSteps = (
  toolLogs: any[],
  executionStatus: string,
): AskPlusExecutionProgressStep[] => {
  const labels = toolLogs.map((tool, index) => humanizeToolLabel(tool, index));
  const labelCounts = labels.reduce((counts, label) => {
    counts.set(label, (counts.get(label) || 0) + 1);
    return counts;
  }, new Map<string, number>());
  const seenLabels = new Map<string, number>();
  const executionSucceeded = isDoneStatus(executionStatus);

  return toolLogs.map((tool, index) => {
    const label = labels[index];
    const occurrence = (seenLabels.get(label) || 0) + 1;
    seenLabels.set(label, occurrence);
    const hasLaterSuccess =
      executionSucceeded &&
      toolLogs
        .slice(index + 1)
        .some(
          (nextTool, nextIndex) =>
            labels[index + 1 + nextIndex] === label &&
            [
              'SUCCEEDED',
              'SUCCESS',
              'FINISHED',
              'COMPLETED',
              'COMPLETE',
            ].includes(normalizeStatus(nextTool?.status)),
        );
    const status = toolStatus(tool, executionStatus, hasLaterSuccess);
    const displayLabel =
      (labelCounts.get(label) || 0) > 1 ? `${label} ${occurrence}` : label;
    return {
      key: `tool:${tool?.id || tool?.toolCallId || tool?.toolName || label}:${index}`,
      label: displayLabel,
      description: '',
      status,
      details: buildToolDetails([tool]),
      occurredAt: readStartedAt(tool) || readFinishedAt(tool),
    };
  });
};

const buildLiveActivityStep = (activity: any) => {
  if (!activity) return null;
  const eventCount = Number(activity.eventCount || 0);
  const textChunkCount = Number(activity.textChunkCount || 0);
  const toolEventCount = Number(activity.toolEventCount || 0);
  const lastEventAt = activity.lastEventAt ? String(activity.lastEventAt) : '';
  const currentActivity = String(activity.currentActivity || '').trim();
  const hasMeaningfulActivity =
    eventCount > 0 ||
    textChunkCount > 0 ||
    toolEventCount > 0 ||
    Boolean(lastEventAt) ||
    (currentActivity && currentActivity !== '正在建立执行通道');
  if (!hasMeaningfulActivity) return null;
  const details = [
    eventCount ? `已收到 ${eventCount} 个运行事件` : '',
    textChunkCount ? `文本生成片段 ${textChunkCount} 个` : '',
    toolEventCount ? `工具事件 ${toolEventCount} 个` : '',
    lastEventAt ? `最近活动：${lastEventAt}` : '',
  ].filter(Boolean);
  return {
    key: 'activity:goose',
    label: compactDetail(currentActivity || '正在执行', 40),
    description: '',
    status: 'active' as AskPlusExecutionProgressStatus,
    details,
    occurredAt: lastEventAt,
  };
};

const groupTimelineToolLogs = (toolLogs: any[]) => {
  const groups: Array<{ label: string; tools: any[]; firstIndex: number }> = [];
  toolLogs.forEach((tool, index) => {
    const label = humanizeToolLabel(tool, index);
    const lastGroup = groups[groups.length - 1];
    if (lastGroup?.label === label) {
      lastGroup.tools.push(tool);
      return;
    }
    groups.push({ label, tools: [tool], firstIndex: index });
  });
  return groups;
};

const toolAttemptFailed = (tool: any) =>
  ['FAILED', 'ERROR', 'CANCELLED', 'CANCELED', 'STOPPED'].includes(
    normalizeStatus(tool?.status),
  ) ||
  tool?.result?.ok === false ||
  Boolean(tool?.result?.error || tool?.error);

const toolAttemptSucceeded = (tool: any) =>
  ['SUCCEEDED', 'SUCCESS', 'FINISHED', 'COMPLETED', 'COMPLETE'].includes(
    normalizeStatus(tool?.status),
  ) || Boolean(tool?.result);

const timelineGroupStatus = (
  tools: any[],
  executionStatus: string,
): AskPlusExecutionProgressStatus => {
  if (tools.some((tool) => isRunningStatus(normalizeStatus(tool?.status)))) {
    return 'active';
  }
  if (tools.some(toolAttemptSucceeded)) return 'done';
  if (tools.some(toolAttemptFailed)) return 'failed';
  if (isRunningStatus(executionStatus)) return 'active';
  return 'pending';
};

const sumKnownLatency = (tools: any[]) => {
  const latencies = tools.map((tool) =>
    toFiniteNumber(tool?.latencyMs || tool?.durationMs),
  );
  if (latencies.some((latency) => latency === null)) return null;
  return latencies.reduce((total, latency) => total + (latency || 0), 0);
};

export const buildAskPlusExecutionProgress = (
  input: BuildInput,
): AskPlusExecutionProgressStep[] => {
  const execution = readExecution(input);
  const artifacts = readArtifacts(input);
  const toolLogs = readToolLogs(input);
  const liveActivity = readLiveActivity(input);
  const executionStatus = normalizeStatus(
    execution?.status || artifacts.status || '',
  );
  const attachmentCount = readAttachmentCount(execution, artifacts);
  const isRunning = isRunningStatus(executionStatus);
  const executionStartedAt =
    readStartedAt(execution) ||
    artifacts.startedAt ||
    artifacts.started_at ||
    input.message?.createdAt ||
    input.message?.created_at ||
    '';
  const executionFinishedAt =
    readFinishedAt(execution) ||
    artifacts.finishedAt ||
    artifacts.finished_at ||
    '';
  const liveActivityAt = liveActivity?.lastEventAt || '';
  const latestToolAt =
    [...toolLogs]
      .reverse()
      .map((tool) => readFinishedAt(tool) || readStartedAt(tool))
      .find(Boolean) || '';

  if (isQueuedStatus(executionStatus)) {
    return [
      {
        key: 'queued',
        label: '等待开始',
        description: '前面任务完成后会自动开始本轮分析。',
        status: 'active',
        occurredAt: executionStartedAt,
      },
      {
        key: 'intent',
        label: '理解问题',
        description: '确认目标、上下文和可用能力。',
        status: 'pending',
      },
      {
        key: 'answer',
        label: '整理结果',
        description: '汇总可展示的结论、证据和下一步建议。',
        status: 'pending',
      },
    ];
  }

  const steps: AskPlusExecutionProgressStep[] = [
    {
      key: 'intent',
      label: '理解问题',
      description: '确认目标、上下文和可用能力。',
      status: executionStatus ? 'done' : 'active',
      occurredAt: executionStartedAt,
      details:
        isRunning || attachmentCount > 0
          ? runningContextDetails({ execution, artifacts, attachmentCount })
          : undefined,
    },
  ];

  const toolSteps = buildToolSteps(toolLogs, executionStatus);
  steps.push(...toolSteps);

  const hasActiveTool = toolSteps.some((step) => step.status === 'active');
  const liveActivityStep =
    isRunning && !toolSteps.length ? buildLiveActivityStep(liveActivity) : null;
  if (liveActivityStep) steps.push(liveActivityStep);
  if (isRunning && !toolSteps.length) {
    if (!liveActivityStep) {
      steps.push({
        key: 'waiting-goose',
        label: '已接收任务',
        description: '任务已接收，等待运行事件返回。',
        status: 'active',
        details: ['收到运行事件后，会更新当前进度。'],
        occurredAt: executionStartedAt,
      });
    }
  }

  steps.push({
    key: 'answer',
    label: '整理结果',
    description: '汇总结论、证据、风险提示和可继续追问的问题。',
    status:
      executionStatus === 'FAILED'
        ? 'failed'
        : isDoneStatus(executionStatus)
          ? 'done'
          : isRunning && !hasActiveTool && toolSteps.length > 0
            ? 'active'
            : 'pending',
    details:
      isRunning && !hasActiveTool && toolSteps.length > 0
        ? ['工具已返回，正在整理结论、证据、风险和下一步。']
        : undefined,
    occurredAt: executionFinishedAt || liveActivityAt || latestToolAt,
  });

  return steps;
};

const PROCESSING_ACCEPTED_STEP: AskPlusExecutionProgressStep = {
  key: 'accepted',
  label: '梳理上下文和可用工具',
  description: '确认可用数据、工具和执行路径。',
  status: 'active',
};

const isCoreDisplayStep = (step: AskPlusExecutionProgressStep) =>
  ['queued', 'intent', 'answer'].includes(step.key);

const activeDisplayPhrase = (step?: AskPlusExecutionProgressStep) => {
  if (!step) return '正在处理任务';
  if (step.key === 'intent') return '正在梳理问题';
  if (step.key === 'waiting-goose' || step.key === 'accepted') {
    return '正在梳理问题';
  }
  if (step.key === 'answer') return '正在组织回答';
  if (step.key === 'queued') return '等待开始';
  return '正在梳理问题';
};

const buildAcceptedDisplayStep = (
  middleSteps: AskPlusExecutionProgressStep[],
): AskPlusExecutionProgressStep => {
  const activeStep =
    middleSteps.find((step) => step.status === 'active') ||
    middleSteps.find((step) => step.status === 'failed') ||
    middleSteps[middleSteps.length - 1];
  const status = activeStep?.status || PROCESSING_ACCEPTED_STEP.status;
  const details = (activeStep?.details || []).slice(0, 2);
  const eventDetail = details.find((detail) =>
    /运行事件|文本生成片段|工具事件|已收到/.test(detail),
  );
  return {
    ...PROCESSING_ACCEPTED_STEP,
    status,
    description: '确认可用数据、工具和执行路径。',
    occurredAt: activeStep?.occurredAt,
    details: details
      .filter((detail) => detail !== eventDetail)
      .filter((detail) => !/^SQL：/.test(detail))
      .slice(0, 1),
  };
};

const isMeaningfulProcessingStep = (step: AskPlusExecutionProgressStep) => {
  if (step.status === 'pending') return false;
  if (step.key === 'waiting-goose') {
    const text = [step.label, step.description, ...(step.details || [])].join(
      '\n',
    );
    return /已收到\s*\d*\s*个?运行事件|文本生成片段|工具事件/.test(text);
  }
  if (step.key === 'activity:goose') {
    const details = step.details || [];
    if (details.length) return true;
    return !['已接收任务', '正在建立执行通道'].includes(step.label);
  }
  return true;
};

const stepIndicatesAnswerStage = (step: AskPlusExecutionProgressStep) => {
  if (step.key === 'answer') return step.status !== 'pending';
  if (step.key !== 'activity:goose') return false;
  const details = (step.details || []).join('\n');
  return /文本生成片段/.test(details) || /组织回答|生成回答/.test(step.label);
};

const withProcessingDisplayMeta = (
  steps: AskPlusExecutionProgressStep[],
): AskPlusProcessingDisplayStep[] => {
  const activeIndex = getAskPlusProcessingActiveIndex(steps);
  return steps.map((step, index) => {
    const timedStep = {
      ...step,
      displayDelayMs: index * 160,
    };
    const displayTimeLabel = formatAskPlusTimelineTime(step.occurredAt);
    if (displayTimeLabel) return { ...timedStep, displayTimeLabel };
    if (step.status === 'done') {
      return { ...timedStep, displayTimeLabel: '' };
    }
    if (step.status === 'failed') {
      return { ...timedStep, displayTimeLabel: '出错' };
    }
    return {
      ...timedStep,
      displayTimeLabel:
        index === activeIndex || activeIndex === -1 ? '现在' : '',
    };
  });
};

export const getAskPlusProcessingActiveIndex = (
  steps: AskPlusExecutionProgressStep[],
) =>
  steps.reduce(
    (latest, step, index) => (step.status === 'active' ? index : latest),
    -1,
  );

export const buildAskPlusProcessingDisplaySteps = (
  steps: AskPlusExecutionProgressStep[],
): AskPlusProcessingDisplayStep[] => {
  const baseSteps = steps.length
    ? steps
    : [
        {
          key: 'intent',
          label: '理解问题',
          description: '确认目标、上下文和可用能力。',
          status: 'active' as AskPlusExecutionProgressStatus,
        },
        {
          key: 'answer',
          label: '整理结果',
          description: '汇总结论、证据和下一步建议。',
          status: 'pending' as AskPlusExecutionProgressStatus,
        },
      ];
  const intentStep = baseSteps.find((step) => step.key === 'intent');
  const answerStep = baseSteps.find((step) => step.key === 'answer');
  const meaningfulMiddleSteps = baseSteps
    .filter((step) => !isCoreDisplayStep(step))
    .filter(isMeaningfulProcessingStep);
  const answerReached =
    Boolean(answerStep && answerStep.status !== 'pending') ||
    meaningfulMiddleSteps.some(stepIndicatesAnswerStage);
  const answerSourceStep = meaningfulMiddleSteps.find(stepIndicatesAnswerStage);
  const acceptedReached = meaningfulMiddleSteps.length > 0 || answerReached;
  const acceptedStep = meaningfulMiddleSteps.length
    ? buildAcceptedDisplayStep(meaningfulMiddleSteps)
    : PROCESSING_ACCEPTED_STEP;
  const displaySteps: AskPlusExecutionProgressStep[] = [
    {
      ...(intentStep || {
        key: 'intent',
        label: '理解问题',
        description: '确认目标、上下文和可用能力。',
        status: 'active' as AskPlusExecutionProgressStatus,
      }),
      label: '收到问题，先确认目标',
      description: '确认目标和上下文。',
      status: acceptedReached
        ? ('done' as AskPlusExecutionProgressStatus)
        : intentStep?.status === 'failed'
          ? ('failed' as AskPlusExecutionProgressStatus)
          : ('active' as AskPlusExecutionProgressStatus),
    },
  ];

  if (acceptedReached) {
    displaySteps.push({
      ...acceptedStep,
      status: answerReached
        ? acceptedStep.status === 'failed'
          ? ('failed' as AskPlusExecutionProgressStatus)
          : ('done' as AskPlusExecutionProgressStatus)
        : acceptedStep.status === 'failed'
          ? ('failed' as AskPlusExecutionProgressStatus)
          : ('active' as AskPlusExecutionProgressStatus),
    });
  }

  if (answerReached) {
    const finalAnswerStep = answerStep || {
      key: 'answer',
      label: '组织回答，准备给出结论',
      description: '把结论、证据和风险整理清楚。',
      status: 'active' as AskPlusExecutionProgressStatus,
    };
    displaySteps.push({
      ...finalAnswerStep,
      label: '组织回答，准备给出结论',
      description:
        finalAnswerStep.status === 'active'
          ? '正在把结论、证据和风险整理清楚。'
          : '把结论、证据和风险整理清楚。',
      occurredAt: finalAnswerStep.occurredAt || answerSourceStep?.occurredAt,
      status:
        finalAnswerStep.status === 'pending'
          ? ('active' as AskPlusExecutionProgressStatus)
          : finalAnswerStep.status,
    });
  }

  return withProcessingDisplayMeta(displaySteps);
};

export const buildAskPlusExecutionTimeline = (
  input: BuildInput,
): AskPlusExecutionTimelineItem[] => {
  const execution = readExecution(input);
  const artifacts = readArtifacts(input);
  const toolLogs = readToolLogs(input);
  const liveActivity = readLiveActivity(input);
  const executionStatus = normalizeStatus(
    execution?.status || artifacts.status || '',
  );
  if (!execution && !executionStatus && !toolLogs.length && !liveActivity) {
    return [];
  }
  const isRunning = isRunningStatus(executionStatus);
  const executionFailed = executionStatus === 'FAILED';
  const executionStartedAt = readStartedAt(execution) || artifacts.startedAt;
  const executionFinishedAt =
    readFinishedAt(execution) || artifacts.finishedAt || artifacts.finished_at;

  const items: AskPlusExecutionTimelineItem[] = [
    {
      key: 'intent',
      label: '理解问题',
      summary: '确认目标、上下文和可用能力。',
      status: executionStatus ? 'done' : 'active',
      timeText: formatAskPlusTimelineTime(executionStartedAt),
      durationText: '',
      details: runningContextDetails({
        execution,
        artifacts,
        attachmentCount: readAttachmentCount(execution, artifacts),
      }),
      startedAt: executionStartedAt,
    },
  ];

  const toolGroups = groupTimelineToolLogs(toolLogs);
  const labels = toolGroups.map((group) => group.label);
  const labelCounts = labels.reduce((counts, label) => {
    counts.set(label, (counts.get(label) || 0) + 1);
    return counts;
  }, new Map<string, number>());
  const seenLabels = new Map<string, number>();

  toolGroups.forEach((group) => {
    const label = group.label;
    const occurrence = (seenLabels.get(label) || 0) + 1;
    seenLabels.set(label, occurrence);
    const displayLabel =
      (labelCounts.get(label) || 0) > 1 ? `${label} ${occurrence}` : label;
    const tools = group.tools;
    const firstTool = tools[0];
    const latest = latestTool(tools);
    const status = timelineGroupStatus(tools, executionStatus);
    const startedAt = readStartedAt(firstTool);
    const finishedAt = readFinishedAt(latest);
    const sql = readToolSql(latest);
    const failedCount = tools.filter(toolAttemptFailed).length;
    const totalLatency = sumKnownLatency(tools);
    const details = [
      tools.length > 1 ? `尝试：${tools.length} 次` : '',
      failedCount > 0 ? `失败：${failedCount} 次` : '',
      ...summarizeToolInput(latest),
      ...summarizeToolResult(latest),
    ].filter(Boolean);
    items.push({
      key: `tool:${firstTool?.id || firstTool?.toolCallId || firstTool?.toolName || group.firstIndex}`,
      label: displayLabel,
      summary:
        status === 'active'
          ? '正在处理，返回后会补充结果摘要。'
          : status === 'failed'
            ? '该步骤失败，已保留错误摘要。'
            : tools.length > 1
              ? '已完成多次尝试，保留最近一次有效摘要。'
              : '已完成，保留关键摘要。',
      status,
      timeText: formatAskPlusTimelineTime(startedAt || finishedAt),
      durationText:
        totalLatency === null
          ? formatLatency(latest?.latencyMs || latest?.durationMs)
          : formatLatency(totalLatency),
      details,
      sql,
      startedAt,
      finishedAt,
    });
  });

  if (
    isRunning &&
    liveActivity &&
    Number(liveActivity.textChunkCount || 0) > 0
  ) {
    items.push({
      key: 'answer:streaming',
      label: '整理结果',
      summary: '正在整理结论、证据和下一步建议。',
      status: 'active',
      timeText: formatAskPlusTimelineTime(liveActivity.lastEventAt),
      durationText: '',
      details: [
        liveActivity.textChunkCount
          ? `文本生成片段 ${liveActivity.textChunkCount} 个`
          : '',
      ].filter(Boolean),
      startedAt: liveActivity.lastEventAt,
    });
  } else if (!isRunning) {
    items.push({
      key: 'answer',
      label: executionFailed ? '整理失败信息' : '整理结果',
      summary: executionFailed
        ? '执行未完成，保留失败原因和已完成步骤。'
        : '汇总结论、证据、风险提示和可继续追问的问题。',
      status: executionFailed ? 'failed' : 'done',
      timeText: formatAskPlusTimelineTime(executionFinishedAt),
      durationText: formatLatency(execution?.latencyMs || artifacts.latencyMs),
      details: [],
      startedAt: executionFinishedAt,
    });
  }

  return items.sort((a, b) => {
    if (a.key === 'intent') return -1;
    if (b.key === 'intent') return 1;
    const aTime = Date.parse(a.startedAt || '');
    const bTime = Date.parse(b.startedAt || '');
    if (Number.isFinite(aTime) && Number.isFinite(bTime)) return aTime - bTime;
    if (Number.isFinite(aTime)) return -1;
    if (Number.isFinite(bTime)) return 1;
    return 0;
  });
};

export const buildAskPlusProcessingNotice = (
  steps: AskPlusExecutionProgressStep[] = [],
): AskPlusProcessingNotice => {
  const activeStep =
    steps.find((step) => step.status === 'active') ||
    steps.find((step) => step.status === 'pending') ||
    steps[steps.length - 1];
  const doneCount = steps.filter((step) => step.status === 'done').length;
  const totalCount = steps.length || 1;
  const activePhrase = activeDisplayPhrase(activeStep);

  return {
    visible: true,
    title: '正在思考',
    summary: `${activePhrase}，我会把能公开展示的进展轻轻更新在这里。`,
    reassurance: `不用守着，已完成 ${doneCount}/${totalCount} 个可见步骤；完成后会把结论、证据和风险一起整理出来。`,
    nextStep:
      activeStep?.key === 'answer'
        ? '下一步会收束结论、证据、风险和可继续追问的问题。'
        : '下一步会继续查找证据，并把结论整理成可阅读的回答。',
  };
};
