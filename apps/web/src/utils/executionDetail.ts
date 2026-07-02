import { humanizeExecutionToolLabel } from './askExecutionPresentation';

export type ExecutionDetailStep = {
  key: string;
  kind: 'stage' | 'tool';
  title: string;
  status: string;
  sequence?: number;
  provider?: string;
  summary?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  latencyMs?: number | null;
  timingNote?: string;
  impact?: string;
  isKeyStep?: boolean;
  input?: any;
  output?: any;
  error?: any;
  outputArtifactIds?: string[];
};

const SENSITIVE_KEY_RE =
  /password|token|secret|credential|authorization|apiKey/i;

const toIso = (value: any) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const addMs = (value: any, latencyMs?: number | null) => {
  const startedAt = toIso(value);
  if (!startedAt || latencyMs === undefined || latencyMs === null) return null;
  return new Date(new Date(startedAt).getTime() + latencyMs).toISOString();
};

const toFiniteNumber = (value: any) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const isCloseMs = (left: number, right: number) => Math.abs(left - right) <= 5;

const normalizeToolText = (value: any) =>
  String(value || '')
    .replace(/^askone__/, 'askdata.')
    .replace(/__/g, '.')
    .toLowerCase();

const humanizeToolName = (tool: any, index: number) =>
  humanizeExecutionToolLabel(tool, index);

const readExecutionMeta = (tool: any) =>
  tool?.argumentsSummary?._execution || tool?._execution || {};

const readSequence = (value: any, fallback: number) => {
  const sequence = Number(
    value?.sequence ?? value?.orderIndex ?? value?.order ?? fallback,
  );
  return Number.isFinite(sequence) ? sequence : fallback;
};

const readToolStartedAt = (tool: any) =>
  toIso(
    tool?.startedAt ||
      tool?.startTime ||
      readExecutionMeta(tool)?.startedAt ||
      tool?.createdAt,
  );

const readToolFinishedAt = (tool: any, latencyMs?: number | null) =>
  toIso(
    tool?.finishedAt ||
      tool?.endTime ||
      readExecutionMeta(tool)?.finishedAt ||
      addMs(tool?.createdAt, latencyMs),
  );

const compactText = (value: any, limit = 260) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  return text.length > limit ? `${text.slice(0, limit)}...[truncated]` : text;
};

const compactToolInput = (input: any) => {
  const value = sanitizeExecutionDetailValue(input || {});
  const result: Record<string, any> = {};
  if (value.sql) result.sql = compactText(value.sql, 800);
  if (value.question) result.question = compactText(value.question);
  if (value.query) result.query = compactText(value.query);
  if (value.filename) result.filename = value.filename;
  if (value.path) result.path = value.path;
  if (value.code) result.codeSummary = compactText(value.code, 420);
  if (value.prompt && !result.question) {
    result.prompt = compactText(value.prompt, 260);
  }
  return Object.keys(result).length ? result : {};
};

const compactToolOutput = (tool: any) => {
  const artifactIds = Array.isArray(tool?.outputArtifactIds)
    ? tool.outputArtifactIds
    : [];
  const result = sanitizeExecutionDetailValue(tool?.resultSummary || {});
  return {
    ...(artifactIds.length ? { outputArtifactIds: artifactIds } : {}),
    ...(result && Object.keys(result).length ? result : {}),
  };
};

const summarizeError = (error: any) => {
  if (!error) return null;
  const value = sanitizeExecutionDetailValue(error);
  if (typeof value === 'string') return { message: compactText(value, 800) };
  return {
    ...value,
    ...(value.message ? { message: compactText(value.message, 800) } : {}),
  };
};

const describeFailureImpact = (status: string, executionStatus?: string) => {
  if (String(status || '').toUpperCase() !== 'FAILED') return undefined;
  const normalizedExecution = String(executionStatus || '').toUpperCase();
  if (normalizedExecution === 'SUCCEEDED') {
    return '该工具尝试失败，但本轮最终已完成；不会影响后续对话，可继续追问。';
  }
  if (normalizedExecution === 'FAILED') {
    return '该工具失败导致本轮未完成；不会污染后续会话，但需要重新提问或调整输入后再试。';
  }
  return '这是一次工具尝试失败；系统仍可继续后续步骤，最终影响以本轮执行状态为准。';
};

const isRecoveredInternalSetupFailure = (
  tool: any,
  executionStatus?: string | null,
) => {
  if (String(executionStatus || '').toUpperCase() !== 'SUCCEEDED') return false;
  if (String(tool?.status || '').toUpperCase() !== 'FAILED') return false;
  const normalized = normalizeToolText(
    [tool?.toolName, tool?.toolId, tool?.name, tool?.providerId]
      .filter(Boolean)
      .join(' '),
  );
  return /\bload.skill\b|\bload_skill\b|\bskills.load_skill\b/.test(normalized);
};

