import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Collapse,
  Drawer,
  Empty,
  Modal,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import ReloadOutlined from '@ant-design/icons/ReloadOutlined';
import StopOutlined from '@ant-design/icons/StopOutlined';
import SiderLayout from '@/components/layouts/SiderLayout';
import useHomeSidebar from '@/hooks/useHomeSidebar';
import { buildRuntimeDetailStepRows } from '@/utils/runtimeStepLog';

type Runtime = {
  id: string;
  name: string;
  image?: string;
  kind?: string;
  kindLabel?: string;
  isDynamic?: boolean;
  canManualStop?: boolean;
  composeProject?: string;
  composeService?: string;
  runtimeKey?: string;
  runtimeManagerNodeKey?: string;
  runtimeManagerNodeLabel?: string;
  sessionId?: string;
  userEmail?: string;
  userId?: string;
  projectId?: string;
  lastActiveAt?: string;
  state: string;
  status: string;
  sessionTitle?: string;
  sessionStatus?: string;
  sessionRuntimeStatus?: string;
  idleRemainingMs?: number | null;
  idleExpiresAt?: string;
  warmPool?: any;
  policy?: any;
  readiness?: RuntimeReadiness;
};

type RuntimeManager = {
  status?: string;
  runtimeImage?: string;
  dockerNetwork?: string;
  runtimeMode?: string;
  gooseVersion?: string;
  runtimeImageError?: string;
  policy?: any;
  securityPosture?: any;
  readinessSummary?: any;
  nodes?: any[];
  nodeCount?: number;
};

type RuntimeReadiness = {
  status?: string;
  label?: string;
  color?: string;
  recycleAction?: string;
  recycleLabel?: string;
  reason?: string;
  nextAction?: string;
  issue?: string;
  signals?: any;
};

const statusColor = (state: string) => {
  if (state === 'running') return 'green';
  if (state === 'exited') return 'default';
  return 'blue';
};

const containerKindColor = (kind?: string) => {
  if (kind === 'dynamic') return 'blue';
  if (kind === 'platform') return 'green';
  return 'default';
};

const activityStatusColor = (status?: string) => {
  if (status === 'active') return 'green';
  if (status === 'warning') return 'orange';
  if (status === 'error') return 'red';
  if (status === 'exited') return 'default';
  return 'blue';
};

const postureColor = (status?: string) => {
  if (status === 'hardened' || status === 'ok') return 'green';
  if (status === 'warning') return 'orange';
  if (status === 'unsafe' || status === 'error') return 'red';
  return 'blue';
};

const logLevelColor = (level?: string) => {
  if (level === 'error') return 'red';
  if (level === 'warning') return 'orange';
  if (level === 'success') return 'green';
  return 'blue';
};

const readinessAlertType = (status?: string) => {
  if (status === 'failed') return 'error';
  if (status === 'attention' || status === 'expiring') return 'warning';
  if (status === 'active' || status === 'idle') return 'success';
  return 'info';
};

const formatBytes = (value?: number) => {
  const number = Number(value || 0);
  if (!number) return '-';
  if (number < 1024) return `${number} B`;
  if (number < 1024 * 1024) return `${(number / 1024).toFixed(1)} KB`;
  if (number < 1024 * 1024 * 1024) {
    return `${(number / 1024 / 1024).toFixed(1)} MB`;
  }
  return `${(number / 1024 / 1024 / 1024).toFixed(1)} GB`;
};

const formatDateTime = (value?: string | number | null) => {
  if (!value) return '-';
  const date =
    typeof value === 'number' || /^\d+$/.test(String(value))
      ? new Date(Number(value))
      : new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
};

const renderJson = (value: any) => JSON.stringify(value || {}, null, 2);

