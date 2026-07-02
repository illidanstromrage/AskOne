type RuntimeReadinessSource = {
  runtime?: any;
  session?: any;
  detail?: any;
  correlation?: any;
  expiringSoonMs?: number;
};

export type RuntimeReadiness = {
  status:
    | 'active'
    | 'idle'
    | 'expiring'
    | 'attention'
    | 'failed'
    | 'stopped'
    | 'unknown';
  label: string;
  color: string;
  recycleAction:
    | 'keep'
    | 'monitor'
    | 'recycle_soon'
    | 'recyclable'
    | 'investigate'
    | 'already_stopped';
  recycleLabel: string;
  reason: string;
  nextAction: string;
  issue?: string;
  signals: {
    state: string;
    activityStatus: string;
    diagnosticsStatus: string;
    failedToolCallCount: number;
    idleRemainingMs: number | null;
    sessionRuntimeStatus: string;
    exitCode: number | null;
    oomKilled: boolean;
  };
};

const normalizeText = (value: any) => String(value || '').trim();

const normalizeLower = (value: any) => normalizeText(value).toLowerCase();

const toNumberOrNull = (value: any) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const firstMessage = (items: any[]) =>
  items
    .map((item) => normalizeText(item?.message || item?.error || item))
    .find(Boolean) || '';

const isStoppedState = (value: string) =>
  ['exited', 'dead', 'removing', 'stopped', 'created'].includes(value);

const isFailedRuntimeStatus = (value: string) =>
  /failed|error|crash|oom|timeout|denied/i.test(value);

export const summarizeAskOnePlatformContainerReadiness = (
  runtime: any = {},
): RuntimeReadiness => {
  const state = normalizeLower(runtime.state);
  const displayState = normalizeText(runtime.state || runtime.status);
  const containerStatus = normalizeLower(runtime.status);
  const stopped =
    isStoppedState(state) ||
    (containerStatus.includes('exited') && state !== 'running');
  const failed =
    isFailedRuntimeStatus(containerStatus) ||
    containerStatus.includes('unhealthy') ||
    state === 'dead';
  const baseSignals = {
    state: displayState,
    activityStatus: '',
    diagnosticsStatus: '',
    failedToolCallCount: 0,
    idleRemainingMs: null,
    sessionRuntimeStatus: '',
    exitCode: null,
    oomKilled: false,
  };

  if (failed) {
    return {
      status: 'failed',
      label: '异常',
      color: 'red',
      recycleAction: 'investigate',
      recycleLabel: '查看日志',
      reason: '平台容器上报异常或不健康状态。',
      nextAction: '查看容器核心日志，确认服务依赖、端口和健康检查状态。',
      issue: normalizeText(runtime.status || runtime.state),
      signals: baseSignals,
    };
  }

  if (stopped) {
    return {
      status: 'stopped',
      label: '已停止',
      color: 'default',
      recycleAction: 'already_stopped',
      recycleLabel: '已停止',
      reason: '平台容器当前未运行。',
      nextAction: '如该服务仍需要使用，请通过部署流程重新启动。',
      signals: baseSignals,
    };
  }

  if (state === 'running' || containerStatus.includes('up')) {
    return {
      status: 'active',
      label: containerStatus.includes('healthy') ? '健康运行' : '运行中',
      color: 'green',
      recycleAction: 'monitor',
      recycleLabel: '查看日志',
      reason: '平台容器正在运行，可查看核心日志排查服务状态。',
      nextAction: '如出现异常响应，优先查看该容器最近日志。',
      signals: baseSignals,
    };
  }

  return {
    status: 'unknown',
    label: '待确认',
    color: 'default',
    recycleAction: 'monitor',
    recycleLabel: '查看日志',
    reason: '暂未获取到明确的容器运行状态。',
    nextAction:
      '刷新容器状态；如果仍未知，请检查 Goose Manager 与 Docker 连接。',
    signals: baseSignals,
  };
};

