import { ThreadResponse } from '@/apollo/client/graphql/__types__';
import { buildAskLiteResultMessage } from '@/utils/askLiteResultMessage';
import {
  buildAskPlusVisibleAssistantContent,
  normalizeAskPlusMessageItem,
} from '@/utils/askPlusResultArtifacts';

export type AskOneMessageMode = 'askLite' | 'deepAnalysis';
export type AskOneMessageStatusChipTone =
  | 'default'
  | 'active'
  | 'success'
  | 'warning'
  | 'danger';

export type AskOneMessageViewModel = {
  id: string;
  role: string;
  mode: AskOneMessageMode;
  content: string;
  visibleContent: string;
  artifacts: Record<string, any>;
  processing: boolean;
  resultTabsVisible: boolean;
  runtime: {
    runtimeKey: string;
    gooseSessionId: string;
    traceId: string;
  };
  statusChips: Array<{
    key: string;
    label: string;
    tone: AskOneMessageStatusChipTone;
  }>;
  raw: any;
} & Record<string, any>;

const isRunningStatus = (value: any) =>
  ['RUNNING', 'UNDERSTANDING', 'GENERATING', 'PENDING'].includes(
    String(value || '').toUpperCase(),
  );

const hasStructuredResult = (
  artifacts: any = {},
  storedArtifacts: any[] = [],
) =>
  Boolean(
    artifacts.sql ||
      artifacts.sqlResult ||
      artifacts.chartSchema ||
      artifacts.chartType ||
      (Array.isArray(artifacts.artifacts) && artifacts.artifacts.length) ||
      (Array.isArray(storedArtifacts) && storedArtifacts.length),
  );

const buildRuntimeSummary = (message: any, artifacts: any) => ({
  runtimeKey:
    artifacts?.trace?.runtimeKey ||
    message?.execution?.inputContext?.runtimeKey ||
    message?.execution?.outputArtifacts?.runtimeKey ||
    '',
  gooseSessionId:
    artifacts?.trace?.gooseSessionId ||
    message?.execution?.inputContext?.gooseSessionId ||
    '',
  traceId: message?.execution?.traceId || artifacts?.traceId || '',
});

const normalizeStatus = (value: any) => String(value || '').toUpperCase();

const buildStatusChips = ({
  message,
  artifacts,
  storedArtifacts,
  processing,
  runtime,
}: {
  message: any;
  artifacts: Record<string, any>;
  storedArtifacts?: any[];
  processing: boolean;
  runtime: AskOneMessageViewModel['runtime'];
}): AskOneMessageViewModel['statusChips'] => {
  if (String(message?.role || '') === 'user') return [];
  const status = normalizeStatus(
    artifacts?.status || message?.execution?.status || message?.status,
  );
  const chips: AskOneMessageViewModel['statusChips'] = [];
  if (processing) {
    chips.push({ key: 'status', label: '执行中', tone: 'active' });
  } else if (['FAILED', 'ERROR'].includes(status)) {
    chips.push({ key: 'status', label: '异常', tone: 'danger' });
  } else if (['FINISHED', 'SUCCESS', 'DONE'].includes(status)) {
    chips.push({ key: 'status', label: '完成', tone: 'success' });
  }
  if (artifacts?.sql) {
    chips.push({ key: 'sql', label: 'SQL', tone: 'default' });
  }
  if (artifacts?.sqlResult) {
    chips.push({ key: 'data', label: '数据', tone: 'default' });
  }
  if (artifacts?.chartSchema || artifacts?.chartType) {
    chips.push({ key: 'chart', label: '结果卡片', tone: 'default' });
  }
  const fileCount =
    (Array.isArray(artifacts?.artifacts) ? artifacts.artifacts.length : 0) +
    (Array.isArray(storedArtifacts) ? storedArtifacts.length : 0);
  if (fileCount) {
    chips.push({
      key: 'files',
      label: `产物 ${fileCount}`,
      tone: 'default',
    });
  }
  const toolCount =
    (Array.isArray(artifacts?.toolCalls) ? artifacts.toolCalls.length : 0) ||
    (Array.isArray(message?.toolLogs) ? message.toolLogs.length : 0);
  if (toolCount) {
    chips.push({
      key: 'tools',
      label: `工具 ${toolCount}`,
      tone: 'default',
    });
  }
  if (runtime.runtimeKey || runtime.gooseSessionId || runtime.traceId) {
    chips.push({ key: 'runtime', label: 'Runtime', tone: 'default' });
  }
  return chips;
};

export const buildAskPlusMessageViewModel = (
  message: any,
): AskOneMessageViewModel => {
  const normalized = normalizeAskPlusMessageItem(message) || {};
  const artifacts = normalized.artifacts || {};
  const processing = Boolean(
    normalized.processing ||
      artifacts.processing ||
      isRunningStatus(artifacts.status) ||
      isRunningStatus(normalized.execution?.status),
  );
  const visibleContent =
    normalized.role === 'assistant'
      ? buildAskPlusVisibleAssistantContent(normalized)
      : String(normalized.content || '');
  const runtime = buildRuntimeSummary(normalized, artifacts);
  return {
    ...normalized,
    id: String(normalized.id || ''),
    role: String(normalized.role || 'assistant'),
    mode: 'deepAnalysis',
    content: String(normalized.content || ''),
    visibleContent,
    artifacts,
    processing,
    resultTabsVisible:
      normalized.role === 'assistant' &&
      !processing &&
      hasStructuredResult(artifacts, normalized.storedArtifacts),
    runtime,
    statusChips: buildStatusChips({
      message: normalized,
      artifacts,
      storedArtifacts: normalized.storedArtifacts,
      processing,
      runtime,
    }),
    raw: message,
  };
};

export const buildAskPlusMessageViewModels = (messages: any[] = []) =>
  messages.map(buildAskPlusMessageViewModel);

export const buildAskLiteMessageViewModel = (
  threadResponse: ThreadResponse,
): AskOneMessageViewModel | null => {
  const message = buildAskLiteResultMessage(threadResponse);
  if (!message) return null;
  const artifacts = message.artifacts || {};
  const processing = isRunningStatus(artifacts.status);
  const runtime = buildRuntimeSummary(message, artifacts);
  return {
    ...message,
    id: String(message.id || ''),
    role: String(message.role || 'assistant'),
    mode: 'askLite',
    content: String(message.content || ''),
    visibleContent: String(message.content || ''),
    artifacts,
    processing,
    resultTabsVisible:
      message.role === 'assistant' &&
      !processing &&
      hasStructuredResult(artifacts),
    runtime,
    statusChips: buildStatusChips({
      message,
      artifacts,
      processing,
      runtime,
    }),
    raw: threadResponse,
  };
};
