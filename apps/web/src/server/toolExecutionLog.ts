import { Knex } from 'knex';
import { sanitizePostgresText, truncatePostgresText } from './postgresSafe';

type ToolExecutionLogInput = {
  executionId: string;
  projectId: number;
  userId?: string;
  userEmail?: string;
  toolId: string;
  toolName: string;
  providerId?: string;
  providerVersion?: string;
  status: 'SUCCEEDED' | 'FAILED';
  latencyMs?: number | null;
  startedAt?: string | Date | null;
  finishedAt?: string | Date | null;
  argumentsSummary?: Record<string, any>;
  outputArtifactIds?: string[];
  error?: Record<string, any> | null;
};

const newId = () =>
  `tel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const sanitizeValue = (value: any): any => {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && value.length > 2000) {
      return truncatePostgresText(value, 2000, '...[truncated]');
    }
    if (typeof value === 'string') return sanitizePostgresText(value);
    return value;
  }
  return Object.entries(value).reduce((record, [key, item]) => {
    const safeKey = truncatePostgresText(key, 200) || '_key';
    if (/password|token|secret|key|credential/i.test(key)) {
      return { ...record, [safeKey]: '[REDACTED]' };
    }
    if (key === 'contentBase64') {
      return { ...record, [safeKey]: '[OMITTED_BASE64]' };
    }
    return { ...record, [safeKey]: sanitizeValue(item) };
  }, {});
};

export const serializeToolExecutionLogJson = (value: any) =>
  JSON.stringify(sanitizeValue(value));

export const createToolExecutionLogs = async (
  knex: Knex,
  items: ToolExecutionLogInput[],
) => {
  if (!items.length) return [];
  const rows = items.map((item) => ({
    id: newId(),
    execution_id: item.executionId,
    project_id: item.projectId,
    user_id: item.userId,
    user_email: item.userEmail,
    tool_id: item.toolId,
    tool_name: item.toolName,
    provider_id: item.providerId,
    provider_version: item.providerVersion,
    status: item.status,
    latency_ms: item.latencyMs,
    arguments_summary: serializeToolExecutionLogJson(
      item.argumentsSummary || {},
    ),
    output_artifact_ids: serializeToolExecutionLogJson(
      item.outputArtifactIds || [],
    ),
    error:
      item.error === undefined || item.error === null
        ? null
        : serializeToolExecutionLogJson(item.error),
    created_at: item.startedAt || knex.fn.now(),
    updated_at: item.finishedAt || knex.fn.now(),
  }));
  return knex('tool_execution_log').insert(rows).returning('*');
};

export const summarizeToolCallsForLog = ({
  executionId,
  projectId,
  userId,
  userEmail,
  toolCalls,
}: {
  executionId: string;
  projectId: number;
  userId?: string;
  userEmail?: string;
  toolCalls: any[];
}): ToolExecutionLogInput[] =>
  (toolCalls || []).map((toolCall, index) => {
    const ok = toolCall?.result?.ok !== false && !toolCall?.result?.error;
    const artifacts = toolCall?.result?.data?.artifacts || [];
    const governance =
      toolCall?.result?.governance ||
      toolCall?.result?.data?.governance ||
      toolCall?.governance ||
      null;
    return {
      executionId,
      projectId,
      userId,
      userEmail,
      toolId: toolCall.toolId || toolCall.name || 'unknown',
      toolName: toolCall.name || toolCall.toolId || 'unknown',
      providerId: toolCall.providerId || governance?.providerId,
      providerVersion: toolCall.providerVersion,
      status: ok ? 'SUCCEEDED' : 'FAILED',
      latencyMs: toolCall.latencyMs ?? toolCall.durationMs ?? null,
      startedAt: toolCall.startedAt || null,
      finishedAt: toolCall.finishedAt || null,
      argumentsSummary: {
        ...(toolCall.arguments || {}),
        ...(governance ? { _governance: governance } : {}),
        _execution: {
          order: index + 1,
          timingSource: toolCall.startedAt
            ? 'tool-call-started-at'
            : 'goose-notification-order',
          ...(toolCall.startedAt ? { startedAt: toolCall.startedAt } : {}),
          ...(toolCall.finishedAt ? { finishedAt: toolCall.finishedAt } : {}),
        },
      },
      outputArtifactIds: artifacts
        .map((artifact: any) => artifact.artifactId || artifact.id)
        .filter(Boolean),
      error: toolCall?.result?.error
        ? { message: String(toolCall.result.error) }
        : null,
    };
  });