export const summarizeAskPlusRuntimeReadiness = ({
  runtime = {},
  session = {},
  detail = {},
  correlation,
  expiringSoonMs = 60000,
}: RuntimeReadinessSource = {}): RuntimeReadiness => {
  const summary = detail.summary || {};
  const inspect = detail.inspect || {};
  const activity = detail.activity || {};
  const diagnostics = detail.diagnostics || {};
  const activeCorrelation =
    correlation || detail.correlation || runtime.executionSummary || {};
  const correlationTotals = activeCorrelation.totals || {};
  const diagnosticsWarnings = Array.isArray(diagnostics.warnings)
    ? diagnostics.warnings
    : [];
  const state = normalizeLower(
    inspect.status || summary.state || runtime.state,
  );
  const displayState = normalizeText(
    summary.state || runtime.state || inspect.status,
  );
  const containerStatus = normalizeLower(
    summary.status || runtime.status || inspect.status,
  );
  const activityStatus = normalizeLower(activity.status);
  const diagnosticsStatus = normalizeLower(diagnostics.status);
  const sessionRuntimeStatus = normalizeText(
    session.runtime_status ||
      session.runtimeStatus ||
      runtime.sessionRuntimeStatus ||
      '',
  );
  const idleRemainingMs = toNumberOrNull(
    summary.idleRemainingMs ?? runtime.idleRemainingMs,
  );
  const exitCode = toNumberOrNull(inspect.exitCode);
  const failedToolCallCount = Number(
    correlationTotals.failedToolCallCount || 0,
  );
  const errorLogCount = Number(activity.logLevelCounts?.error || 0);
  const warningLogCount = Number(activity.logLevelCounts?.warning || 0);
  const oomKilled = Boolean(inspect.oomKilled);
  const stopped =
    isStoppedState(state) ||
    (containerStatus.includes('exited') && state !== 'running');
  const failed =
    diagnosticsStatus === 'error' ||
    activityStatus === 'error' ||
    oomKilled ||
    Boolean(exitCode && exitCode !== 0) ||
    errorLogCount > 0 ||
    isFailedRuntimeStatus(sessionRuntimeStatus);
  const warning =
    diagnosticsStatus === 'warning' ||
    activityStatus === 'warning' ||
    warningLogCount > 0 ||
    failedToolCallCount > 0;
  const warningMessage = firstMessage(diagnosticsWarnings);

  if (failed) {
    const issue =
      warningMessage ||
      (oomKilled ? '容器发生 OOMKilled' : '') ||
      (exitCode ? `容器退出码 ${exitCode}` : '') ||
      (sessionRuntimeStatus ? `会话运行态：${sessionRuntimeStatus}` : '') ||
      '最近执行存在错误信号';
    return {
      status: 'failed',
      label: '异常',
      color: 'red',
      recycleAction: 'investigate',
      recycleLabel: '需处理',
      reason: issue,
      nextAction:
        '查看执行时间线、容器日志和链路失败步骤，处理后重启或回收容器。',
      issue,
      signals: {
        state: displayState,
        activityStatus,
        diagnosticsStatus,
        failedToolCallCount,
        idleRemainingMs,
        sessionRuntimeStatus,
        exitCode,
        oomKilled,
      },
    };
  }

  if (stopped) {
    return {
      status: 'stopped',
      label: '已停止',
      color: 'default',
      recycleAction: 'already_stopped',
      recycleLabel: '已回收',
      reason: containerStatus || displayState || '容器不在运行中',
      nextAction: '无需处理；用户再次进入分析助手时会重新拉起运行容器。',
      signals: {
        state: displayState,
        activityStatus,
        diagnosticsStatus,
        failedToolCallCount,
        idleRemainingMs,
        sessionRuntimeStatus,
        exitCode,
        oomKilled,
      },
    };
  }

  if (warning) {
    const issue =
      warningMessage ||
      (failedToolCallCount
        ? `最近链路有 ${failedToolCallCount} 个失败工具调用`
        : '') ||
      '最近执行存在告警信号';
    return {
      status: 'attention',
      label: '需关注',
      color: 'orange',
      recycleAction: 'monitor',
      recycleLabel: '观察',
      reason: issue,
      nextAction:
        '优先查看关联 Ask+ 步骤和最近日志，确认是否需要手动停止或重试。',
      issue,
      signals: {
        state: displayState,
        activityStatus,
        diagnosticsStatus,
        failedToolCallCount,
        idleRemainingMs,
        sessionRuntimeStatus,
        exitCode,
        oomKilled,
      },
    };
  }

  if (idleRemainingMs !== null && idleRemainingMs <= 0) {
    return {
      status: 'expiring',
      label: '可回收',
      color: 'orange',
      recycleAction: 'recyclable',
      recycleLabel: '可回收',
      reason: '空闲时间已达到回收阈值',
      nextAction: '可以等待自动回收，或在资源紧张时手动停止。',
      signals: {
        state: displayState,
        activityStatus,
        diagnosticsStatus,
        failedToolCallCount,
        idleRemainingMs,
        sessionRuntimeStatus,
        exitCode,
        oomKilled,
      },
    };
  }

  if (idleRemainingMs !== null && idleRemainingMs <= expiringSoonMs) {
    return {
      status: 'expiring',
      label: '即将回收',
      color: 'gold',
      recycleAction: 'recycle_soon',
      recycleLabel: '待回收',
      reason: `预计 ${Math.max(0, Math.round(idleRemainingMs / 1000))} 秒内触发空闲回收`,
      nextAction: '如仍需继续执行，打开会话会刷新活跃时间；否则等待自动回收。',
      signals: {
        state: displayState,
        activityStatus,
        diagnosticsStatus,
        failedToolCallCount,
        idleRemainingMs,
        sessionRuntimeStatus,
        exitCode,
        oomKilled,
      },
    };
  }

  if (activityStatus === 'idle' || runtime.warmPool?.prewarmed) {
    return {
      status: 'idle',
      label: runtime.warmPool?.prewarmed ? '预热待命' : '空闲',
      color: 'blue',
      recycleAction: 'keep',
      recycleLabel: '保留',
      reason: runtime.warmPool?.prewarmed
        ? '预热容器可被后续会话复用'
        : '容器运行正常但当前没有明显执行活动',
      nextAction: '保持观察，超过空闲阈值后会自动回收。',
      signals: {
        state: displayState,
        activityStatus,
        diagnosticsStatus,
        failedToolCallCount,
        idleRemainingMs,
        sessionRuntimeStatus,
        exitCode,
        oomKilled,
      },
    };
  }

  if (state === 'running' || activityStatus === 'active') {
    return {
      status: 'active',
      label: '运行中',
      color: 'green',
      recycleAction: 'keep',
      recycleLabel: '保留',
      reason: activity.latestMessage || '容器运行正常',
      nextAction: '无需处理；可进入详情查看执行时间线和资源占用。',
      signals: {
        state: displayState,
        activityStatus,
        diagnosticsStatus,
        failedToolCallCount,
        idleRemainingMs,
        sessionRuntimeStatus,
        exitCode,
        oomKilled,
      },
    };
  }

  return {
    status: 'unknown',
    label: '未知',
    color: 'default',
    recycleAction: 'monitor',
    recycleLabel: '待确认',
    reason: '暂未获取到足够的容器运行信号',
    nextAction:
      '刷新容器状态；如果仍未知，请检查 Goose Manager 与 Docker 连接。',
    signals: {
      state: displayState,
      activityStatus,
      diagnosticsStatus,
      failedToolCallCount,
      idleRemainingMs,
      sessionRuntimeStatus,
      exitCode,
      oomKilled,
    },
  };
};

export const summarizeAskPlusRuntimeFleet = (items: any[] = []) => {
  const statusCounts = items.reduce((counts: Record<string, number>, item) => {
    const status = item.readiness?.status || 'unknown';
    counts[status] = Number(counts[status] || 0) + 1;
    return counts;
  }, {});
  const actionCounts = items.reduce((counts: Record<string, number>, item) => {
    const action = item.readiness?.recycleAction || 'monitor';
    counts[action] = Number(counts[action] || 0) + 1;
    return counts;
  }, {});

  return {
    total: items.length,
    healthy: Number(statusCounts.active || 0) + Number(statusCounts.idle || 0),
    attention:
      Number(statusCounts.attention || 0) + Number(statusCounts.failed || 0),
    expiring: Number(statusCounts.expiring || 0),
    stopped: Number(statusCounts.stopped || 0),
    statusCounts,
    actionCounts,
  };
};
