import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import {
  Button,
  Collapse,
  Modal,
  Skeleton,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import dynamic from 'next/dynamic';
import CopyOutlined from '@ant-design/icons/CopyOutlined';
import PaperClipOutlined from '@ant-design/icons/PaperClipOutlined';
import styled from 'styled-components';
import SiderLayout from '@/components/layouts/SiderLayout';
import useHomeSidebar from '@/hooks/useHomeSidebar';
import { Path } from '@/utils/enum';
import { copyTextToClipboard } from '@/utils/clipboard';
import AskingWorkbenchModeBar, {
  AskingWorkbenchMode,
} from '@/components/pages/home/askingWorkbench/ModeBar';
import PromptInput, {
  AttachmentPayload,
  formatAttachmentSize,
} from '@/components/pages/home/prompt/Input';
import {
  CapabilityAction,
  defaultAskPlusPptEngine,
} from '@/components/pages/home/prompt/CapabilityMenuModel';
import AskOneProcessingFloat from '@/components/pages/home/prompt/ProcessingFloat';
import { shouldPollAskPlusMessages } from '@/utils/askPlusMessagePolling';
import { collectAskOneArtifacts } from '@/components/pages/home/result/AskOneResultUtils';
import AskOneInlineArtifacts from '@/components/pages/home/result/AskOneInlineArtifacts';
import { getMessageRuntimeInspection } from '@/components/pages/home/result/ResultExecutionAuditModel';
import ResultRuntimeSnapshot, {
  runtimeStatusTag,
} from '@/components/pages/home/result/ResultRuntimeSnapshot';
import { formatSqlForDisplay } from '@/components/pages/home/result/AskOneResultUtils';
import { GovernanceTags } from '@/components/settings/governance';
import { normalizeAskPlusMessageItem } from '@/utils/askPlusResultArtifacts';
import { buildAskPlusMessageViewModels } from '@/utils/askMessageViewModel';
import type { AskOneMessageStatusChipTone } from '@/utils/askMessageViewModel';
import {
  AskPlusExecutionTimelineItem,
  AskPlusProcessingDisplayStep,
  AskPlusExecutionProgressStep,
  buildAskPlusExecutionProgress,
  buildAskPlusProcessingDisplaySteps,
  buildAskPlusExecutionTimeline,
  getAskPlusProcessingActiveIndex,
} from '@/utils/askPlusExecutionProgress';
import {
  buildAskPlusGooseLiveTrace,
  type AskPlusGooseLiveTrace,
} from '@/utils/askPlusGooseLiveTrace';
import {
  buildAskPlusPromptDraftKey,
  takeAskPlusPendingInitial,
} from '@/utils/askPlusPendingInitial';
import MarkdownBlock from '@/components/editor/MarkdownBlock';
import {
  GooseLikeComposerDock,
  GooseLikeEmptyState,
  GooseLikeMessage,
  GooseLikeThreadSurface,
} from '@/components/pages/home/gooseLike/GooseLikeThread';
import GooseLiveTraceView from '@/components/pages/home/gooseLike/GooseLiveTraceView';

const { Text } = Typography;
const ACTIVE_ASK_THREAD_STORAGE_KEY = 'askone:last-active-ask-thread';
const ACTIVE_ASK_THREAD_TTL_MS = 2 * 60 * 60 * 1000;

type LoadAskPlusSessionOptions = {
  refreshSidebar?: boolean;
};

const AskOneResultTabs = dynamic(
  () => import('@/components/pages/home/result/AskOneResultTabs'),
  { ssr: false },
);

const ResultExecutionAudit = dynamic(
  () => import('@/components/pages/home/result/ResultExecutionAudit'),
  { ssr: false },
);

const ResultEvidencePanel = dynamic(
  () => import('@/components/pages/home/result/ResultEvidencePanel'),
  { ssr: false },
);

const readLastAskThreadPath = () => {
  if (typeof window === 'undefined') return Path.Home;
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(ACTIVE_ASK_THREAD_STORAGE_KEY) || '{}',
    );
    const threadId = Number(saved.threadId);
    const updatedAt = Number(saved.updatedAt);
    if (
      Number.isFinite(threadId) &&
      Number.isFinite(updatedAt) &&
      Date.now() - updatedAt < ACTIVE_ASK_THREAD_TTL_MS
    ) {
      return `${Path.Home}/${threadId}`;
    }
  } catch {
    window.localStorage.removeItem(ACTIVE_ASK_THREAD_STORAGE_KEY);
  }
  return Path.Home;
};

const ThreadEndAnchor = styled.div`
  height: 72px;
`;

const SessionSkeleton = styled.div`
  padding: 18px;
  background: #fff;
  border: 1px solid var(--portal-border);
  border-radius: 8px;
`;

const MessageStatusChips = styled.div`
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;

  .ant-tag {
    margin-inline-end: 0;
    border-radius: 999px;
    font-size: 11px;
    line-height: 18px;
  }
`;

const AssistantMeta = styled.div`
  margin-top: 8px;
  white-space: normal;

  .askone-progress-collapse.ant-collapse {
    background: transparent;
  }

  .askone-progress-collapse > .ant-collapse-item {
    border-bottom: 0;
  }

  .askone-progress-collapse .ant-collapse-header {
    align-items: center !important;
    padding: 5px 0 7px !important;
    color: #374151 !important;
    font-size: 13px;
    font-weight: 600;
  }

  .askone-progress-collapse .ant-collapse-content-box {
    padding: 0 !important;
  }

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

const AttachmentList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  min-width: 0;
`;

const AttachmentFileChip = styled.a`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(100%, 360px);
  min-height: 32px;
  padding: 4px 9px 4px 5px;
  color: #2f343b;
  background: #f8fbff;
  border: 1px solid #d7e5ff;
  border-radius: 8px;
  text-decoration: none;

  &:hover,
  &:focus {
    color: var(--askone-accent);
    border-color: #b9d3ff;
    outline: none;
  }

  .attachment-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    flex: 0 0 24px;
    color: var(--askone-accent);
    background: #edf4ff;
    border-radius: 6px;
  }

  .attachment-text {
    min-width: 0;
  }

  .attachment-name {
    display: block;
    max-width: 280px;
    overflow: hidden;
    color: inherit;
    font-size: 12px;
    font-weight: 650;
    line-height: 16px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .attachment-meta {
    display: block;
    color: #7a828d;
    font-size: 11px;
    line-height: 14px;
  }
`;

const AssistantMarkdownBody = styled.div`
  white-space: normal;

  a {
    color: var(--geekblue-6);
    font-weight: 600;
    text-decoration: none;
  }

  a:hover {
    text-decoration: underline;
  }
`;

const CodeBlock = styled.pre`
  max-height: 220px;
  padding: 12px;
  overflow: auto;
  color: #1f2937;
  white-space: pre-wrap;
  background: #f6f8fb;
  border: 1px solid #d8dee9;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.55;
`;