const shouldSuppressStageLatency = (
  stage: any,
  stages: any[],
  executionLatencyMs?: number | null,
) => {
  const latency = toFiniteNumber(stage?.meta?.latencyMs);
  const executionLatency = toFiniteNumber(executionLatencyMs);
  if (latency === null || executionLatency === null) return false;
  if (!isCloseMs(latency, executionLatency)) return false;
  const timedStages = stages
    .map((item) => toFiniteNumber(item?.meta?.latencyMs))
    .filter((value): value is number => value !== null);
  if (timedStages.length < 2) return false;
  return timedStages.filter((value) => isCloseMs(value, latency)).length >= 2;
};

export const normalizeExecutionStages = (
  stages: any[] = [],
  executionLatencyMs?: number | null,
) =>
  (Array.isArray(stages) ? stages : []).map((stage) => {
    if (!shouldSuppressStageLatency(stage, stages, executionLatencyMs)) {
      return stage;
    }
    return {
      ...stage,
      meta: {
        ...(stage.meta || {}),
        latencyMs: undefined,
        latencyNote: '单步耗时未上报，已展示整次执行耗时',
      },
    };
  });

export const sanitizeExecutionDetailValue = (value: any): any => {
  if (Array.isArray(value)) return value.map(sanitizeExecutionDetailValue);
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && value.length > 2000) {
      return `${value.slice(0, 2000)}...[truncated]`;
    }
    return value;
  }
  return Object.entries(value).reduce(
    (record: Record<string, any>, [key, item]) => {
      if (SENSITIVE_KEY_RE.test(key)) {
        record[key] = '[REDACTED]';
        return record;
      }
      if (key === 'contentBase64') {
        record[key] = '[OMITTED_BASE64]';
        return record;
      }
      record[key] = sanitizeExecutionDetailValue(item);
      return record;
    },
    {},
  );
};

export const buildExecutionDetailSteps = ({
  stages = [],
  toolLogs = [],
  executionLatencyMs,
  executionStatus,
}: {
  stages?: any[];
  toolLogs?: any[];
  executionLatencyMs?: number | null;
  executionStatus?: string | null;
} = {}): ExecutionDetailStep[] => {
  const normalizedStages = normalizeExecutionStages(stages, executionLatencyMs);
  const stageSteps = normalizedStages.map((stage: any, index: number) => {
    const latencyMs =
      stage?.meta?.latencyMs === undefined ? null : stage.meta.latencyMs;
    const sequence = readSequence(stage, index + 1);
    return {
      key: `stage:${stage.key || stage.label || index}`,
      kind: 'stage' as const,
      title: String(stage.label || stage.key || `阶段 ${index + 1}`),
      status: String(stage.status || 'UNKNOWN'),
      sequence,
      summary: stage.detail || undefined,
      startedAt: toIso(stage.startedAt || stage.meta?.startedAt),
      finishedAt: toIso(stage.finishedAt || stage.meta?.finishedAt),
      latencyMs,
      timingNote: stage.meta?.latencyNote,
      output: sanitizeExecutionDetailValue(stage.meta || {}),
      error: stage.error ? sanitizeExecutionDetailValue(stage.error) : null,
    };
  });

  const toolSteps = (Array.isArray(toolLogs) ? toolLogs : []).map(
    (tool: any, index: number) => {
      const latencyMs =
        tool?.latencyMs === undefined || tool?.latencyMs === null
          ? null
          : Number(tool.latencyMs);
      const executionMeta = readExecutionMeta(tool);
      const sequence = readSequence(executionMeta, index + 1);
      const startedAt = readToolStartedAt(tool);
      const finishedAt = readToolFinishedAt(tool, latencyMs);
      const isKeyStep = !isRecoveredInternalSetupFailure(tool, executionStatus);
      return {
        key: String(tool.id || `tool:${index}`),
        kind: 'tool' as const,
        title: humanizeToolName(tool, index),
        status: String(tool.status || 'UNKNOWN'),
        sequence,
        provider: [tool.providerId, tool.providerVersion]
          .filter(Boolean)
          .join('@'),
        startedAt,
        finishedAt,
        latencyMs,
        timingNote: undefined,
        impact: describeFailureImpact(tool.status, executionStatus || null),
        isKeyStep,
        input: compactToolInput(tool.argumentsSummary || {}),
        output: compactToolOutput(tool),
        error: summarizeError(tool.error),
        outputArtifactIds: Array.isArray(tool.outputArtifactIds)
          ? tool.outputArtifactIds
          : [],
      };
    },
  );

  const allSteps = [...stageSteps, ...toolSteps];
  const sourceOrder = new Map(
    allSteps.map((step, index) => [step.key, index] as const),
  );
  return allSteps.sort((left, right) => {
    const leftTime = left.startedAt ? new Date(left.startedAt).getTime() : null;
    const rightTime = right.startedAt
      ? new Date(right.startedAt).getTime()
      : null;
    if (leftTime !== null && rightTime !== null && leftTime !== rightTime) {
      return leftTime - rightTime;
    }
    if (leftTime !== null && rightTime === null) return -1;
    if (leftTime === null && rightTime !== null) return 1;
    return (sourceOrder.get(left.key) || 0) - (sourceOrder.get(right.key) || 0);
  });
};