export default function DigitalEmployees() {
  const homeSidebar = useHomeSidebar();
  const [items, setItems] = useState<Runtime[]>([]);
  const [manager, setManager] = useState<RuntimeManager | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeKey, setActiveKey] = useState('all');
  const [selected, setSelected] = useState<Runtime | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [runtimeOrder, setRuntimeOrder] = useState<string[]>([]);
  const [draggingRuntimeId, setDraggingRuntimeId] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/ask-plus/runtimes');
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '容器状态加载失败');
      setItems(body.items || []);
      setRuntimeOrder((previous) => {
        const nextIds = (body.items || []).map((item: Runtime) => item.id);
        return [
          ...previous.filter((id) => nextIds.includes(id)),
          ...nextIds.filter((id) => !previous.includes(id)),
        ];
      });
      setManager(body.manager || null);
    } catch (error: any) {
      message.error(error.message || '容器状态加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const categories = useMemo(() => {
    const kinds = [
      { key: 'dynamic', label: '动态容器' },
      { key: 'platform', label: '平台容器' },
      { key: 'external', label: '其他容器' },
    ];
    return [
      { key: 'all', label: '全部容器', count: items.length },
      ...kinds.map((kind) => ({
        ...kind,
        count: items.filter((item) => (item.kind || 'external') === kind.key)
          .length,
      })),
    ].filter((item) => item.key === 'all' || item.count > 0);
  }, [items]);

  const visibleItems = items.filter((item) => {
    if (activeKey === 'all') return true;
    return activeKey === String(item.kind || 'external');
  });
  const orderedVisibleItems = useMemo(() => {
    const order = new Map(runtimeOrder.map((id, index) => [id, index]));
    return [...visibleItems].sort(
      (left, right) =>
        (order.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(right.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [runtimeOrder, visibleItems]);

  const moveRuntimeCard = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setRuntimeOrder((previous) => {
      const allIds = items.map((item) => item.id);
      const ordered = [
        ...previous.filter((id) => allIds.includes(id)),
        ...allIds.filter((id) => !previous.includes(id)),
      ];
      const sourceIndex = ordered.indexOf(sourceId);
      const targetIndex = ordered.indexOf(targetId);
      if (sourceIndex < 0 || targetIndex < 0) return previous;
      const next = [...ordered];
      const [source] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, source);
      return next;
    });
  };

  const forceStop = async (runtime: Runtime) => {
    if (!runtime.canManualStop) {
      message.warning('只有动态分析容器可以手工停止');
      return;
    }
    Modal.confirm({
      title: '强制停止容器？',
      content: `将停止 ${runtime.name}，对应分析助手会话可在下次打开时重新拉起。`,
      okText: '强制停止',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        const params = new URLSearchParams();
        params.set('containerId', runtime.id);
        if (runtime.runtimeManagerNodeKey) {
          params.set('nodeKey', runtime.runtimeManagerNodeKey);
        }
        const response = await fetch(`/api/ask-plus/runtimes?${params}`, {
          method: 'DELETE',
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || '停止容器失败');
        message.success('容器已停止');
        await load();
      },
    });
  };

  const openDetail = async (runtime: Runtime) => {
    setSelected(runtime);
    setDetail(null);
    setDetailLoading(true);
    try {
      const params = new URLSearchParams();
      if (runtime.id) params.set('containerId', runtime.id);
      if (!runtime.id && runtime.sessionId)
        params.set('sessionId', runtime.sessionId);
      if (!runtime.id && runtime.runtimeKey)
        params.set('runtimeKey', runtime.runtimeKey);
      if (runtime.runtimeManagerNodeKey) {
        params.set('nodeKey', runtime.runtimeManagerNodeKey);
      }
      params.set('tail', '240');
      const response = await fetch(`/api/ask-plus/runtimes?${params}`);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '容器详情加载失败');
      setDetail(body);
    } catch (error: any) {
      message.error(error.message || '容器详情加载失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setSelected(null);
    setDetail(null);
  };

  const stats = detail?.stats || {};
  const inspect = detail?.inspect || {};
  const summary = detail?.summary || {};
  const activity = detail?.activity || {};
  const activityEvents = activity.logEvents || [];
  const activeProcesses = activity.processActivity?.active || [];
  const levelCounts = activity.logLevelCounts || {};
  const correlation = detail?.correlation || {};
  const correlationTotals = correlation.totals || {};
  const correlationSteps = correlation.steps || [];
  const correlationTimeline = correlation.timeline || [];
  const runtimeStepRows = buildRuntimeDetailStepRows({
    activity,
    correlation,
  });
  const latestStep = correlation.latestStep;
  const diagnostics = detail?.diagnostics || {};
  const diagnosticsWarnings = diagnostics.warnings || [];
  const securityPosture = detail?.securityPosture || {};
  const securityChecks = securityPosture.checks || [];
  const selectedReadiness: RuntimeReadiness =
    detail?.readiness || selected?.readiness || {};
  const runningCount = items.filter((item) => item.state === 'running').length;
  const exitedCount = items.filter((item) => item.state === 'exited').length;
  const dynamicCount = items.filter((item) => item.isDynamic).length;
  const platformCount = items.filter((item) => item.kind === 'platform').length;
  const expiringSoonCount = items.filter(
    (item) =>
      typeof item.idleRemainingMs === 'number' && item.idleRemainingMs <= 60000,
  ).length;
  const readinessSummary = manager?.readinessSummary || {};

  return (
    <SiderLayout
      loading={false}
      sidebar={{
        ...homeSidebar,
        runtimeCategories: categories,
        activeRuntimeCategoryKey: activeKey,
        onRuntimeCategorySelect: setActiveKey,
      }}
    >
      <div className="agent-runtime-page">
        <div className="agent-runtime-layout">
          <main className="agent-runtime-main">
            <div className="agent-runtime-hero d-flex justify-space-between align-start">
              <div>
                <div className="d-flex align-center mb-1">
                  <Typography.Title level={4} className="mb-0">
                    容器管理
                  </Typography.Title>
                </div>
                <Typography.Paragraph type="secondary" className="mb-0">
                  智能问数容器状态、日志和动态容器控制。
                </Typography.Paragraph>
              </div>
              <Button
                icon={<ReloadOutlined />}
                loading={loading}
                onClick={load}
              >
                刷新
              </Button>
            </div>

            <div className="agent-runtime-body">
              {manager?.runtimeImageError && (
                <Alert
                  className="mb-4"
                  type="warning"
                  showIcon
                  message="Runtime 镜像检查异常"
                  description={manager.runtimeImageError}
                />
              )}

              <div className="runtime-overview-grid mb-5">
                <Card size="small">
                  <Typography.Text type="secondary">管理服务</Typography.Text>
                  <div className="runtime-overview-value">
                    <Badge
                      status={manager?.status === 'ok' ? 'success' : 'warning'}
                      text={manager?.status || '未配置'}
                    />
                  </div>
                  <Typography.Text type="secondary" className="text-xs">
                    节点 {manager?.nodeCount || manager?.nodes?.length || 0} ·{' '}
                    {manager?.runtimeMode || '-'}
                  </Typography.Text>
                </Card>
                <Card size="small">
                  <Typography.Text type="secondary">容器总数</Typography.Text>
                  <div className="runtime-overview-value">
                    {runningCount}/{items.length}
                  </div>
                  <Typography.Text type="secondary" className="text-xs">
                    运行中 {runningCount} · 已停止 {exitedCount}
                  </Typography.Text>
                </Card>
                <Card size="small">
                  <Typography.Text type="secondary">动态容器</Typography.Text>
                  <div className="runtime-overview-value">{dynamicCount}</div>
                  <Typography.Text type="secondary" className="text-xs">
                    需关注 {readinessSummary.attention ?? 0} · 即将回收{' '}
                    {readinessSummary.expiring ?? expiringSoonCount}
                  </Typography.Text>
                </Card>
                <Card size="small">
                  <Typography.Text type="secondary">平台容器</Typography.Text>
                  <div className="runtime-overview-value runtime-policy-text">
                    {platformCount}
                  </div>
                  <Typography.Text type="secondary" className="text-xs">
                    其他容器{' '}
                    {Math.max(0, items.length - dynamicCount - platformCount)}
                  </Typography.Text>
                </Card>
              </div>
              {Array.isArray(manager?.nodes) && manager.nodes.length > 0 && (
                <div className="runtime-node-strip mb-5">
                  <Space size={[8, 8]} wrap>
                    {manager.nodes.map((node: any) => (
                      <Tag
                        key={node.key || node.endpoint}
                        color={
                          node.status === 'ok'
                            ? 'green'
                            : node.status === 'error'
                              ? 'red'
                              : 'orange'
                        }
                      >
                        {node.label || node.key || node.endpoint} ·{' '}
                        {node.status || 'unknown'}
                        {node.runtimeImage ? ` · ${node.runtimeImage}` : ''}
                      </Tag>
                    ))}
                  </Space>
                </div>
              )}

              <section className="runtime-list-section">
                <div className="runtime-list-head">
                  <div>
                    <Typography.Title level={5} className="mb-1">
                      运行容器
                    </Typography.Title>
                  </div>
                  <Tag>{orderedVisibleItems.length} 个容器</Tag>
                </div>
                {!orderedVisibleItems.length ? (
                  <div className="agent-runtime-empty">
                    <Empty description="暂无智能问数运行容器" />
                  </div>
                ) : (
                  <div className="agent-card-grid">
                    {orderedVisibleItems.map((item) => (
                      <article
                        key={item.id}
                        className={`agent-card ${
                          draggingRuntimeId === item.id ? 'is-dragging' : ''
                        }`}
                        draggable
                        onDragStart={(event) => {
                          setDraggingRuntimeId(item.id);
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', item.id);
                        }}
                        onDragEnd={() => setDraggingRuntimeId('')}
                        onDragOver={(event) => {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          moveRuntimeCard(
                            event.dataTransfer.getData('text/plain') ||
                              draggingRuntimeId,
                            item.id,
                          );
                          setDraggingRuntimeId('');
                        }}
                        onClick={() => openDetail(item)}
                      >
                        <div className="d-flex justify-space-between align-start mb-3">
                          <div>
                            <Tag color={statusColor(item.state)}>
                              {item.state || 'unknown'}
                            </Tag>
                            <Tag color={containerKindColor(item.kind)}>
                              {item.kindLabel || item.kind || '容器'}
                            </Tag>
                            {item.readiness?.label && (
                              <Tag color={item.readiness.color}>
                                {item.readiness.label}
                              </Tag>
                            )}
                            {item.projectId && <Tag>项目 {item.projectId}</Tag>}
                            {item.runtimeManagerNodeKey && (
                              <Tag>
                                {item.runtimeManagerNodeLabel ||
                                  item.runtimeManagerNodeKey}
                              </Tag>
                            )}
                          </div>
                          {item.canManualStop && (
                            <Button
                              danger
                              size="small"
                              icon={<StopOutlined />}
                              onClick={(event) => {
                                event.stopPropagation();
                                forceStop(item);
                              }}
                            >
                              停止
                            </Button>
                          )}
                        </div>
                        <Typography.Title
                          level={5}
                          className="mb-2 runtime-name"
                        >
                          {item.name || item.id.slice(0, 12)}
                        </Typography.Title>
                        {item.readiness?.reason && (
                          <Typography.Text className="d-block gray-7 mb-2 runtime-readiness-reason">
                            {item.readiness.reason}
                          </Typography.Text>
                        )}
                        <Typography.Text className="d-block gray-7 mb-2">
                          {item.isDynamic
                            ? `会话：${item.sessionTitle || item.sessionId || '-'}`
                            : `服务：${item.composeService || item.composeProject || '-'}`}
                        </Typography.Text>
                        <Typography.Text className="d-block gray-7 mb-3 text-xs">
                          镜像：{item.image || '-'}
                        </Typography.Text>
                        <Typography.Text
                          type="secondary"
                          className="runtime-owner-line"
                        >
                          {item.isDynamic
                            ? `用户：${item.userEmail || item.userId || '-'}`
                            : `容器 ID：${item.id?.slice(0, 12) || '-'}`}
                        </Typography.Text>
                        <div className="runtime-mini-metrics">
                          <span>
                            {item.isDynamic
                              ? `空闲剩余：${
                                  item.idleRemainingMs === null ||
                                  item.idleRemainingMs === undefined
                                    ? '-'
                                    : `${Math.max(
                                        0,
                                        Math.round(item.idleRemainingMs / 1000),
                                      )} 秒`
                                }`
                              : `状态：${item.status || '-'}`}
                          </span>
                          {item.readiness?.recycleLabel && (
                            <Tag color={item.readiness.color}>
                              {item.readiness.recycleLabel}
                            </Tag>
                          )}
                          {item.warmPool?.prewarmed && (
                            <Tag color="blue">预热</Tag>
                          )}
                          <Button
                            size="small"
                            type="link"
                            className="runtime-log-link"
                            onClick={(event) => {
                              event.stopPropagation();
                              openDetail(item);
                            }}
                          >
                            查看日志
                          </Button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </main>
        </div>

        <Drawer
          className="runtime-detail-drawer"
          title={selected?.name}
          placement="right"
          width={760}
          visible={Boolean(selected)}
          onClose={closeDetail}
        >
          {selected && (
            <Space direction="vertical" size={16} className="w-100">
              <div className="d-flex justify-space-between align-start">
                <Space wrap>
                  <Tag color={statusColor(selected.state)}>
                    {selected.state || 'unknown'}
                  </Tag>
                  <Tag color={containerKindColor(selected.kind)}>
                    {selected.kindLabel || selected.kind || '容器'}
                  </Tag>
                  {selectedReadiness.label && (
                    <Tag color={selectedReadiness.color}>
                      {selectedReadiness.label}
                    </Tag>
                  )}
                  {selected.projectId && <Tag>项目 {selected.projectId}</Tag>}
                  {selected.runtimeManagerNodeKey && (
                    <Tag>
                      {selected.runtimeManagerNodeLabel ||
                        selected.runtimeManagerNodeKey}
                    </Tag>
                  )}
                  {selected.warmPool?.prewarmed && (
                    <Tag color="blue">预热池</Tag>
                  )}
                </Space>
                <Space>
                  <Button
                    icon={<ReloadOutlined />}
                    loading={detailLoading}
                    onClick={() => openDetail(selected)}
                  >
                    刷新详情
                  </Button>
                  {selected.canManualStop && (
                    <Button
                      danger
                      icon={<StopOutlined />}
                      onClick={() => forceStop(selected)}
                    >
                      强制停止
                    </Button>
                  )}
                </Space>
              </div>

              {selected.isDynamic && selectedReadiness.status && (
                <Alert
                  showIcon
                  type={readinessAlertType(selectedReadiness.status)}
                  message={
                    <Space wrap>
                      <span>运维结论：{selectedReadiness.label}</span>
                      {selectedReadiness.recycleLabel && (
                        <Tag color={selectedReadiness.color}>
                          {selectedReadiness.recycleLabel}
                        </Tag>
                      )}
                    </Space>
                  }
                  description={
                    <div>
                      <div>{selectedReadiness.reason || '暂无异常信号'}</div>
                      {selectedReadiness.nextAction && (
                        <Typography.Text type="secondary">
                          {selectedReadiness.nextAction}
                        </Typography.Text>
                      )}
                    </div>
                  }
                />
              )}

              <Card size="small" title="核心日志">
                {detailLoading ? (
                  <div className="d-flex justify-center p-6">
                    <Spin />
                  </div>
                ) : (
                  <pre className="runtime-log-block">
                    {detail?.logs || '暂无日志'}
                  </pre>
                )}
              </Card>

              <div className="runtime-detail-grid">
                <Card size="small">
                  <Typography.Text type="secondary">CPU</Typography.Text>
                  <Typography.Title level={4} className="mb-0 mt-2">
                    {stats.cpuPercent ?? '-'}%
                  </Typography.Title>
                </Card>
                <Card size="small">
                  <Typography.Text type="secondary">内存</Typography.Text>
                  <Typography.Title level={4} className="mb-0 mt-2">
                    {formatBytes(stats.memoryUsage)}
                  </Typography.Title>
                  <Typography.Text type="secondary" className="text-xs">
                    / {formatBytes(stats.memoryLimit)} ·{' '}
                    {stats.memoryPercent ?? '-'}%
                  </Typography.Text>
                </Card>
                <Card size="small">
                  <Typography.Text type="secondary">Pids</Typography.Text>
                  <Typography.Title level={4} className="mb-0 mt-2">
                    {stats.pidsCurrent ?? '-'}
                  </Typography.Title>
                </Card>
                <Card size="small">
                  <Typography.Text type="secondary">网络收发</Typography.Text>
                  <Typography.Title level={4} className="mb-0 mt-2">
                    {formatBytes(stats.networkRxBytes)}
                  </Typography.Title>
                  <Typography.Text type="secondary" className="text-xs">
                    / {formatBytes(stats.networkTxBytes)}
                  </Typography.Text>
                </Card>
              </div>
              {activity.status && (
                <Card size="small" title="执行态势">
                  <div className="d-flex justify-space-between align-start runtime-activity-summary">
                    <div>
                      <Space wrap className="mb-2">
                        <Tag color={activityStatusColor(activity.status)}>
                          {activity.status}
                        </Tag>
                        <Tag>错误 {levelCounts.error || 0}</Tag>
                        <Tag>告警 {levelCounts.warning || 0}</Tag>
                        <Tag>活跃进程 {activeProcesses.length}</Tag>
                      </Space>
                      <Typography.Paragraph className="mb-0 runtime-activity-latest">
                        {activity.latestMessage || '暂无执行日志'}
                      </Typography.Paragraph>
                    </div>
                    <Typography.Text type="secondary" className="text-xs">
                      最近日志：{formatDateTime(activity.latestLogAt)}
                    </Typography.Text>
                  </div>
                  {activity.status === 'error' && (
                    <Alert
                      className="mt-3"
                      type="error"
                      showIcon
                      message="最近执行日志包含错误信号，请展开时间线查看上下文。"
                    />
                  )}
                </Card>
              )}
              {correlation.totals && (
                <Card size="small" title="关联分析链路">
                  <div className="d-flex justify-space-between align-start runtime-activity-summary">
                    <div>
                      <Space wrap className="mb-2">
                        <Tag>消息 {correlationTotals.messageCount || 0}</Tag>
                        <Tag>执行 {correlationTotals.executionCount || 0}</Tag>
                        <Tag>工具 {correlationTotals.toolCallCount || 0}</Tag>
                        <Tag>产物 {correlationTotals.artifactCount || 0}</Tag>
                        {correlationTotals.failedToolCallCount > 0 && (
                          <Tag color="red">
                            失败工具 {correlationTotals.failedToolCallCount}
                          </Tag>
                        )}
                      </Space>
                      <Typography.Paragraph className="mb-0 runtime-activity-latest">
                        {latestStep?.question ||
                          latestStep?.answer ||
                          '暂无可关联的 Ask+ 执行步骤'}
                      </Typography.Paragraph>
                    </div>
                    {latestStep?.status && (
                      <Tag
                        color={logLevelColor(latestStep.error ? 'error' : '')}
                      >
                        {latestStep.status}
                      </Tag>
                    )}
                  </div>
                </Card>
              )}
              {diagnostics.status && (
                <Card size="small" title="诊断结论">
                  <div className="d-flex justify-space-between align-start runtime-activity-summary">
                    <div>
                      <Space wrap className="mb-2">
                        <Tag color={postureColor(diagnostics.status)}>
                          {diagnostics.status}
                        </Tag>
                        <Tag>进程 {diagnostics.processCount || 0}</Tag>
                        <Tag>异常信号 {diagnostics.logSignalCount || 0}</Tag>
                      </Space>
                      {diagnosticsWarnings.length ? (
                        <Space direction="vertical" size={6}>
                          {diagnosticsWarnings
                            .slice(0, 6)
                            .map((warning: any, index: number) => (
                              <Typography.Text
                                key={`${warning.message}-${index}`}
                                type={
                                  warning.level === 'error'
                                    ? 'danger'
                                    : 'secondary'
                                }
                                className="runtime-diagnostic-line"
                              >
                                {warning.message}
                              </Typography.Text>
                            ))}
                        </Space>
                      ) : (
                        <Typography.Text type="secondary">
                          暂无诊断告警
                        </Typography.Text>
                      )}
                    </div>
                    <Typography.Text type="secondary" className="text-xs">
                      结合日志、进程、资源和安全基线生成
                    </Typography.Text>
                  </div>
                </Card>
              )}
              {securityPosture.status && (
                <Card size="small" title="安全基线">
                  <div className="d-flex justify-space-between align-start runtime-activity-summary">
                    <div>
                      <Space wrap className="mb-2">
                        <Tag color={postureColor(securityPosture.status)}>
                          {securityPosture.status}
                        </Tag>
                        <Tag>{securityPosture.score ?? '-'} 分</Tag>
                        <Tag>
                          {securityPosture.passed ?? 0}/
                          {securityPosture.total ?? 0} 通过
                        </Tag>
                      </Space>
                      <div className="runtime-security-checks">
                        {securityChecks.map((check: any) => (
                          <Tag
                            key={check.key}
                            color={check.ok ? 'green' : 'orange'}
                          >
                            {check.label}
                          </Tag>
                        ))}
                      </div>
                    </div>
                    <Typography.Text type="secondary" className="text-xs">
                      容器权限与资源隔离
                    </Typography.Text>
                  </div>
                </Card>
              )}

              {detailLoading ? (
                <div className="d-flex justify-center p-6">
                  <Spin />
                </div>
              ) : (
                <>
                  <Card size="small" title="执行上下文">
                    <div className="runtime-info-grid">
                      <div>
                        <Typography.Text type="secondary">
                          容器 ID
                        </Typography.Text>
                        <Typography.Paragraph copyable className="mt-1 mb-0">
                          {selected.id}
                        </Typography.Paragraph>
                      </div>
                      <div>
                        <Typography.Text type="secondary">
                          Runtime Key
                        </Typography.Text>
                        <Typography.Paragraph copyable className="mt-1 mb-0">
                          {selected.runtimeKey || summary.runtimeKey || '-'}
                        </Typography.Paragraph>
                      </div>
                      <div>
                        <Typography.Text type="secondary">会话</Typography.Text>
                        <Typography.Paragraph className="mt-1 mb-0">
                          {selected.sessionTitle ||
                            detail?.session?.title ||
                            '-'}
                        </Typography.Paragraph>
                      </div>
                      <div>
                        <Typography.Text type="secondary">
                          会话 ID
                        </Typography.Text>
                        <Typography.Paragraph copyable className="mt-1 mb-0">
                          {selected.sessionId || summary.sessionId || '-'}
                        </Typography.Paragraph>
                      </div>
                      <div>
                        <Typography.Text type="secondary">状态</Typography.Text>
                        <Typography.Paragraph className="mt-1 mb-0">
                          {inspect.status || selected.status || '-'}
                        </Typography.Paragraph>
                      </div>
                      <div>
                        <Typography.Text type="secondary">
                          最后活跃
                        </Typography.Text>
                        <Typography.Paragraph className="mt-1 mb-0">
                          {formatDateTime(selected.lastActiveAt)}
                        </Typography.Paragraph>
                      </div>
                    </div>
                  </Card>
                  <Collapse
                    defaultActiveKey={['steps', 'activity']}
                    className="w-100"
                  >
                    <Collapse.Panel header="详细步骤日志" key="steps">
                      <Table
                        size="small"
                        rowKey="key"
                        dataSource={runtimeStepRows}
                        pagination={{ pageSize: 10 }}
                        locale={{
                          emptyText: (
                            <Empty description="暂无可关联的步骤日志" />
                          ),
                        }}
                        columns={[
                          {
                            title: '时间',
                            width: 160,
                            render: (_, row: any) =>
                              row.at ? formatDateTime(row.at) : '-',
                          },
                          {
                            title: '类型',
                            width: 120,
                            render: (_, row: any) => (
                              <Tag>
                                {row.type === 'container_log'
                                  ? '容器日志'
                                  : row.type === 'ask_plus_timeline'
                                    ? 'Ask+ 链路'
                                    : '进程'}
                              </Tag>
                            ),
                          },
                          {
                            title: '状态',
                            width: 110,
                            render: (_, row: any) => (
                              <Tag color={logLevelColor(row.status)}>
                                {row.status || '-'}
                              </Tag>
                            ),
                          },
                          {
                            title: '步骤',
                            width: 160,
                            dataIndex: 'label',
                          },
                          {
                            title: '详情',
                            render: (_, row: any) => (
                              <Typography.Text className="runtime-step-message">
                                {row.message || '-'}
                              </Typography.Text>
                            ),
                          },
                        ]}
                      />
                    </Collapse.Panel>
                    <Collapse.Panel header="执行时间线" key="activity">
                      {activityEvents.length ? (
                        <div className="runtime-activity-list">
                          {activityEvents.map((event: any) => (
                            <div
                              key={event.id}
                              className="runtime-activity-item"
                            >
                              <div className="runtime-activity-item-head">
                                <Space size={6} wrap>
                                  <Tag color={logLevelColor(event.level)}>
                                    {event.level || 'info'}
                                  </Tag>
                                  <Tag>{event.source || 'runtime'}</Tag>
                                </Space>
                                <Typography.Text
                                  type="secondary"
                                  className="text-xs"
                                >
                                  {formatDateTime(event.timestamp)}
                                </Typography.Text>
                              </div>
                              <Typography.Paragraph className="runtime-activity-message">
                                {event.message}
                              </Typography.Paragraph>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <Empty description="暂无执行时间线" />
                      )}
                    </Collapse.Panel>
                    <Collapse.Panel header="活跃进程" key="processes">
                      <Table
                        size="small"
                        rowKey={(row: any, index) =>
                          `${row.pid || row.command || 'process'}-${index}`
                        }
                        dataSource={activeProcesses}
                        pagination={{ pageSize: 8 }}
                        columns={[
                          { title: 'PID', width: 90, dataIndex: 'pid' },
                          { title: '类型', width: 100, dataIndex: 'kind' },
                          {
                            title: 'CPU',
                            width: 80,
                            render: (_, row: any) => row.cpu || '-',
                          },
                          {
                            title: 'MEM',
                            width: 80,
                            render: (_, row: any) => row.memory || '-',
                          },
                          {
                            title: '命令',
                            render: (_, row: any) => (
                              <Typography.Text className="runtime-process-command">
                                {row.command || '-'}
                              </Typography.Text>
                            ),
                          },
                        ]}
                      />
                    </Collapse.Panel>
                    <Collapse.Panel header="关联 Ask+ 步骤" key="correlation">
                      <Table
                        size="small"
                        rowKey={(row: any) => row.executionId || row.messageId}
                        dataSource={correlationSteps}
                        pagination={{ pageSize: 8 }}
                        columns={[
                          {
                            title: '状态',
                            width: 120,
                            render: (_, row: any) => (
                              <Tag
                                color={
                                  row.error
                                    ? 'red'
                                    : row.status === 'SUCCEEDED' ||
                                        row.status === 'FINISHED'
                                      ? 'green'
                                      : row.status === 'RUNNING'
                                        ? 'blue'
                                        : 'default'
                                }
                              >
                                {row.status || '-'}
                              </Tag>
                            ),
                          },
                          {
                            title: '问题 / 回答',
                            render: (_, row: any) => (
                              <div>
                                <Typography.Text className="runtime-process-command">
                                  {row.question || row.answer || '-'}
                                </Typography.Text>
                                {row.error && (
                                  <Typography.Text
                                    type="danger"
                                    className="d-block text-xs"
                                  >
                                    {row.error}
                                  </Typography.Text>
                                )}
                              </div>
                            ),
                          },
                          {
                            title: '工具 / 产物',
                            width: 130,
                            render: (_, row: any) =>
                              `${row.toolCallCount || 0} / ${
                                row.artifactCount || 0
                              }`,
                          },
                          {
                            title: '耗时',
                            width: 110,
                            render: (_, row: any) =>
                              row.latencyMs ? `${row.latencyMs} ms` : '-',
                          },
                        ]}
                      />
                    </Collapse.Panel>
                    <Collapse.Panel header="链路时间线" key="timeline">
                      {correlationTimeline.length ? (
                        <div className="runtime-activity-list">
                          {correlationTimeline.map((event: any) => (
                            <div
                              key={`${event.type}-${event.at}-${event.label}`}
                              className="runtime-activity-item"
                            >
                              <div className="runtime-activity-item-head">
                                <Space size={6} wrap>
                                  <Tag>{event.type}</Tag>
                                  <Tag>{event.status}</Tag>
                                  <Typography.Text strong>
                                    {event.label}
                                  </Typography.Text>
                                </Space>
                                <Typography.Text
                                  type="secondary"
                                  className="text-xs"
                                >
                                  {formatDateTime(event.at)}
                                </Typography.Text>
                              </div>
                              <Typography.Paragraph className="runtime-activity-message">
                                {event.message}
                              </Typography.Paragraph>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <Empty description="暂无链路时间线" />
                      )}
                    </Collapse.Panel>
                    <Collapse.Panel header="容器 inspect / stats" key="inspect">
                      <pre className="runtime-log-block">
                        {renderJson({
                          summary,
                          inspect,
                          stats,
                          activity,
                          session: detail?.session,
                        })}
                      </pre>
                    </Collapse.Panel>
                  </Collapse>
                </>
              )}
            </Space>
          )}
        </Drawer>
      </div>
      <style jsx>{`
        .agent-runtime-page {
          min-height: calc(100vh - 64px);
          color: var(--askone-text-primary);
          background: linear-gradient(
            180deg,
            rgba(248, 252, 255, 0.92),
            #f4f7fb
          );
          font-size: 13px;
          line-height: 1.6;
        }

        .agent-runtime-layout {
          width: 100%;
          padding: 0;
        }

        .agent-runtime-main {
          width: 100%;
          min-width: 0;
        }

        .agent-runtime-hero {
          padding: 12px 16px;
          background: var(--askone-panel-bg);
          border-bottom: 1px solid var(--askone-border-subtle);
        }

        .agent-runtime-body {
          padding: 16px;
        }

        .agent-runtime-hero :global(h4.ant-typography) {
          color: var(--askone-text-primary);
          font-size: 17px;
          font-weight: 700;
          line-height: 23px;
          letter-spacing: 0;
        }

        .agent-runtime-hero :global(.ant-typography-secondary) {
          max-width: 720px;
          color: var(--askone-text-muted);
          font-size: 13px;
          line-height: 20px;
        }

        .runtime-overview-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
        }

        .runtime-overview-grid :global(.ant-card) {
          border-color: var(--askone-border-subtle);
          border-radius: 8px;
          box-shadow: none;
        }

        .runtime-overview-grid :global(.ant-card-body) {
          padding: 12px;
        }

        .runtime-overview-grid :global(.ant-typography-secondary) {
          color: var(--askone-text-muted);
          font-size: 13px;
          line-height: 20px;
        }

        .runtime-overview-value {
          min-height: 22px;
          margin-top: 6px;
          color: var(--askone-text-primary);
          font-size: 16px;
          font-weight: 700;
          line-height: 22px;
        }

        .runtime-policy-text {
          overflow-wrap: anywhere;
        }

        .runtime-node-strip {
          padding: 0;
        }

        .runtime-list-section {
          min-width: 0;
        }

        .runtime-list-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 12px;
          padding: 0 2px;
        }

        .runtime-list-head :global(h5.ant-typography) {
          color: var(--askone-text-primary);
          font-size: 14px;
          font-weight: 650;
          line-height: 20px;
        }

        .runtime-list-head :global(.ant-typography-secondary) {
          color: var(--askone-text-muted);
          font-size: 13px;
          line-height: 20px;
        }

        .agent-card-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }

        .agent-card {
          min-height: 178px;
          padding: 12px;
          background: rgba(255, 255, 255, 0.94);
          border: 1px solid var(--askone-border-subtle);
          border-radius: 8px;
          cursor: grab;
          transition:
            border-color 0.2s ease,
            box-shadow 0.2s ease,
            transform 0.2s ease;
        }

        .agent-card:active {
          cursor: grabbing;
        }

        .agent-card:hover {
          border-color: #bfd6ff;
          box-shadow: none;
          transform: translateY(-1px);
        }

        .agent-card.is-dragging {
          opacity: 0.58;
          border-color: #91cb80;
        }

        .runtime-name {
          max-width: 100%;
          overflow-wrap: anywhere;
          color: var(--askone-text-primary);
          font-size: 14px !important;
          line-height: 20px;
        }

        .runtime-readiness-reason {
          min-height: 36px;
          color: var(--askone-text-secondary);
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .runtime-owner-line {
          display: block;
          margin-bottom: 10px;
          color: var(--askone-text-muted);
          font-size: 12px;
          line-height: 18px;
          overflow-wrap: anywhere;
        }

        .runtime-mini-metrics {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          margin-top: 10px;
          padding-top: 10px;
          color: var(--askone-text-muted);
          font-size: 12px;
          border-top: 1px solid var(--askone-border-subtle);
        }

        .runtime-log-link {
          height: 24px;
          padding: 0;
          font-size: 12px;
          line-height: 24px;
        }

        .agent-runtime-empty {
          display: grid;
          min-height: 240px;
          place-items: center;
        }

        .runtime-detail-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          width: 100%;
        }

        .runtime-info-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px 18px;
        }

        .runtime-activity-summary {
          gap: 16px;
        }

        .runtime-activity-latest {
          max-width: 520px;
          color: #334155;
          overflow-wrap: anywhere;
        }

        .runtime-activity-list {
          display: grid;
          gap: 10px;
          max-height: 420px;
          overflow: auto;
        }

        .runtime-activity-item {
          padding: 10px 12px;
          background: #fff;
          border: 1px solid var(--askone-border-subtle);
          border-radius: 6px;
        }

        .runtime-activity-item-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 6px;
        }

        .runtime-activity-message,
        .runtime-process-command,
        .runtime-diagnostic-line,
        .runtime-step-message {
          margin-bottom: 0;
          overflow-wrap: anywhere;
          white-space: pre-wrap;
        }

        .runtime-security-checks {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .runtime-log-block {
          max-height: 360px;
          margin: 0;
          padding: 12px;
          overflow: auto;
          color: var(--askone-text-primary);
          white-space: pre-wrap;
          background: #f8fafc;
          border: 1px solid var(--askone-border-subtle);
          border-radius: 6px;
          font-size: 12px;
          line-height: 1.55;
        }

        @media (max-width: 1100px) {
          .runtime-overview-grid,
          .agent-card-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .runtime-detail-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 760px) {
          .agent-runtime-layout {
            padding: 0;
          }

          .agent-runtime-body {
            padding: 12px;
          }

          .agent-runtime-hero {
            flex-direction: column;
            gap: 12px;
          }

          .runtime-overview-grid,
          .agent-card-grid {
            grid-template-columns: 1fr;
          }

          .runtime-info-grid,
          .runtime-detail-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
      <style jsx global>{`
        .runtime-detail-drawer .ant-drawer-header {
          padding: 14px 16px;
          border-bottom-color: var(--askone-border-subtle);
        }

        .runtime-detail-drawer .ant-drawer-title {
          color: var(--askone-text-primary);
          font-size: 16px;
          font-weight: 700;
          line-height: 22px;
          overflow-wrap: anywhere;
        }

        .runtime-detail-drawer .ant-drawer-body {
          padding: 16px;
          color: var(--askone-text-primary);
          background: linear-gradient(
            180deg,
            rgba(248, 252, 255, 0.92),
            #f4f7fb
          );
          font-size: 13px;
          line-height: 1.6;
        }

        .runtime-detail-drawer .ant-card {
          border-color: var(--askone-border-subtle);
          border-radius: var(--askone-radius-panel);
          box-shadow: none;
        }

        .runtime-detail-drawer .ant-card-head {
          min-height: 40px;
          padding: 0 12px;
          border-bottom-color: var(--askone-border-subtle);
        }

        .runtime-detail-drawer .ant-card-head-title {
          color: var(--askone-text-primary);
          font-size: 14px;
          font-weight: 650;
          line-height: 20px;
        }

        .runtime-detail-drawer .ant-card-small > .ant-card-body {
          padding: 12px;
        }

        .runtime-detail-drawer .ant-table {
          color: var(--askone-text-primary);
          font-size: 13px;
          line-height: 1.55;
        }

        .runtime-detail-drawer .ant-table-thead > tr > th {
          color: var(--askone-text-secondary);
          font-size: 12px;
          font-weight: 650;
          line-height: 18px;
          background: #f8fafc;
        }

        .runtime-detail-drawer .ant-table-small .ant-table-thead > tr > th,
        .runtime-detail-drawer .ant-table-small .ant-table-tbody > tr > td {
          padding: 8px 10px;
        }

        .runtime-detail-drawer .ant-collapse {
          border-color: var(--askone-border-subtle);
          border-radius: var(--askone-radius-panel);
        }

        .runtime-detail-drawer
          .ant-collapse
          > .ant-collapse-item
          > .ant-collapse-header {
          padding: 10px 12px;
        }

        .runtime-detail-drawer .ant-collapse-header-text {
          color: var(--askone-text-primary);
          font-size: 13px;
          font-weight: 650;
          line-height: 20px;
        }

        .runtime-detail-drawer .ant-tag {
          border-radius: 6px;
          font-size: 12px;
          font-weight: 600;
          line-height: 20px;
        }

        .runtime-detail-drawer .ant-btn {
          font-size: 13px;
          font-weight: 600;
        }

        .runtime-detail-drawer .ant-btn-sm {
          height: 28px;
          padding-inline: 10px;
          font-size: 12px;
        }
      `}</style>
    </SiderLayout>
  );
}