const TraceBlock = styled.div`
  padding: 4px 0;
`;

const TraceBlockHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
`;

const TraceMuted = styled.div`
  color: var(--gray-7);
  font-size: 12px;
`;

const CandidateList = styled.div`
  display: grid;
  gap: 8px;
`;

const CandidateItem = styled.div`
  padding: 6px 0;
  border-bottom: 1px solid #eef1f5;

  &:last-child {
    border-bottom: 0;
  }
`;

const ToolAuditRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid #eef1f5;

  &:last-child {
    border-bottom: 0;
  }
`;

const TraceHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

const TraceHeaderMain = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const ProcessingPanel = styled.div`
  width: min(680px, 100%);
  padding: 2px 0 0;
  white-space: normal;
  background: transparent;
  border: 0;
  box-shadow: none;
`;

const ThinkingProcess = styled.div`
  display: grid;
  gap: 0;
  margin-top: 2px;
  font-size: 13px;
  line-height: 20px;

  @keyframes askone-thinking-line-in {
    from {
      opacity: 0;
      transform: translateY(3px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes askone-thinking-line-pulse {
    0%,
    100% {
      opacity: 0.45;
      transform: scale(0.9);
    }
    50% {
      opacity: 1;
      transform: scale(1);
    }
  }
`;

const ThinkingLine = styled.div<{
  $active: boolean;
  $done: boolean;
  $failed?: boolean;
  $delayMs: number;
}>`
  position: relative;
  display: grid;
  grid-template-columns: 58px 16px minmax(0, 1fr);
  align-items: flex-start;
  column-gap: 10px;
  min-height: 30px;
  padding-bottom: 10px;
  color: ${(props) =>
    props.$failed
      ? 'var(--red-6)'
      : props.$active
        ? '#315eb6'
        : props.$done
          ? '#526070'
          : '#a6b0bd'};
  font-weight: ${(props) => (props.$active ? 560 : 500)};
  opacity: 0;
  transform: translateY(3px);
  animation: askone-thinking-line-in 0.28s ease-out forwards;
  animation-delay: ${(props) => `${props.$delayMs}ms`};

  &::after {
    position: absolute;
    top: 19px;
    bottom: -1px;
    left: 75px;
    width: 1px;
    content: '';
    background: #e4eaf2;
  }

  &:last-child {
    padding-bottom: 0;
  }

  &:last-child::after {
    display: none;
  }
`;

const ThinkingLineTime = styled.span`
  padding-top: 0;
  color: #98a4b3;
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
  line-height: 20px;
  text-align: right;
  white-space: nowrap;
`;

const ThinkingLineDot = styled.span<{
  $active: boolean;
  $done: boolean;
  $failed?: boolean;
}>`
  position: relative;
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  margin-top: 5px;
  background: ${(props) =>
    props.$failed ? '#fff' : props.$active ? '#f7faff' : '#fff'};
  border: 2px solid
    ${(props) =>
      props.$failed
        ? 'var(--red-6)'
        : props.$active
          ? '#7da1e9'
          : props.$done
            ? '#9faaba'
            : '#d3dce7'};
  border-radius: 50%;
  box-shadow: ${(props) =>
    props.$active ? '0 0 0 5px rgba(88, 128, 216, 0.12)' : 'none'};
  animation: ${(props) =>
    props.$active
      ? 'askone-thinking-line-pulse 1.4s ease-in-out infinite'
      : 'none'};

  &::after {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 4px;
    height: 4px;
    content: '';
    background: ${(props) =>
      props.$failed
        ? 'var(--red-6)'
        : props.$active
          ? '#5f88df'
          : 'transparent'};
    border-radius: 50%;
    transform: translate(-50%, -50%);
  }
`;

const ThinkingLineLabel = styled.span`
  min-width: 0;
  line-height: 20px;
  overflow-wrap: anywhere;
  letter-spacing: 0;
`;

const ExecutionTimeline = styled.div`
  margin-top: 2px;
`;

const TimelineRow = styled.div<{
  $active: boolean;
  $done: boolean;
  $failed?: boolean;
}>`
  position: relative;
  display: grid;
  grid-template-columns: 58px 16px minmax(0, 1fr);
  gap: 10px;
  padding: 0 0 12px;
  color: ${(props) =>
    props.$failed
      ? 'var(--red-6)'
      : props.$active
        ? '#315eb6'
        : props.$done
          ? '#526070'
          : '#a6b0bd'};

  &::before {
    position: absolute;
    top: 19px;
    bottom: -2px;
    left: 75px;
    width: 1px;
    content: '';
    background: ${(props) =>
      props.$done
        ? 'linear-gradient(180deg, rgba(126, 143, 165, 0.2), #e6ecf4)'
        : '#e6ecf4'};
  }

  &:last-child::before {
    display: none;
  }
`;

const TimelineTime = styled.div`
  padding-top: 0;
  color: #98a4b3;
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
  line-height: 20px;
  text-align: right;
  white-space: nowrap;
`;

const TimelineDot = styled.span<{
  $active: boolean;
  $done: boolean;
  $failed?: boolean;
}>`
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 9px;
  height: 9px;
  margin-top: 5px;
  background: ${(props) =>
    props.$failed
      ? 'var(--red-6)'
      : props.$active
        ? '#fff'
        : props.$done
          ? '#fff'
          : '#fff'};
  border: 2px solid
    ${(props) =>
      props.$failed
        ? 'var(--red-6)'
        : props.$active
          ? '#7da1e9'
          : props.$done
            ? '#9faaba'
            : '#d3dce7'};
  border-radius: 50%;
  box-shadow: ${(props) =>
    props.$active
      ? '0 0 0 5px rgba(88, 128, 216, 0.12)'
      : '0 0 0 3px rgba(148, 163, 184, 0.07)'};
  animation: ${(props) =>
    props.$active
      ? 'askone-processing-pulse 1.5s ease-in-out infinite'
      : 'none'};
`;

const TimelineBody = styled.div<{
  $active?: boolean;
  $done?: boolean;
  $failed?: boolean;
}>`
  min-width: 0;
  padding: 0 0 12px;
  background: transparent;
  border: 0;
  border-bottom: 1px solid #eef1f5;

  .ant-collapse {
    margin-top: 2px;
  }

  .ant-collapse > .ant-collapse-item {
    border-bottom: 0;
  }

  .ant-collapse .ant-collapse-header {
    width: fit-content;
    padding: 2px 0 !important;
    color: #64748b !important;
    font-size: 12px;
    font-weight: 500;
  }

  .ant-collapse .ant-collapse-content-box {
    padding: 1px 0 0 !important;
  }

  ${TimelineRow}:last-child & {
    padding-bottom: 0;
    border-bottom: 0;
  }
`;

