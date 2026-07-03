export type IntelligentReportRuntimeMetrics = {
  generate?: Record<string, any> | null;
  preview?: Record<string, any> | null;
  create?: Record<string, any> | null;
};

export type IntelligentReportArtifacts = {
  kind: 'intelligent_report';
  prompt?: string;
  sql?: string;
  notes?: string;
  previewData?: any;
  chartConfig?: {
    chartType?: string;
    chartTitle?: string;
    dashboardTitle?: string;
  };
  supersetDraft?: Record<string, any>;
  runtimeMetrics?: IntelligentReportRuntimeMetrics;
  executionId?: string;
  status?: string;
  stage?: string;
  error?: string;
  [key: string]: any;
};

export type IntelligentReportSessionState = {
  sessionId: string;
  messageId: string;
  executionId: string;
  projectId?: number;
  prompt: string;
  askoneSql: string;
  editedSql: string;
  previewData: any;
  chartConfig: {
    chartType: string;
    chartTitle: string;
    dashboardTitle: string;
  };
  supersetDraft: Record<string, any>;
  runtimeMetrics: IntelligentReportRuntimeMetrics;
  sqlStatus:
    | 'idle'
    | 'ready'
    | 'previewed'
    | 'created'
    | 'error'
    | 'generating'
    | 'previewing'
    | 'creating';
  artifacts: IntelligentReportArtifacts;
};

const readObject = (value: any) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

const normalizeArtifacts = (value: any): IntelligentReportArtifacts | null => {
  const artifacts = readObject(value);
  return artifacts.kind === 'intelligent_report'
    ? (artifacts as IntelligentReportArtifacts)
    : null;
};

const mergeObjects = (current: any, patch: any) => ({
  ...readObject(current),
  ...readObject(patch),
});

export const mergeIntelligentReportArtifacts = (
  current: any,
  patch: Partial<IntelligentReportArtifacts>,
): IntelligentReportArtifacts => {
  const existing = normalizeArtifacts(current) || {
    kind: 'intelligent_report' as const,
  };
  return {
    ...existing,
    ...patch,
    kind: 'intelligent_report',
    chartConfig:
      patch.chartConfig === undefined
        ? existing.chartConfig
        : mergeObjects(existing.chartConfig, patch.chartConfig),
    supersetDraft:
      patch.supersetDraft === undefined
        ? existing.supersetDraft
        : mergeObjects(existing.supersetDraft, patch.supersetDraft),
    runtimeMetrics:
      patch.runtimeMetrics === undefined
        ? existing.runtimeMetrics
        : mergeObjects(existing.runtimeMetrics, patch.runtimeMetrics),
  };
};

const resolveSqlStatus = (artifacts: IntelligentReportArtifacts) => {
  if (artifacts.status === 'FAILED') return 'error';
  if (artifacts.stage === 'created') return 'created';
  if (artifacts.stage === 'previewed') return 'previewed';
  if (artifacts.sql) return 'ready';
  return 'idle';
};

export const extractIntelligentReportSessionState = (
  messages: any[],
): IntelligentReportSessionState | null => {
  const latest = [...(Array.isArray(messages) ? messages : [])]
    .reverse()
    .find((message) => {
      if (String(message?.role || '') !== 'assistant') return false;
      return Boolean(normalizeArtifacts(message?.artifacts));
    });
  const artifacts = normalizeArtifacts(latest?.artifacts);
  if (!latest || !artifacts) return null;

  return {
    sessionId: String(latest.session_id || ''),
    messageId: String(latest.id || ''),
    executionId: String(artifacts.executionId || latest.execution?.id || ''),
    projectId: Number(artifacts.projectId) || undefined,
    prompt: String(artifacts.prompt || ''),
    askoneSql: String(artifacts.sql || ''),
    editedSql: String(artifacts.sql || ''),
    previewData: artifacts.previewData || null,
    chartConfig: {
      chartType: String(artifacts.chartConfig?.chartType || 'table'),
      chartTitle: String(artifacts.chartConfig?.chartTitle || '智能报表图表'),
      dashboardTitle: String(
        artifacts.chartConfig?.dashboardTitle || '智能报表',
      ),
    },
    supersetDraft: readObject(artifacts.supersetDraft),
    runtimeMetrics: readObject(artifacts.runtimeMetrics),
    sqlStatus: resolveSqlStatus(artifacts),
    artifacts,
  };
};
