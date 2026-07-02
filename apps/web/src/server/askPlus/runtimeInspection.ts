import axios from 'axios';

const take = (items: any, limit: number) =>
  Array.isArray(items) ? items.slice(0, limit) : [];

export const summarizeRuntimeInspectionSnapshot = (
  detail: any,
  capturedAt = new Date().toISOString(),
) => {
  if (!detail) return null;
  const summary = detail.summary || {};
  const stats = detail.stats || {};
  const activity = detail.activity || {};
  const diagnostics = detail.diagnostics || {};
  const securityPosture = detail.securityPosture || {};

  return {
    capturedAt,
    status:
      activity.status ||
      diagnostics.status ||
      summary.state ||
      summary.status ||
      'unknown',
    summary: {
      name: summary.name || '',
      sessionId: summary.sessionId || '',
      runtimeKey: summary.runtimeKey || '',
      projectId: summary.projectId || '',
      state: summary.state || '',
      status: summary.status || '',
      idleRemainingMs: summary.idleRemainingMs ?? null,
      idleExpiresAt: summary.idleExpiresAt || null,
    },
    stats: {
      cpuPercent: stats.cpuPercent ?? null,
      memoryUsage: stats.memoryUsage ?? null,
      memoryLimit: stats.memoryLimit ?? null,
      memoryPercent: stats.memoryPercent ?? null,
      pidsCurrent: stats.pidsCurrent ?? null,
      networkRxBytes: stats.networkRxBytes ?? null,
      networkTxBytes: stats.networkTxBytes ?? null,
    },
    activity: {
      status: activity.status || '',
      latestLogAt: activity.latestLogAt || null,
      latestMessage: activity.latestMessage || '',
      logLevelCounts: activity.logLevelCounts || {},
      resourcePressure: activity.resourcePressure || {},
      processActivity: {
        count: activity.processActivity?.count || 0,
        active: take(activity.processActivity?.active, 8),
      },
      logEvents: take(activity.logEvents, 20),
      order: activity.order || 'newest_first',
    },
    diagnostics: {
      status: diagnostics.status || '',
      warnings: take(diagnostics.warnings, 12),
      processCount: diagnostics.processCount || 0,
      logSignalCount: diagnostics.logSignalCount || 0,
    },
    securityPosture: {
      status: securityPosture.status || '',
      score: securityPosture.score ?? null,
      passed: securityPosture.passed ?? null,
      total: securityPosture.total ?? null,
    },
  };
};

export const inspectAskPlusRuntime = async ({
  sessionId,
  runtimeKey,
  tail = 120,
}: {
  sessionId?: string;
  runtimeKey?: string;
  tail?: number;
}) => {
  const managerEndpoint = process.env.GOOSE_MANAGER_ENDPOINT;
  if (!managerEndpoint || (!sessionId && !runtimeKey)) return null;

  const managerBase = managerEndpoint.replace(/\/$/, '');
  const inspectSessionId = sessionId || 'by-runtime-key';
  const response = await axios.get(
    `${managerBase}/sessions/${encodeURIComponent(inspectSessionId)}/inspect`,
    {
      params: {
        runtimeKey: runtimeKey || undefined,
        tail,
      },
      timeout: 6000,
    },
  );

  return summarizeRuntimeInspectionSnapshot(response.data);
};