const TimelineTitle = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 18px;
  font-size: 13px;
  font-weight: 520;
`;

const TimelineSummary = styled.div`
  margin-top: 2px;
  color: #7b8796;
  font-size: 12.5px;
  line-height: 1.5;
`;

const TimelineDetailList = styled.ul`
  margin: 4px 0 0;
  padding-left: 16px;
  color: #64748b;
  font-size: 11px;
  line-height: 1.45;
`;

const TimelineSqlBlock = styled(CodeBlock)`
  max-height: 160px;
  margin: 6px 0 0;
`;

const TimelineTitleMain = styled.div`
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
`;

const TimelineLabel = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const StatusPill = styled.span<{
  $status: AskPlusExecutionProgressStep['status'];
}>`
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 7px;
  color: ${(props) =>
    props.$status === 'failed'
      ? '#cf1322'
      : props.$status === 'active'
        ? '#2f5fb8'
        : props.$status === 'done'
          ? '#536276'
          : '#7b8796'};
  background: ${(props) =>
    props.$status === 'failed'
      ? '#fff1f0'
      : props.$status === 'active'
        ? '#f6f9ff'
        : props.$status === 'done'
          ? '#f8faf7'
          : '#f8fafc'};
  border: 1px solid
    ${(props) =>
      props.$status === 'failed'
        ? '#ffa39e'
        : props.$status === 'active'
          ? '#d6e2f5'
          : props.$status === 'done'
            ? '#dce6d4'
            : '#e5e7eb'};
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
`;

const TimelineMeta = styled.span`
  color: #8c8c8c;
  font-size: 11px;
  font-weight: 400;
  white-space: nowrap;
