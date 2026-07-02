import { Space, Tag, Typography } from 'antd';
import styled from 'styled-components';

const { Text } = Typography;

const TraceBlock = styled.div`
  padding: 10px 0;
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

const RuntimeInlineNote = styled.div`
  padding-top: 10px;
  margin-top: 10px;
  color: #4b5563;
  border-top: 1px solid #eef1f5;
  font-size: 12px;
  line-height: 1.6;
`;

const RuntimeSnapshot = styled.div`
  padding-top: 8px;
`;

const RuntimeMetricGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin: 10px 0;

  @media (max-width: 720px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

const RuntimeMetric = styled.div`
  min-width: 0;
  padding: 8px 0;
  border-top: 1px solid #eef1f5;
`;

const RuntimeMetricLabel = styled.div`
  color: var(--gray-7);
  font-size: 12px;
`;

const RuntimeMetricValue = styled.div`
  margin-top: 2px;
  overflow: hidden;
  color: #111827;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const RuntimeEventList = styled.div`
  display: grid;
  gap: 8px;
  margin-top: 8px;
`;

const RuntimeEventItem = styled.div`
  padding: 8px 0;
  border-top: 1px solid #eef1f5;
`;

export const runtimeStatusTag = (status?: string) => {
  const normalized = String(status || 'unknown').toLowerCase();
  const colorMap: Record<string, string> = {
    active: 'green',
    ok: 'green',
    running: 'blue',
    idle: 'default',
    warning: 'orange',
    error: 'red',
    exited: 'volcano',
    unknown: 'default',
  };
  const labelMap: Record<string, string> = {
    active: '活跃',
    ok: '正常',
    running: '运行中',
    idle: '空闲',
    warning: '告警',
    error: '异常',
    exited: '已退出',
    unknown: '未知',
  };
  return (
    <Tag color={colorMap[normalized] || 'default'}>
      Runtime：{labelMap[normalized] || status}
    </Tag>
  );
};

export const runtimeLogLevelColor = (level?: string) => {
  const normalized = String(level || '').toLowerCase();
  if (normalized === 'error') return 'red';
  if (normalized === 'warning') return 'orange';
  if (normalized === 'success') return 'green';
  return 'default';
};

export const formatRuntimePercent = (value: any) => {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return '-';
  return `${numberValue % 1 === 0 ? numberValue.toFixed(0) : numberValue.toFixed(1)}%`;
};

export const formatRuntimeBytes = (value: any) => {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return '-';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = numberValue;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unitIndex]}`;
};

export const formatRuntimeDateTime = (value?: string) => {
  if (!value) return '-';
  try {
    return new Date(value).toLocaleString();
  } catch {
    return String(value);
  }
};

type Props = {
  runtimeInspection?: any;
};

export default function ResultRuntimeSnapshot(props: Props) {
  const { runtimeInspection } = props;
  if (!runtimeInspection) return null;
  const stats = runtimeInspection.stats || {};
  const activity = runtimeInspection.activity || {};
  const diagnostics = runtimeInspection.diagnostics || {};
  const securityPosture = runtimeInspection.securityPosture || {};
  const logLevelCounts = activity.logLevelCounts || {};
  const activeProcesses = activity.processActivity?.active || [];
  const logEvents = activity.logEvents || [];
  const warnings = diagnostics.warnings || [];

  return (
    <TraceBlock>
      <TraceBlockHeader>
        <Text strong>Runtime 快照</Text>
        <TraceMuted>
          采集于：{formatRuntimeDateTime(runtimeInspection.capturedAt)}
        </TraceMuted>
      </TraceBlockHeader>
      <RuntimeSnapshot>
        <Space size={[6, 6]} wrap>
          {runtimeStatusTag(runtimeInspection.status || activity.status)}
          <Tag>错误 {logLevelCounts.error || 0}</Tag>
          <Tag>告警 {logLevelCounts.warning || 0}</Tag>
          <Tag>活跃进程 {activeProcesses.length}</Tag>
          {securityPosture.status && (
            <Tag
              color={securityPosture.status === 'hardened' ? 'green' : 'orange'}
            >
              安全 {securityPosture.score ?? '-'}%
            </Tag>
          )}
        </Space>
        <RuntimeMetricGrid>
          <RuntimeMetric>
            <RuntimeMetricLabel>CPU</RuntimeMetricLabel>
            <RuntimeMetricValue>
              {formatRuntimePercent(stats.cpuPercent)}
            </RuntimeMetricValue>
          </RuntimeMetric>
          <RuntimeMetric>
            <RuntimeMetricLabel>内存</RuntimeMetricLabel>
            <RuntimeMetricValue>
              {formatRuntimeBytes(stats.memoryUsage)} /{' '}
              {formatRuntimePercent(stats.memoryPercent)}
            </RuntimeMetricValue>
          </RuntimeMetric>
          <RuntimeMetric>
            <RuntimeMetricLabel>Pids</RuntimeMetricLabel>
            <RuntimeMetricValue>{stats.pidsCurrent ?? '-'}</RuntimeMetricValue>
          </RuntimeMetric>
          <RuntimeMetric>
            <RuntimeMetricLabel>日志信号</RuntimeMetricLabel>
            <RuntimeMetricValue>
              {diagnostics.logSignalCount || 0}
            </RuntimeMetricValue>
          </RuntimeMetric>
        </RuntimeMetricGrid>
        {activity.latestMessage && (
          <RuntimeInlineNote>
            最近日志：{activity.latestMessage}
          </RuntimeInlineNote>
        )}
        {warnings.length > 0 && (
          <RuntimeInlineNote>
            {warnings
              .slice(0, 3)
              .map((warning: any) => warning.message)
              .filter(Boolean)
              .join('；')}
          </RuntimeInlineNote>
        )}
        {logEvents.length > 0 && (
          <RuntimeEventList>
            {logEvents.slice(0, 5).map((event: any, index: number) => (
              <RuntimeEventItem key={event.id || index}>
                <div className="d-flex justify-space-between align-center mb-1">
                  <Space size={6} wrap>
                    <Tag color={runtimeLogLevelColor(event.level)}>
                      {event.level || 'info'}
                    </Tag>
                    <Tag>{event.source || 'runtime'}</Tag>
                  </Space>
                  <TraceMuted>{event.timestamp || '-'}</TraceMuted>
                </div>
                <TraceMuted>{event.message}</TraceMuted>
              </RuntimeEventItem>
            ))}
          </RuntimeEventList>
        )}
      </RuntimeSnapshot>
    </TraceBlock>
  );
}