`;

const isProcessingMessage = (item: any) =>
  Boolean(
    item?.processing ||
      item?.artifacts?.processing ||
      String(item?.artifacts?.status || '').toUpperCase() === 'RUNNING',
  );

const isPptRequest = (value: any) =>
  /\b(ppt|pptx|powerpoint)\b|演示文稿|幻灯片/i.test(String(value || ''));

const runningContent = (question: string, _engine: string) => {
  if (!isPptRequest(question)) return '正在生成...';
  return '正在生成 PPT，请稍候...';
};

const executionProgressStatusTag = (
  status: AskPlusExecutionProgressStep['status'],
) => {
  const map: Record<AskPlusExecutionProgressStep['status'], { label: string }> =
    {
      pending: { label: '等待' },
      active: { label: '进行中' },
      done: { label: '完成' },
      failed: { label: '失败' },
    };
  const item = map[status] || map.pending;
  return <StatusPill $status={status}>{item.label}</StatusPill>;
};

const sanitizeTraceValue = (value: any): any => {
  if (Array.isArray(value)) return value.map(sanitizeTraceValue);
  if (!value || typeof value !== 'object') return value;
  return Object.keys(value).reduce((record, key) => {
    const item = value[key];
    if (key === 'contentBase64') {
      return { ...record, [key]: '[已省略 base64 内容]' };
    }
    if (typeof item === 'string' && item.length > 4000) {
      return { ...record, [key]: `${item.slice(0, 4000)}\n...[已截断]` };
    }
    return { ...record, [key]: sanitizeTraceValue(item) };
  }, {});
};

const copyText = async (value: string, label = '内容') => {
  if (await copyTextToClipboard(value || '')) {
    message.success(`${label}已复制`);
    return;
  }
  message.error('复制失败，请手动选择复制');
};

const messageStatusChipColor = (tone: AskOneMessageStatusChipTone) => {
  if (tone === 'active') return 'processing';
  if (tone === 'success') return 'success';
  if (tone === 'warning') return 'warning';
  if (tone === 'danger') return 'error';
  return 'default';
};

const renderMessageStatusChips = (chips: any[] = []) => {
  if (!chips.length) return null;
  return (
    <MessageStatusChips>
      {chips.map((chip) => (
        <Tag key={chip.key} color={messageStatusChipColor(chip.tone)}>
          {chip.label}
        </Tag>
      ))}
    </MessageStatusChips>
  );
};

const saveAskPlusSqlPair = async (item: any) => {
  const artifacts = item.artifacts || {};
  try {
    const response = await fetch(
      `/api/ask-plus/sessions/${encodeURIComponent(item.session_id)}/sql-pairs`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messageId: item.id,
          sql: artifacts.sql,
          question: artifacts.question,
        }),
      },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || '保存到知识库失败');
    message.success('已保存为问题与 SQL');
    return normalizeAskPlusMessageItem(body.message);
  } catch (error: any) {
    message.error(error.message || '保存到知识库失败');
    throw error;
  }
};

const pinAskPlusResultToDashboard = async (item: any, options: any = {}) => {
  const artifacts = item.artifacts || {};
  try {
    const response = await fetch(
      `/api/ask-plus/sessions/${encodeURIComponent(
        item.session_id,
      )}/dashboard-items`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messageId: item.id,
          sql: artifacts.sql,
          chartSchema: artifacts.chartSchema,
          chartType: artifacts.chartType,
          dashboardId: options.dashboardId,
          displayName: options.displayName || artifacts.question,
        }),
      },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || '固定到看板失败');
    message.success('已固定到看板');
    return normalizeAskPlusMessageItem(body.message);
  } catch (error: any) {
    message.error(error.message || '固定到看板失败');
    throw error;
  }
};

const saveAskPlusResultAsView = async (item: any, name: string) => {
  const artifacts = item.artifacts || {};
  try {
    const response = await fetch(
      `/api/ask-plus/sessions/${encodeURIComponent(item.session_id)}/views`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messageId: item.id,
          name,
          sql: artifacts.sql,
          question: artifacts.question,
        }),
      },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || '保存为视图失败');
    message.success('已保存为视图');
    return normalizeAskPlusMessageItem(body.message);
  } catch (error: any) {
    message.error(error.message || '保存为视图失败');
    throw error;
  }
};

const requestAskPlusMessageResult = async (
  item: any,
  body: Record<string, any>,
) => {
  const response = await fetch(
    `/api/ask-plus/sessions/${encodeURIComponent(item.session_id)}/message-result`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        messageId: item.id,
        ...body,
      }),
    },
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || '更新结果失败') as Error & {
      item?: any;
    };
    if (payload.item) error.item = normalizeAskPlusMessageItem(payload.item);
    throw error;
  }
  return payload;
};

const updateAskPlusMessageResult = async (
  item: any,
  body: Record<string, any>,
) => {
  const payload = await requestAskPlusMessageResult(item, body);
  return normalizeAskPlusMessageItem(payload.item);
};

const adjustAskPlusSqlResult = async (item: any, sql: string) => {
  try {
    const updated = await updateAskPlusMessageResult(item, {
      action: 'adjust-sql',
      sql,
    });
    message.success('SQL 已调整并重新预览');
    return updated;
  } catch (error: any) {
    message.error(error.message || 'SQL 调整失败');
    throw error;
  }
};

const previewAskPlusDraftSqlResult = async (item: any, sql: string) => {
  try {
    const payload = await requestAskPlusMessageResult(item, {
      action: 'preview-draft-sql',
      sql,
      limit: 50,
    });
    message.success('预览数据已刷新');
    return payload.previewData;
  } catch (error: any) {
    message.error(error.message || '预览 SQL 失败');
    throw error;
  }
};

const previewAskPlusSqlResult = async (item: any, sql: string) => {
  try {
    const updated = await updateAskPlusMessageResult(item, {
      action: 'preview-sql',
      sql,
    });
    message.success('查询结果已刷新');
    return updated;
  } catch (error: any) {
    message.error(error.message || '重新预览失败');
    throw error;
  }
};

const updateAskPlusChartResult = async (item: any, chartSchema: any) => {
  try {
    const updated = await updateAskPlusMessageResult(item, {
      action: 'update-chart',
      chartSchema,
    });
    message.success('结果卡片已更新');
    return updated;
  } catch (error: any) {
    message.error(error.message || '结果卡片更新失败');
    throw error;
  }
};

const collectMetadataCandidates = (answer: any) => {
  const metadataCall = (answer?.toolCalls || []).find(
    (toolCall: any) => toolCall.name === 'askdata.metadata',
  );
  const models = metadataCall?.result?.data?.models || [];
  return models.slice(0, 5).map((model: any, index: number) => ({
    key: model.id || model.referenceName || String(index),
    rank: index + 1,
    displayName: model.displayName,
    referenceName: model.referenceName,
    fields: (model.columns || []).map((column: any) => column.name).slice(0, 8),
  }));
};

const renderCandidateModels = (answer: any) => {
  const candidates = collectMetadataCandidates(answer);
  if (!candidates.length) return null;
  return (
    <TraceBlock>
      <TraceBlockHeader>
        <Text strong>候选数据范围</Text>
        <TraceMuted>{candidates.length} 个</TraceMuted>
      </TraceBlockHeader>
      <CandidateList>
        {candidates.map((candidate: any) => (
          <CandidateItem key={candidate.key}>
            <Space size={[6, 6]} wrap>
              <Tag color={candidate.rank === 1 ? 'blue' : 'default'}>
                #{candidate.rank}
              </Tag>
              <Text strong>{candidate.displayName}</Text>
            </Space>
            <TraceMuted className="mt-1">{candidate.referenceName}</TraceMuted>
            {!!candidate.fields.length && (
              <div className="mt-2">
                {candidate.fields.slice(0, 6).map((field: string) => (
                  <Tag key={field}>{field}</Tag>
                ))}
              </div>
            )}
          </CandidateItem>
        ))}
      </CandidateList>
      <TraceMuted className="mt-2">
        证据不足时应先追问口径，不应直接生成 SQL。
      </TraceMuted>
    </TraceBlock>
  );
};

const summarizeToolCall = (toolCall: any, index: number) => {
  const ok = toolCall?.result?.ok !== false;
  const title = `${index + 1}. ${toolCall.name || 'tool'} · ${
    ok ? '成功' : '失败'
  }`;
  const data = toolCall?.result?.data || {};
  return {
    key: String(index),
    title,
    sql: toolCall?.arguments?.sql,
    executedSql: data.executedSql,
    normalized: data.normalized,
    stdout: data.stdout,
    stderr: data.stderr,
    error: toolCall?.result?.error,
    argumentsJson: JSON.stringify(toolCall?.arguments || {}, null, 2),
    resultJson: JSON.stringify(
      sanitizeTraceValue(toolCall?.result || {}),
      null,
      2,
    ),
    artifactCount: data.artifacts?.length || 0,
    governance: toolCall?.result?.governance || data.governance,
  };
};

const summarizeToolLog = (toolLog: any, index: number) => {
  const ok = String(toolLog?.status || '').toUpperCase() !== 'FAILED';
  const governance = toolLog?.argumentsSummary?._governance;
  return {
    key: toolLog.id || String(index),
    title: `${index + 1}. ${toolLog.toolName || toolLog.toolId || 'tool'} · ${
      ok ? '成功' : '失败'
    }`,
    sql: toolLog?.argumentsSummary?.sql,
    executedSql: '',
    normalized: false,
    stdout: '',
    stderr: '',
    error: toolLog?.error?.message || toolLog?.error,
    argumentsJson: JSON.stringify(toolLog?.argumentsSummary || {}, null, 2),
    resultJson: JSON.stringify(
      {
        status: toolLog?.status,
        provider: [toolLog?.providerId, toolLog?.providerVersion]
          .filter(Boolean)
          .join('@'),
        latencyMs: toolLog?.latencyMs,
        outputArtifactIds: toolLog?.outputArtifactIds || [],
        governance,
      },
      null,
      2,
    ),
    artifactCount: toolLog?.outputArtifactIds?.length || 0,
    governance,
  };
};

const renderExecutionSummary = (
  item: any,
  fileCount = 0,
  showOutputArtifacts = false,
) => {
  return (
    <ResultExecutionAudit
      message={item}
      fileCount={fileCount}
      showOutputArtifacts={showOutputArtifacts}
    />
  );
};

const renderTimelineDetails = (item: AskPlusExecutionTimelineItem) => {
  if (!item.details.length && !item.sql) return null;
  return (
    <>
      {!!item.details.length && (
        <TimelineDetailList>
          {item.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </TimelineDetailList>
      )}
      {item.sql && (
        <TimelineSqlBlock>{formatSqlForDisplay(item.sql)}</TimelineSqlBlock>
      )}
    </>
  );
};

const renderProcessingProgress = (steps: AskPlusProcessingDisplayStep[]) => {
  const activeIndex = getAskPlusProcessingActiveIndex(steps);
  return (
    <TraceBlock>
      <ThinkingProcess>
        {steps.map((step, index) => {
          const isActive = activeIndex >= 0 && index === activeIndex;
          return (
            <ThinkingLine
              key={step.key}
              $active={isActive}
              $done={step.status === 'done'}
              $failed={step.status === 'failed'}
              $delayMs={step.displayDelayMs}
            >
              <ThinkingLineTime>{step.displayTimeLabel}</ThinkingLineTime>
              <ThinkingLineDot
                $active={isActive}
                $done={step.status === 'done'}
                $failed={step.status === 'failed'}
              />
              <ThinkingLineLabel>{step.label}</ThinkingLineLabel>
            </ThinkingLine>
          );
        })}
      </ThinkingProcess>
    </TraceBlock>
  );
};

const renderGooseLiveTrace = (trace: AskPlusGooseLiveTrace) => {
  if (!trace.visible) return null;
  return (
    <TraceBlock>
      <GooseLiveTraceView processing trace={trace} />
    </TraceBlock>
  );
};

const renderExecutionProgress = (messageItem: any) => {
  const timeline = buildAskPlusExecutionTimeline({ message: messageItem });
  if (!timeline.length) return null;
  return (
    <TraceBlock>
      <ExecutionTimeline>
        {timeline.map((item) => {
          const hasDetails = item.details.length > 0 || Boolean(item.sql);
          const defaultOpen =
            item.status === 'failed' ? [`detail:${item.key}`] : [];
          return (
            <TimelineRow
              key={item.key}
              $active={item.status === 'active'}
              $done={item.status === 'done'}
              $failed={item.status === 'failed'}
            >
              <TimelineTime>{item.timeText || '-'}</TimelineTime>
              <TimelineDot
                $active={item.status === 'active'}
                $done={item.status === 'done'}
                $failed={item.status === 'failed'}
              />
              <TimelineBody>
                <TimelineTitle>
                  <TimelineTitleMain>
                    <TimelineLabel>{item.label}</TimelineLabel>
                    {executionProgressStatusTag(item.status)}
                    {item.durationText && (
                      <TimelineMeta>{item.durationText}</TimelineMeta>
                    )}
                  </TimelineTitleMain>
                  {item.sql && (
                    <Button
                      size="small"
                      type="text"
                      icon={<CopyOutlined />}
                      onClick={() => copyText(item.sql || '', 'SQL')}
                    >
                      SQL
                    </Button>
                  )}
                </TimelineTitle>
                <TimelineSummary>{item.summary}</TimelineSummary>
                {hasDetails && (
                  <Collapse ghost defaultActiveKey={defaultOpen}>
                    <Collapse.Panel
                      header={item.status === 'failed' ? '查看错误' : '明细'}
                      key={`detail:${item.key}`}
                    >
                      {renderTimelineDetails(item)}
                    </Collapse.Panel>
                  </Collapse>
                )}
              </TimelineBody>
            </TimelineRow>
          );
        })}
      </ExecutionTimeline>
    </TraceBlock>
  );
};

const renderToolTechnicalRows = (toolSummaries: any[]) => {
  if (!toolSummaries.length) return null;
  return (
    <TraceBlock>
      <TraceBlockHeader>
        <Text strong>工具明细</Text>
        <TraceMuted>排查问题时复制入参或结果</TraceMuted>
      </TraceBlockHeader>
      {toolSummaries.map((tool: any) => (
        <ToolAuditRow key={tool.key}>
          <div>
            <Space size={[6, 6]} wrap className="mb-1">
              <span>{tool.title}</span>
              {tool.normalized && <Tag color="blue">已规范化数据名</Tag>}
              {tool.artifactCount > 0 && (
                <Tag color="green">{tool.artifactCount} 个附件</Tag>
              )}
              {tool.governance && (
                <GovernanceTags
                  riskLevel={tool.governance.riskLevel}
                  lifecycleStatus={tool.governance.toolStatus}
                  requireConfirmation={
                    tool.governance.requireConfirmation !== undefined
                      ? Boolean(tool.governance.requireConfirmation)
                      : undefined
                  }
                />
              )}
            </Space>
            {tool.governance?.providerName && (
              <TraceMuted>
                Provider {tool.governance.providerName}
                {tool.governance.timeoutMs
                  ? ` · 超时 ${tool.governance.timeoutMs}ms`
                  : ''}
                {tool.governance.maxArtifactSizeMb
                  ? ` · 产物 ${tool.governance.maxArtifactSizeMb}MB`
                  : ''}
              </TraceMuted>
            )}
            {tool.sql && <TraceMuted>包含 SQL</TraceMuted>}
            {tool.error && <TraceMuted>错误：{String(tool.error)}</TraceMuted>}
          </div>
          <Space size={4}>
            {tool.sql && (
              <Button
                size="small"
                type="text"
                icon={<CopyOutlined />}
                onClick={() => copyText(tool.sql, 'SQL')}
              >
                SQL
              </Button>
            )}
            {tool.argumentsJson !== '{}' && (
              <Button
                size="small"
                type="text"
                icon={<CopyOutlined />}
                onClick={() => copyText(tool.argumentsJson, '入参')}
              >
                入参
              </Button>
            )}
            <Button
              size="small"
              type="text"
              icon={<CopyOutlined />}
              onClick={() => copyText(tool.resultJson, '结果')}
            >
              结果
            </Button>
          </Space>
        </ToolAuditRow>
      ))}
    </TraceBlock>
  );
};

const renderTechnicalDetails = ({
  item,
  files,
  answer,
  toolSummaries,
  runtimeInspection,
}: {
  item: any;
  files: any[];
  answer: any;
  toolSummaries: any[];
  runtimeInspection: any;
}) => {
  const hasTechnicalDetail =
    item.execution ||
    item.toolLogs?.length ||
    toolSummaries.length ||
    runtimeInspection ||
    collectMetadataCandidates(answer).length > 0;
  if (!hasTechnicalDetail) return null;
  return (
    <TraceBlock>
      <Collapse ghost defaultActiveKey={[]}>
        <Collapse.Panel
          header={
            <Space size={[6, 6]} wrap>
              <span>技术明细</span>
              {toolSummaries.length > 0 && (
                <Tag>{toolSummaries.length} 个工具</Tag>
              )}
            </Space>
          }
          key="technical"
        >
          {renderExecutionSummary(item, files.length)}
          {renderCandidateModels(answer)}
          {renderToolTechnicalRows(toolSummaries)}
          <ResultRuntimeSnapshot runtimeInspection={runtimeInspection} />
        </Collapse.Panel>
      </Collapse>
    </TraceBlock>
  );
};

const renderAssistantMeta = (item: any) => {
  if (item.role !== 'assistant') return null;
  const answer = item.artifacts || {};
  const gooseTrace = buildAskPlusGooseLiveTrace(item);
  const files = collectAskOneArtifacts(answer, item.storedArtifacts);
  const runtimeInspection = getMessageRuntimeInspection(item);
  const executionTimeline = buildAskPlusExecutionTimeline({ message: item });
  const toolSummaries = answer.toolCalls?.length
    ? answer.toolCalls.map(summarizeToolCall)
    : (item.toolLogs || []).map(summarizeToolLog);
  const failedToolCallCount = toolSummaries.filter((tool: any) =>
    String(tool.title || '').includes('失败'),
  ).length;
  const artifactKinds = [
    ...new Set(
      files
        .map((file: any) => String(file.kind || '').toLowerCase())
        .filter(Boolean),
    ),
  ].sort();
  if (
    !files.length &&
    !toolSummaries.length &&
    !answer.sql &&
    !item.execution &&
    !item.toolLogs?.length &&
    !runtimeInspection
  ) {
    return null;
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
              <TraceHeaderMain>
                <span>执行过程</span>
                {executionTimeline.length > 0 && (
                  <Tag>{executionTimeline.length} 步</Tag>
                )}
                {failedToolCallCount > 0 && (
                  <Tag color="orange">{failedToolCallCount} 次异常</Tag>
                )}
                {runtimeInspection &&
                  runtimeStatusTag(runtimeInspection.status)}
              </TraceHeaderMain>
              {answer.sql && (
                <Button
                  size="small"
                  type="text"
                  icon={<CopyOutlined />}
                  onClick={(event) => {
                    event.stopPropagation();
                    copyText(answer.sql, 'SQL');
                  }}
                >
                  复制 SQL
                </Button>
              )}
            </TraceHeader>
          }
          key="trace"
        >
          {renderGooseLiveTrace(gooseTrace)}
          {renderExecutionProgress(item)}
          <ResultEvidencePanel
            evidence={{
              runtimeStatus: runtimeInspection?.status,
              runtimeKey:
                runtimeInspection?.runtimeKey || answer.trace?.runtimeKey || '',
              executionId: item.execution?.id || answer.executionId,
              traceId: item.execution?.traceId || answer.traceId,
              artifactKinds,
              failedToolCallCount,
            }}
          />
          {renderTechnicalDetails({
            item,
            files,
            answer,
            toolSummaries,
            runtimeInspection,
          })}
        </Collapse.Panel>
      </Collapse>
    </AssistantMeta>
  );
};

const renderAssistantInlineArtifacts = (item: any) => {
  if (item.role !== 'assistant') return null;
  const files = collectAskOneArtifacts(
    item.artifacts || {},
    item.storedArtifacts,
  );
  return <AskOneInlineArtifacts files={files} />;
};

const renderUserAttachments = (item: any) => {
  const files = item.artifacts?.attachments || [];
  if (!files.length) return null;
  return (
    <AttachmentList>
      {files.map((file: any) => {
        const filename = String(file.filename || file.name || '附件');
        const content = (
          <>
            <span className="attachment-icon" aria-hidden="true">
              <PaperClipOutlined />
            </span>
            <span className="attachment-text">
              <span className="attachment-name" title={filename}>
                {filename}
              </span>
              {file.size ? (
                <span className="attachment-meta">
                  {formatAttachmentSize(Number(file.size))}
                </span>
              ) : null}
            </span>
          </>
        );
        return file.downloadUrl ? (
          <AttachmentFileChip
            key={file.id || filename}
            href={file.downloadUrl}
            download={filename}
          >
            {content}
          </AttachmentFileChip>
        ) : (
          <AttachmentFileChip
            key={file.id || filename}
            as="span"
            title={filename}
          >
            {content}
          </AttachmentFileChip>
        );
      })}
    </AttachmentList>
  );
};

const renderUpgradeContextMeta = (
  item: any,
  onOpenSourceThread?: (threadId: number) => void,
) => {
  const context = item.artifacts?.upgradeContext;
  const copiedResult = item.artifacts?.copiedFromFastAskResult;
  if (!context && copiedResult) {
    const sourceThreadId = Number(item.artifacts?.sourceThreadId) || 0;
    return (
      <AssistantMeta>
        <Space size={[6, 6]} wrap>
          <Tag color="blue">已复制通用问数结果</Tag>
          {item.artifacts?.sourceThreadTitle && (
            <Tag>{item.artifacts.sourceThreadTitle}</Tag>
          )}
          {item.artifacts?.status && (
            <Tag>执行记录：{item.artifacts.status}</Tag>
          )}
          {sourceThreadId > 0 && onOpenSourceThread && (
            <Button
              size="small"
              type="link"
              onClick={() => onOpenSourceThread(sourceThreadId)}
            >
              打开来源问数
            </Button>
          )}
        </Space>
      </AssistantMeta>
    );
  }
  if (!context) return null;
  const latest = context.latestResponse || {};
  const sourceThreadId = Number(context.sourceThreadId) || 0;
  return (
    <AssistantMeta>
      <Space size={[6, 6]} wrap>
        <Tag color="blue">来自通用问数升级</Tag>
        {context.sourceThreadTitle && <Tag>{context.sourceThreadTitle}</Tag>}
        {context.conversationTurns?.length && (
          <Tag>已复制 {context.conversationTurns.length} 轮</Tag>
        )}
        {latest.answerStatus && <Tag>文字：{latest.answerStatus}</Tag>}
        {latest.chartStatus && <Tag>结果卡片：{latest.chartStatus}</Tag>}
        {latest.chartType && <Tag>{latest.chartType}</Tag>}
        {latest.execution?.status && (
          <Tag>执行记录：{latest.execution.status}</Tag>
        )}
        {sourceThreadId > 0 && onOpenSourceThread && (
          <Button
            size="small"
            type="link"
            onClick={() => onOpenSourceThread(sourceThreadId)}
          >
            打开来源问数
          </Button>
        )}
      </Space>
      <Collapse className="mt-3" ghost defaultActiveKey={[]}>
        <Collapse.Panel header="升级上下文" key="upgrade-context">
          <Space direction="vertical" size={10} className="w-100">
            {context.historyQuestions?.length && (
              <div>
                <Text strong>历史问题</Text>
                <CodeBlock>
                  {context.historyQuestions
                    .map(
                      (question: string, index: number) =>
                        `${index + 1}. ${question}`,
                    )
                    .join('\n')}
                </CodeBlock>
              </div>
            )}
            {latest.retrievedTables?.length && (
              <div>
                <Text strong>使用数据</Text>
                <div className="mt-2">
                  {latest.retrievedTables.map((table: string) => (
                    <Tag key={table}>{table}</Tag>
                  ))}
                </div>
              </div>
            )}
            {context.conversationTurns?.length && (
              <div>
                <Text strong>最近问答摘要</Text>
                <CodeBlock>
                  {context.conversationTurns
                    .map((turn: any, index: number) =>
                      [
                        `${index + 1}. ${turn.question || '-'}`,
                        turn.status ? `状态：${turn.status}` : '',
                        turn.executionStatus
                          ? `执行记录：${turn.executionStatus}`
                          : '',
                        turn.chartType ? `结果卡片：${turn.chartType}` : '',
                        turn.answerPreview
                          ? `回答摘要：${turn.answerPreview}`
                          : '',
                        turn.sql ? `SQL：\n${turn.sql}` : '',
                      ]
                        .filter(Boolean)
                        .join('\n'),
                    )
                    .join('\n\n')}
                </CodeBlock>
              </div>
            )}
            {latest.sql && (
              <div>
                <Text strong>已生成 SQL</Text>
                <CodeBlock>{formatSqlForDisplay(latest.sql)}</CodeBlock>
              </div>
            )}
            {latest.execution && (
              <div>
                <Text strong>执行记录</Text>
                <CodeBlock>
                  {[
                    latest.responseId ? `来源结果：${latest.responseId}` : '',
                    latest.execution.id
                      ? `执行 ID：${latest.execution.id}`
                      : '',
                    latest.execution.status
                      ? `状态：${latest.execution.status}`
                      : '',
                    latest.execution.traceId
                      ? `Trace：${latest.execution.traceId}`
                      : '',
                    latest.execution.latencyMs
                      ? `耗时：${latest.execution.latencyMs}ms`
                      : '',
                  ]
                    .filter(Boolean)
                    .join('\n')}
                </CodeBlock>
              </div>
            )}
            {latest.answerPreview && (
              <div>
                <Text strong>已有回答摘要</Text>
                <CodeBlock>{latest.answerPreview}</CodeBlock>
              </div>
            )}
            {latest.chartSchema && (
              <div>
                <Text strong>已有结果卡片 Schema</Text>
                <CodeBlock>
                  {JSON.stringify(latest.chartSchema, null, 2).slice(0, 4000)}
                </CodeBlock>
              </div>
            )}
          </Space>
        </Collapse.Panel>
      </Collapse>
    </AssistantMeta>
  );
};

const renderProcessingMeta = (item: any) => {
  const gooseTrace = buildAskPlusGooseLiveTrace(item);
  const progressSteps = buildAskPlusExecutionProgress({ message: item });
  const displaySteps = buildAskPlusProcessingDisplaySteps(progressSteps);
  return (
    <AssistantMeta>
      <ProcessingPanel>
        {renderGooseLiveTrace(gooseTrace) ||
          renderProcessingProgress(displaySteps)}
      </ProcessingPanel>
    </AssistantMeta>
  );
};

export default function AskPlusThreadPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const id = useMemo(
    () => (mounted && router.isReady ? String(router.query.id || '') : ''),
    [mounted, router.isReady, router.query.id],
  );
  const homeSidebar = useHomeSidebar();
  const homeSidebarRef = useRef(homeSidebar);
  const [session, setSession] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [sending, setSending] = useState(false);
  const [pptEngine, setPptEngine] = useState(defaultAskPlusPptEngine);
  const [revealingMessageId, setRevealingMessageId] = useState('');
  const loadSeqRef = useRef(0);
  const messagesRef = useRef<any[]>([]);
  const threadEndRef = useRef<HTMLDivElement>(null);

  const title = useMemo(
    () =>
      session?.title === '新的分析助手会话'
        ? '新的深度分析会话'
        : session?.title || '深度分析会话',
    [session],
  );
  const hasProcessing = useMemo(
    () => messages.some(isProcessingMessage),
    [messages],
  );
  const sessionIsIntelligentReport = useMemo(
    () =>
      messages.some(
        (item) => String(item?.artifacts?.kind || '') === 'intelligent_report',
      ),
    [messages],
  );
  const sessionMatchesRoute = Boolean(session && String(session.id) === id);
  const switchingSession =
    !mounted || !router.isReady || Boolean(id && !sessionMatchesRoute);
  const visibleMessages = useMemo(
    () => (switchingSession ? [] : buildAskPlusMessageViewModels(messages)),
    [messages, switchingSession],
  );

  const scrollToLatest = (behavior: ScrollBehavior = 'smooth') => {
    window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ block: 'end', behavior });
    }, 0);
  };

  const load = useCallback(
    async (options: LoadAskPlusSessionOptions = {}) => {
      if (!id) return;
      const loadSeq = ++loadSeqRef.current;
      try {
        const response = await fetch(`/api/ask-plus/sessions/${id}`);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || '深度分析会话加载失败');
        if (loadSeq !== loadSeqRef.current) return;
        setSession(body.item);
        setMessages(body.messages || []);
        if (options.refreshSidebar) {
          await homeSidebarRef.current.refetch();
        }
      } catch (error: any) {
        if (loadSeq !== loadSeqRef.current) return;
        try {
          window.localStorage.removeItem('askPlus:lastSessionId');
        } catch {
          // Storage cleanup is best-effort.
        }
        message.error(error.message || '深度分析会话加载失败');
        router.replace(`${Path.HomeAskPlus}?new=1`, undefined, {
          scroll: false,
        });
      }
    },
    [id, router],
  );

  const stopCurrentSession = async () => {
    if (!id) return;
    Modal.confirm({
      title: '停止当前深度分析？',
      content:
        '将取消正在执行的任务并保留会话记录，项目运行容器会按配置继续保留或回收。',
      okText: '停止任务',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const response = await fetch(
            `/api/ask-plus/sessions/${id}?mode=stop`,
            {
              method: 'DELETE',
            },
          );
          const body = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(body.error || '停止任务失败');
          await load({ refreshSidebar: true });
          window.setTimeout(() => {
            message.success('深度分析任务已停止，会话已保留');
          }, 0);
        } catch (error: any) {
          message.error(error.message || '停止任务失败');
          throw error;
        }
      },
    });
  };

  const onModeChange = (mode: AskingWorkbenchMode) => {
    if (mode === 'fast') router.push(readLastAskThreadPath());
  };

  const ask = async (
    content: string,
    attachments: AttachmentPayload[] = [],
    engineOverride?: string,
  ) => {
    if (!id) return;
    if (sending || hasProcessing || switchingSession) {
      message.warning('当前深度分析仍在执行，请等待完成或先停止当前任务');
      return;
    }
    setSending(true);
    const effectivePptEngine = engineOverride || pptEngine;
    const progressMode = messages.length ? 'followup' : 'initial';
    setMessages((previous) => [
      ...previous,
      {
        id: `optimistic-${Date.now()}`,
        role: 'user',
        content,
        artifacts: { attachments },
      },
      {
        id: `processing-${Date.now()}`,
        role: 'assistant',
        content: runningContent(content, effectivePptEngine),
        processing: true,
        artifacts: {
          question: content || '请分析我上传的附件',
          processing: true,
          status: 'RUNNING',
          pptEngine: effectivePptEngine,
          progressMode,
        },
      },
    ]);
    homeSidebar.markAskPlusSessionRunning?.(id, title);
    try {
      const response = await fetch(`/api/ask-plus/sessions/${id}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content,
          attachments,
          pptEngine: effectivePptEngine,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '深度分析回复失败');
      await load({ refreshSidebar: true });
      scrollToLatest('smooth');
    } catch (error: any) {
      message.error(error.message || '深度分析回复失败');
      await load();
    } finally {
      setSending(false);
    }
  };

  const selectCapability = (action: CapabilityAction) => {
    if (action.pptEngine) setPptEngine(action.pptEngine);
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    homeSidebarRef.current = homeSidebar;
  }, [homeSidebar]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (!mounted) return;
    load({ refreshSidebar: true });
  }, [id, load, mounted]);

  useEffect(() => {
    if (!mounted) return undefined;
    const onProjectSwitched = () => {
      loadSeqRef.current += 1;
      setSession(null);
      setMessages([]);
      setSending(false);
      setRevealingMessageId('');
      try {
        window.localStorage.removeItem('askPlus:lastSessionId');
      } catch {
        // Project switch should never be blocked by storage cleanup.
      }
      router.replace(Path.HomeAskPlus, undefined, { scroll: false });
    };
    window.addEventListener('askone:project-switched', onProjectSwitched);
    return () => {
      window.removeEventListener('askone:project-switched', onProjectSwitched);
    };
  }, [mounted, router]);

  useEffect(() => {
    if (!mounted || !id || switchingSession) return;
    scrollToLatest('auto');
  }, [id, mounted, switchingSession]);

  useEffect(() => {
    if (!mounted || switchingSession) return;
    scrollToLatest(hasProcessing ? 'smooth' : 'auto');
  }, [
    mounted,
    switchingSession,
    hasProcessing,
    visibleMessages.length,
    visibleMessages[visibleMessages.length - 1]?.content,
  ]);

  useEffect(() => {
    if (mounted && id) window.localStorage.setItem('askPlus:lastSessionId', id);
  }, [id, mounted]);

  useEffect(() => {
    if (
      !mounted ||
      !id ||
      switchingSession ||
      sending ||
      hasProcessing ||
      messages.length
    ) {
      return;
    }
    const payload = takeAskPlusPendingInitial(id);
    if (!payload) return;
    try {
      const pendingPptEngine =
        payload.pptEngine === defaultAskPlusPptEngine
          ? payload.pptEngine
          : undefined;
      if (pendingPptEngine) setPptEngine(pendingPptEngine);
      ask(
        String(payload.content || ''),
        Array.isArray(payload.attachments) ? payload.attachments : [],
        pendingPptEngine,
      );
    } catch {
      message.error('读取深度分析首问失败，请重新输入');
    }
  }, [id, mounted, switchingSession, sending, hasProcessing, messages.length]);

  useEffect(() => {
    if (
      !mounted ||
      switchingSession ||
      !shouldPollAskPlusMessages({ hasProcessing, sending })
    ) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      const previousProcessingIds = messagesRef.current
        .filter(isProcessingMessage)
        .map((item) => item.id);
      load().then(() => {
        setMessages((current) => {
          const finished = current.find(
            (item) =>
              previousProcessingIds.includes(item.id) &&
              !isProcessingMessage(item),
          );
          if (finished) {
            setRevealingMessageId(finished.id);
            window.setTimeout(() => setRevealingMessageId(''), 700);
          }
          return current;
        });
      });
    }, 2500);
    return () => window.clearInterval(timer);
  }, [hasProcessing, load, mounted, sending, switchingSession]);

  return (
    <SiderLayout
      loading={false}
      sidebar={homeSidebar}
      mobileSidebarMode="hidden"
    >
      <AskingWorkbenchModeBar
        mode="analyst"
        title={switchingSession ? '加载深度分析会话' : title}
        executionStatus={
          !switchingSession && hasProcessing ? 'RUNNING' : undefined
        }
        onModeChange={onModeChange}
        variant="goose"
      />
      <GooseLikeThreadSurface>
        {switchingSession ? (
          <SessionSkeleton>
            <Skeleton active paragraph={{ rows: 5 }} title />
            <div className="mt-6">
              <Skeleton active paragraph={{ rows: 4 }} title={false} />
            </div>
          </SessionSkeleton>
        ) : !visibleMessages.length ? (
          <GooseLikeEmptyState aria-label="深度分析就绪" showMark={false} />
        ) : (
          <>
            {sessionIsIntelligentReport && (
              <GooseLikeMessage role="assistant" label="深度分析">
                <Tag color="blue">智能报表回放</Tag>
                <div className="mt-2">
                  该会话来自智能报表页面，当前在 Ask+ 中提供结果回放与执行查看。
                </div>
              </GooseLikeMessage>
            )}
            {visibleMessages.map((item) => (
              <GooseLikeMessage
                key={item.id}
                role={item.role === 'user' ? 'user' : 'assistant'}
                label="深度分析"
                statusChips={renderMessageStatusChips(item.statusChips)}
                revealing={item.id === revealingMessageId}
              >
                {isProcessingMessage(item) ? (
                  renderProcessingMeta(item)
                ) : (
                  <>
                    {renderUpgradeContextMeta(item, (sourceThreadId) =>
                      router.push(`${Path.Home}/${sourceThreadId}`),
                    )}
                    <div className={item.role === 'user' ? '' : 'mt-2'}>
                      {item.role === 'assistant' ? (
                        <AssistantMarkdownBody>
                          <MarkdownBlock content={item.visibleContent} />
                          {renderAssistantInlineArtifacts(item)}
                        </AssistantMarkdownBody>
                      ) : (
                        item.content
                      )}
                    </div>
                    <AskOneResultTabs
                      message={item}
                      resultLabel="查询结果"
                      onSaveSqlPair={saveAskPlusSqlPair}
                      onSaveAsView={saveAskPlusResultAsView}
                      onAdjustSql={adjustAskPlusSqlResult}
                      onPreviewDraftSql={previewAskPlusDraftSqlResult}
                      onPreviewSql={previewAskPlusSqlResult}
                      onUpdateChart={updateAskPlusChartResult}
                      onPinToDashboard={pinAskPlusResultToDashboard}
                      variant="goose"
                    />
                    {renderAssistantMeta(item)}
                    {renderUserAttachments(item)}
                  </>
                )}
              </GooseLikeMessage>
            ))}
          </>
        )}
        <ThreadEndAnchor ref={threadEndRef} />
      </GooseLikeThreadSurface>
      <GooseLikeComposerDock
        processing={hasProcessing}
        processingLabel="深度分析正在执行"
        processingStatus={
          <AskOneProcessingFloat
            label="深度分析正在执行"
            onStop={stopCurrentSession}
          />
        }
      >
        <PromptInput
          question=""
          isProcessing={
            sending ||
            hasProcessing ||
            switchingSession ||
            sessionIsIntelligentReport
          }
          onAsk={ask}
          inputProps={{
            placeholder: switchingSession
              ? '正在加载会话...'
              : sessionIsIntelligentReport
                ? '智能报表会话在 Ask+ 详情页仅提供回放，请返回智能报表页继续操作'
                : '使用当前项目的大模型、文件、工具和会话历史进行增强分析',
          }}
          enableAttachments
          enableCapabilityMenu
          onSelectCapability={selectCapability}
          draftKey={id ? buildAskPlusPromptDraftKey(`session:${id}`) : ''}
          variant="goose"
        />
      </GooseLikeComposerDock>
    </SiderLayout>
  );
}
