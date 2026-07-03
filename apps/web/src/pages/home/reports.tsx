import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import {
  Alert,
  Button,
  Collapse,
  Input,
  Select,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import styled from 'styled-components';
import SiderLayout from '@/components/layouts/SiderLayout';
import useHomeSidebar from '@/hooks/useHomeSidebar';
import { Path } from '@/utils/enum';
import AskingWorkbenchModeBar, {
  AskingWorkbenchMode,
} from '@/components/pages/home/askingWorkbench/ModeBar';
import {
  GooseLikeMessage,
  GooseLikeThreadSurface,
} from '@/components/pages/home/gooseLike/GooseLikeThread';
import GooseLiveTraceView from '@/components/pages/home/gooseLike/GooseLiveTraceView';
import PreviewData from '@/components/dataPreview/PreviewData';
import {
  buildChartSchemaFromControls,
  buildDefaultChartSchema,
  getChartControlsFromSchema,
} from '@/components/pages/home/result/AskOneResultUtils';
import {
  buildPreviewDataFromRecords,
  buildRecordsFromPreviewData,
} from '@/components/pages/home/result/ResultDataUtils';
import {
  buildIntelligentReportGooseTrace,
  type IntelligentReportGooseTrace,
  type IntelligentReportTraceStep,
} from '@/utils/intelligentReportGooseTrace';
import {
  completeTraceStage,
  failTraceStage,
  type GooseTraceState,
  markFailedStepByKey,
  markFailedSteps,
  markPendingSteps,
  startTraceStage,
} from '@/utils/intelligentReportTraceState';
import { extractIntelligentReportSessionState } from '@/utils/intelligentReportSessionState';

const { Text, Title } = Typography;
const { TextArea } = Input;
const Chart = dynamic(() => import('@/components/chart'), {
  ssr: false,
});

type ProjectOption = {
  id: number;
  displayName: string;
  type: string;
  datasourceId?: string | null;
  isDemo?: boolean;
};

type LocalChartState = {
  records: Record<string, any>[];
  schema: any;
  title: string;
  chartType: string;
};

type SqlStatus =
  | 'idle'
  | 'generating'
  | 'ready'
  | 'previewing'
  | 'previewed'
  | 'creating'
  | 'created'
  | 'error';

type TimingSummary = {
  totalMs?: number;
  steps?: Record<string, number>;
};

type RuntimeMetricsState = {
  generate?: TimingSummary | null;
  preview?: TimingSummary | null;
  create?: TimingSummary | null;
};

type ReportSessionState = {
  sessionId: string;
  messageId: string;
  executionId: string;
};

type SupersetDraftState = {
  datasetId?: number;
  databaseId?: number;
  chartId?: number;
  dashboardId?: number;
  urls?: Record<string, any>;
  datasource?: {
    datasourceKey?: string;
    datasourceName?: string;
    datasetName?: string;
    source?: string;
    projectId?: number;
  };
  metadata?: {
    projectId?: number;
    projectName?: string;
  };
  raw?: Record<string, any>;
  [key: string]: any;
};

const buildTimedSteps = (
  steps: Array<
    Omit<IntelligentReportTraceStep, 'durationMs' | 'status'> & {
      timingKey: string;
    }
  >,
  timings?: TimingSummary | null,
): IntelligentReportTraceStep[] =>
  steps.map(({ timingKey, ...step }) => ({
    ...step,
    durationMs: timings?.steps?.[timingKey],
    status: timings?.steps?.[timingKey] !== undefined ? 'completed' : 'pending',
  }));

const buildReplayTraceState = ({
  prompt,
  sql,
  chartConfig,
  runtimeMetrics,
  supersetDraft,
  sqlStatus,
  previewData,
}: {
  prompt: string;
  sql: string;
  chartConfig: {
    chartType: string;
    chartTitle: string;
    dashboardTitle: string;
  };
  runtimeMetrics: RuntimeMetricsState;
  supersetDraft: any;
  sqlStatus: SqlStatus;
  previewData: any;
}) => {
  const steps: IntelligentReportTraceStep[] = [];
  const generateSteps = runtimeMetrics.generate
    ? buildTimedSteps(
        [
          {
            key: 'generate:metadata',
            title: 'askdata.metadata',
            kind: 'mcp',
            detail: '读取相关表、字段与模型上下文',
            timingKey: 'metadataMs',
          },
          {
            key: 'generate:businessTerms',
            title: 'askdata.business_terms',
            kind: 'mcp',
            detail: '加载业务术语与口径映射',
            timingKey: 'businessTermsMs',
          },
          {
            key: 'generate:sqlExamples',
            title: 'askdata.sql_examples',
            kind: 'mcp',
            detail: '参考历史 SQL 案例',
            timingKey: 'sqlExamplesMs',
          },
          {
            key: 'generate:llmGenerate',
            title: 'llm.generate',
            kind: 'llm',
            detail: '组织 SQL 与说明',
            timingKey: 'llmGenerateMs',
          },
        ],
        runtimeMetrics.generate,
      )
    : [];
  const previewSteps = runtimeMetrics.preview
    ? buildTimedSteps(
        [
          {
            key: 'preview:query',
            title: 'askdata.query',
            kind: 'mcp',
            detail: '执行只读 SQL 预览',
            timingKey: 'queryMs',
          },
        ],
        runtimeMetrics.preview,
      )
    : [];
  const createSteps = runtimeMetrics.create
    ? buildTimedSteps(
        [
          {
            key: 'create:auth',
            title: 'superset.auth.exchange',
            kind: 'mcp',
            detail: '连接 Superset 会话',
            timingKey: 'authMs',
          },
          {
            key: 'create:dataset',
            title: 'superset.dataset.resolve',
            kind: 'mcp',
            detail: '解析当前数据源',
            timingKey: 'resolveDatasetMs',
          },
          {
            key: 'create:chart',
            title: 'superset.chart.create',
            kind: 'mcp',
            detail: chartConfig.chartTitle,
            timingKey: 'chartCreateMs',
          },
          {
            key: 'create:dashboard',
            title: 'superset.dashboard.create',
            kind: 'mcp',
            detail: chartConfig.dashboardTitle,
            timingKey: 'dashboardCreateMs',
          },
          {
            key: 'create:link',
            title: 'superset.dashboard.add_chart',
            kind: 'mcp',
            detail: '将图表挂到报表布局',
            timingKey: 'dashboardLinkMs',
          },
        ],
        runtimeMetrics.create,
      )
    : [];
  steps.push(...generateSteps, ...previewSteps, ...createSteps);
  if (!steps.length) return null;

  const totalMs =
    (runtimeMetrics.generate?.totalMs || 0) +
    (runtimeMetrics.preview?.totalMs || 0) +
    (runtimeMetrics.create?.totalMs || 0);

  const previewText =
    sqlStatus === 'created'
      ? `Dataset ID: ${supersetDraft?.datasetId || '-'}\nChart ID: ${
          supersetDraft?.chartId || '-'
        }\nDashboard ID: ${supersetDraft?.dashboardId || '-'}`
      : sqlStatus === 'previewed'
        ? previewRecordsSnippet(buildRecordsFromPreviewData(previewData))
        : sql;

  const activity =
    sqlStatus === 'created'
      ? '图表和报表已创建，结果继续留在 AskOne 展示'
      : sqlStatus === 'previewed'
        ? '预览数据已返回'
        : sqlStatus === 'error'
          ? '执行失败'
          : 'SQL 已生成，Goose 已返回候选结果';

  return {
    question: prompt,
    currentActivity: activity,
    processing: false,
    status: sqlStatus === 'error' ? 'failed' : 'completed',
    steps,
    textPreview: previewText,
    totalMs,
  } as GooseTraceState;
};

const previewRecordsSnippet = (records: Record<string, any>[]) =>
  records?.length ? JSON.stringify(records.slice(0, 5), null, 2) : '';

const chartTypeOptions = [
  { label: '表格', value: 'table' },
  { label: '柱状图', value: 'bar' },
  { label: '折线图', value: 'line' },
  { label: '饼图', value: 'pie' },
];

const buildLocalChartState = ({
  chartConfig,
  previewRecords,
  prompt,
}: {
  chartConfig: {
    chartType: string;
    chartTitle: string;
  };
  previewRecords: Record<string, any>[];
  prompt: string;
}): LocalChartState | null => {
  if (!previewRecords.length) return null;
  const defaultSchema = buildDefaultChartSchema(previewRecords, {
    intentText: prompt || chartConfig.chartTitle,
  });
  const baseControls = defaultSchema
    ? getChartControlsFromSchema(defaultSchema, previewRecords)
    : {};
  const nextChartType =
    chartConfig.chartType === 'pie'
      ? 'arc'
      : chartConfig.chartType === 'line'
        ? 'line'
        : 'bar';
  const schema =
    chartConfig.chartType === 'table'
      ? null
      : buildChartSchemaFromControls(
          {
            ...baseControls,
            chartType: nextChartType as any,
          },
          previewRecords,
        ) || defaultSchema;
  return {
    records: previewRecords,
    schema,
    title: chartConfig.chartTitle,
    chartType: chartConfig.chartType,
  };
};

const Surface = styled(GooseLikeThreadSurface)`
  width: min(1080px, calc(100vw - 360px));
  margin-bottom: 72px;
`;

const Panel = styled.div`
  padding: 16px;
  background: #fff;
  border: 1px solid #e3e6ea;
  border-radius: 8px;
`;

const Stack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
`;

const TwoColumns = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 360px);
  gap: 14px;

  @media (max-width: 980px) {
    grid-template-columns: 1fr;
  }
`;

const ResultLinks = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const ResultSummaryGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;

  @media (max-width: 980px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 640px) {
    grid-template-columns: 1fr;
  }
`;

const ResultSummaryCard = styled.div`
  min-width: 0;
  padding: 12px;
  border: 1px solid #e3e6ea;
  border-radius: 8px;
  background: #fbfcfe;
`;

const ResultSummaryLabel = styled.div`
  color: #7a828d;
  font-size: 12px;
`;

const ResultSummaryValue = styled.div`
  margin-top: 6px;
  color: #2f343b;
  font-size: 15px;
  font-weight: 600;
  word-break: break-word;
`;

const ChartSurface = styled.div`
  min-height: 340px;
  border: 1px solid #edf0f4;
  border-radius: 8px;
  padding: 12px;
  background: #fbfcfe;
`;

const MutedBlock = styled.div`
  padding: 20px 0;
  color: #6b7280;
`;

const MetricsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 980px) {
    grid-template-columns: 1fr;
  }
`;

const MetricsCard = styled.div`
  min-width: 0;
  padding: 12px;
  border: 1px solid #e3e6ea;
  border-radius: 8px;
  background: #fbfcfe;
`;

const MetricsTitle = styled.div`
  color: #3f434b;
  font-weight: 600;
`;

const MetricsTotal = styled.div`
  margin-top: 6px;
  color: #5a6d84;
  font-size: 13px;
`;

const MetricsSteps = styled.div`
  display: grid;
  gap: 4px;
  margin-top: 8px;
  color: #7a828d;
  font-size: 12px;
`;

const TracePanel = styled(Panel)`
  background: #fcfcfd;
`;

const TraceCollapse = styled(Collapse)`
  &.ant-collapse {
    overflow: hidden;
    background: transparent;
    border: 0;
    border-radius: 8px;
  }

  &.ant-collapse > .ant-collapse-item {
    background: transparent;
    border: 1px solid #e3e6ea;
    border-radius: 8px;
  }

  &.ant-collapse .ant-collapse-header {
    align-items: center !important;
    padding: 10px 12px !important;
    color: #3f434b !important;
    font-size: 13px;
    font-weight: 600;
  }

  &.ant-collapse .ant-collapse-content {
    background: #fff;
    border-top: 1px solid #e3e6ea;
  }

  &.ant-collapse .ant-collapse-content-box {
    padding: 10px !important;
  }
`;

const TraceHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
`;

const TraceHeaderMain = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

class RequestJsonError extends Error {
  payload: any;

  constructor(message: string, payload: any) {
    super(message);
    this.name = 'RequestJsonError';
    this.payload = payload;
  }
}

const requestJson = async (url: string, body: Record<string, any>) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new RequestJsonError(payload.error || '请求失败', payload);
  return payload;
};

export default function IntelligentReportsPage() {
  const router = useRouter();
  const homeSidebar = useHomeSidebar();
  const [prompt, setPrompt] = useState('');
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [projectLoading, setProjectLoading] = useState(true);
  const [askoneSql, setAskoneSql] = useState('');
  const [editedSql, setEditedSql] = useState('');
  const [sqlStatus, setSqlStatus] = useState<SqlStatus>('idle');
  const [previewData, setPreviewData] = useState<any>(null);
  const [error, setError] = useState('');
  const [chartConfig, setChartConfig] = useState({
    chartType: 'table',
    chartTitle: '智能报表图表',
    dashboardTitle: '智能报表',
  });
  const [supersetDraft, setSupersetDraft] = useState<SupersetDraftState>({
    urls: {},
  });
  const [localChart, setLocalChart] = useState<LocalChartState | null>(null);
  const [runtimeMetrics, setRuntimeMetrics] = useState<RuntimeMetricsState>({});
  const [gooseTraceState, setGooseTraceState] =
    useState<GooseTraceState | null>(null);
  const [traceExpanded, setTraceExpanded] = useState(true);
  const [reportSession, setReportSession] = useState<ReportSessionState>({
    sessionId: '',
    messageId: '',
    executionId: '',
  });

  useEffect(() => {
    let cancelled = false;
    const loadProjects = async () => {
      setProjectLoading(true);
      try {
        const payload = await fetch('/api/intelligent-reports/projects');
        const body = await payload.json().catch(() => ({}));
        if (!payload.ok) throw new Error(body.error || '加载项目失败');
        if (cancelled) return;
        setProjects(body.items || []);
        setProjectId(body.currentProjectId || body.items?.[0]?.id || null);
      } catch (nextError: any) {
        if (cancelled) return;
        setError(nextError.message || '加载项目失败');
      } finally {
        if (!cancelled) setProjectLoading(false);
      }
    };
    loadProjects();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!router.isReady) return;
    const sessionId = String(router.query.sessionId || '').trim();
    if (!sessionId) return;
    let cancelled = false;
    const loadSession = async () => {
      try {
        const response = await fetch(
          `/api/ask-plus/sessions/${encodeURIComponent(sessionId)}`,
        );
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || '加载报表会话失败');
        if (cancelled) return;
        const restored = extractIntelligentReportSessionState(body.messages);
        if (!restored) return;
        setReportSession({
          sessionId: restored.sessionId,
          messageId: restored.messageId,
          executionId: restored.executionId,
        });
        if (restored.projectId) setProjectId(restored.projectId);
        setPrompt(restored.prompt);
        setAskoneSql(restored.askoneSql);
        setEditedSql(restored.editedSql);
        setPreviewData(restored.previewData);
        setChartConfig(restored.chartConfig);
        setSupersetDraft(restored.supersetDraft || { urls: {} });
        setRuntimeMetrics(restored.runtimeMetrics || {});
        setSqlStatus(restored.sqlStatus as SqlStatus);
        setLocalChart(
          restored.sqlStatus === 'created'
            ? buildLocalChartState({
                chartConfig: restored.chartConfig,
                previewRecords: buildRecordsFromPreviewData(
                  restored.previewData,
                ),
                prompt: restored.prompt,
              })
            : null,
        );
        setGooseTraceState(
          buildReplayTraceState({
            prompt: restored.prompt,
            sql: restored.editedSql,
            chartConfig: restored.chartConfig,
            runtimeMetrics: restored.runtimeMetrics || {},
            supersetDraft: restored.supersetDraft || {},
            sqlStatus: restored.sqlStatus as SqlStatus,
            previewData: restored.previewData,
          }),
        );
        setTraceExpanded(false);
      } catch (nextError: any) {
        if (!cancelled) {
          setError(nextError.message || '加载报表会话失败');
        }
      }
    };
    loadSession();
    return () => {
      cancelled = true;
    };
  }, [router.isReady, router.query.sessionId]);

  const busy = ['generating', 'previewing', 'creating'].includes(sqlStatus);
  const canPreview = Boolean(editedSql.trim()) && !busy;
  const canCreate = Boolean(editedSql.trim() && previewData) && !busy;
  const currentProject = useMemo(
    () => projects.find((item) => Number(item.id) === Number(projectId)),
    [projectId, projects],
  );

  const previewRecords = useMemo(() => {
    if (Array.isArray(previewData?.records)) return previewData.records;
    return buildRecordsFromPreviewData(previewData);
  }, [previewData]);
  const supersetResultReady = Boolean(
    supersetDraft.chartId || supersetDraft.dashboardId,
  );
  const createdResultSummary = useMemo(
    () => [
      {
        label: '图表类型',
        value:
          chartTypeOptions.find((item) => item.value === chartConfig.chartType)
            ?.label ||
          chartConfig.chartType ||
          '-',
      },
      {
        label: '预览行数',
        value: String(previewRecords.length || 0),
      },
      {
        label: '当前数据源',
        value:
          supersetDraft.datasource?.datasourceName ||
          supersetDraft.datasource?.datasourceKey ||
          supersetDraft.metadata?.projectName ||
          currentProject?.displayName ||
          '-',
      },
      {
        label: '创建耗时',
        value: runtimeMetrics.create?.totalMs
          ? `${runtimeMetrics.create.totalMs} ms`
          : '-',
      },
    ],
    [
      chartConfig.chartType,
      currentProject?.displayName,
      previewRecords.length,
      runtimeMetrics.create?.totalMs,
      supersetDraft.datasource?.datasourceKey,
      supersetDraft.datasource?.datasourceName,
      supersetDraft.metadata?.projectName,
    ],
  );
  const runtimeMetricItems = useMemo<
    Array<{ label: string; metrics?: TimingSummary | null }>
  >(
    () => [
      { label: '生成 SQL', metrics: runtimeMetrics.generate },
      { label: '预览数据', metrics: runtimeMetrics.preview },
      { label: '创建报表', metrics: runtimeMetrics.create },
    ],
    [runtimeMetrics],
  );
  const normalizedPreviewData = useMemo(() => {
    if (previewData?.data && previewData?.columns) return previewData;
    if (!previewRecords.length) return previewData;
    return {
      ...previewData,
      ...buildPreviewDataFromRecords(previewRecords),
    };
  }, [previewData, previewRecords]);
  const gooseTrace = useMemo<IntelligentReportGooseTrace | null>(() => {
    if (!gooseTraceState) return null;
    return buildIntelligentReportGooseTrace(gooseTraceState);
  }, [gooseTraceState]);

  const statusText = useMemo(() => {
    if (sqlStatus === 'generating') return '正在生成 SQL';
    if (sqlStatus === 'previewing') return '正在预览数据';
    if (sqlStatus === 'creating') return '正在创建 Superset 报表';
    if (sqlStatus === 'created') return 'Superset 报表已返回';
    if (sqlStatus === 'previewed') return '预览数据已返回';
    if (sqlStatus === 'error') return '执行失败';
    if (sqlStatus === 'ready') return 'SQL 可编辑';
    return '等待输入';
  }, [sqlStatus]);

  const onModeChange = (mode: AskingWorkbenchMode) => {
    if (mode === 'fast') router.push(Path.Home);
    if (mode === 'analyst') router.push(Path.HomeAskPlus);
  };

  const generateSql = async () => {
    if (!prompt.trim()) {
      message.warning('请输入报表需求');
      return;
    }
    if (!projectId) {
      message.warning('请先选择数据源');
      return;
    }
    setError('');
    setPreviewData(null);
    setLocalChart(null);
    setSupersetDraft({ urls: {} });
    setRuntimeMetrics({});
    setGooseTraceState(null);
    setTraceExpanded(true);
    const startedAt = Date.now();
    const pendingSteps = markPendingSteps([
      {
        key: 'generate:metadata',
        title: 'askdata.metadata',
        kind: 'mcp',
        detail: '读取相关表、字段与模型上下文',
        status: 'pending',
      },
      {
        key: 'generate:businessTerms',
        title: 'askdata.business_terms',
        kind: 'mcp',
        detail: '加载业务术语与口径映射',
        status: 'pending',
      },
      {
        key: 'generate:sqlExamples',
        title: 'askdata.sql_examples',
        kind: 'mcp',
        detail: '参考历史 SQL 案例',
        status: 'pending',
      },
      {
        key: 'generate:llmGenerate',
        title: 'llm.generate',
        kind: 'llm',
        detail: '组织 SQL 与说明',
        status: 'pending',
      },
    ]);
    setGooseTraceState(
      startTraceStage({
        question: prompt,
        currentActivity: 'Goose 正在整理上下文并生成 SQL',
        startedAt,
        pendingSteps,
        textPreview: prompt,
      }),
    );
    setSqlStatus('generating');
    try {
      const payload = await requestJson(
        '/api/intelligent-reports/sql/generate',
        {
          prompt,
          projectId,
          sessionId: reportSession.sessionId || undefined,
        },
      );
      if (payload.session?.sessionId) {
        const nextSession = {
          sessionId: String(payload.session.sessionId || ''),
          messageId: String(payload.session.messageId || ''),
          executionId: String(payload.session.executionId || ''),
        };
        setReportSession(nextSession);
        router.replace(
          {
            pathname: router.pathname,
            query: { ...router.query, sessionId: nextSession.sessionId },
          },
          undefined,
          { shallow: true, scroll: false },
        );
      }
      setTraceExpanded(true);
      setAskoneSql(payload.sql);
      setEditedSql(payload.sql);
      setRuntimeMetrics((current) => ({
        ...current,
        generate: payload.timings || null,
      }));
      setGooseTraceState((current) =>
        completeTraceStage({
          current,
          question: prompt,
          currentActivity: 'SQL 已生成，Goose 已返回候选结果',
          startedAt,
          completedSteps: buildTimedSteps(
            [
              {
                key: 'generate:metadata',
                title: 'askdata.metadata',
                kind: 'mcp',
                detail: '读取相关表、字段与模型上下文',
                timingKey: 'metadataMs',
              },
              {
                key: 'generate:businessTerms',
                title: 'askdata.business_terms',
                kind: 'mcp',
                detail: '加载业务术语与口径映射',
                timingKey: 'businessTermsMs',
              },
              {
                key: 'generate:sqlExamples',
                title: 'askdata.sql_examples',
                kind: 'mcp',
                detail: '参考历史 SQL 案例',
                timingKey: 'sqlExamplesMs',
              },
              {
                key: 'generate:llmGenerate',
                title: 'llm.generate',
                kind: 'llm',
                detail: '组织 SQL 与说明',
                timingKey: 'llmGenerateMs',
              },
            ],
            payload.timings,
          ),
          textPreview: payload.sql,
          totalMs: payload.timings?.totalMs,
        }),
      );
      setSqlStatus('ready');
      message.success('SQL 已生成');
    } catch (nextError: any) {
      setGooseTraceState((current) =>
        failTraceStage({
          current,
          question: prompt,
          currentActivity: nextError.message || 'SQL 生成失败',
          startedAt,
          failedSteps: markFailedSteps(
            pendingSteps,
            nextError.message || 'SQL 生成失败',
          ),
          textPreview: prompt,
        }),
      );
      setSqlStatus('error');
      setError(nextError.message || 'SQL 生成失败');
    }
  };

  const previewSql = async () => {
    if (!editedSql.trim()) return;
    if (!projectId) {
      message.warning('请先选择数据源');
      return;
    }
    setError('');
    setLocalChart(null);
    const startedAt = Date.now();
    const pendingSteps = markPendingSteps([
      {
        key: 'preview:query',
        title: 'askdata.query',
        kind: 'mcp',
        detail: '执行只读 SQL 预览',
        status: 'pending',
      },
    ]);
    setGooseTraceState((current) =>
      startTraceStage({
        current,
        question: prompt || editedSql,
        currentActivity: 'Goose 正在执行 SQL 预览',
        startedAt,
        pendingSteps,
        textPreview: editedSql,
      }),
    );
    setSqlStatus('previewing');
    setTraceExpanded(true);
    try {
      const payload = await requestJson(
        '/api/intelligent-reports/sql/preview',
        {
          sql: editedSql,
          limit: 50,
          projectId,
          ...reportSession,
        },
      );
      setPreviewData(payload.previewData);
      setRuntimeMetrics((current) => ({
        ...current,
        preview: payload.timings || null,
      }));
      const previewText = previewRecordsSnippet(
        Array.isArray(payload.previewData?.records)
          ? payload.previewData.records
          : buildRecordsFromPreviewData(payload.previewData),
      );
      setGooseTraceState((current) =>
        completeTraceStage({
          current,
          question: prompt || editedSql,
          currentActivity: '预览数据已返回',
          startedAt,
          completedSteps: buildTimedSteps(
            [
              {
                key: 'preview:query',
                title: 'askdata.query',
                kind: 'mcp',
                detail: '执行只读 SQL 预览',
                timingKey: 'queryMs',
              },
            ],
            payload.timings,
          ),
          textPreview: previewText,
          totalMs: payload.timings?.totalMs,
        }),
      );
      setSqlStatus('previewed');
      message.success('预览数据已返回');
    } catch (nextError: any) {
      const errorPayload = nextError?.payload || {};
      setGooseTraceState((current) =>
        failTraceStage({
          current,
          question: prompt || editedSql,
          currentActivity: nextError.message || 'SQL 预览失败',
          startedAt,
          failedSteps: markFailedStepByKey(
            buildTimedSteps(
              [
                {
                  key: 'preview:query',
                  title: 'askdata.query',
                  kind: 'mcp',
                  detail: '执行只读 SQL 预览',
                  timingKey: 'queryMs',
                },
              ],
              errorPayload.timings,
            ),
            errorPayload.failedStep,
            nextError.message || 'SQL 预览失败',
          ),
          textPreview: editedSql,
        }),
      );
      setRuntimeMetrics((current) => ({
        ...current,
        preview: errorPayload.timings || current.preview || null,
      }));
      setSqlStatus('error');
      setError(nextError.message || 'SQL 预览失败');
    }
  };

  const createSupersetReport = async () => {
    if (!editedSql.trim()) return;
    if (!projectId) {
      message.warning('请先选择数据源');
      return;
    }
    if (!previewRecords.length) {
      message.warning('请先预览数据');
      return;
    }
    setError('');
    const startedAt = Date.now();
    const pendingSteps = markPendingSteps([
      {
        key: 'create:auth',
        title: 'superset.auth.exchange',
        kind: 'mcp',
        detail: '连接 Superset 会话',
        status: 'pending',
      },
      {
        key: 'create:dataset',
        title: 'superset.dataset.resolve',
        kind: 'mcp',
        detail: '解析当前数据源',
        status: 'pending',
      },
      {
        key: 'create:chart',
        title: 'superset.chart.create',
        kind: 'mcp',
        detail: chartConfig.chartTitle,
        status: 'pending',
      },
      {
        key: 'create:dashboard',
        title: 'superset.dashboard.create',
        kind: 'mcp',
        detail: chartConfig.dashboardTitle,
        status: 'pending',
      },
      {
        key: 'create:link',
        title: 'superset.dashboard.add_chart',
        kind: 'mcp',
        detail: '将图表挂到报表布局',
        status: 'pending',
      },
    ]);
    setGooseTraceState((current) =>
      startTraceStage({
        current,
        question: prompt || chartConfig.chartTitle,
        currentActivity: 'Goose 正在创建图表与报表',
        startedAt,
        pendingSteps,
        textPreview: editedSql,
      }),
    );
    setSqlStatus('creating');
    setTraceExpanded(true);
    try {
      const nextLocalChart = buildLocalChartState({
        chartConfig,
        previewRecords,
        prompt,
      });
      const payload = await requestJson(
        '/api/intelligent-reports/superset/create',
        {
          sql: editedSql,
          projectId,
          ...reportSession,
          ...chartConfig,
        },
      );
      setSupersetDraft(payload);
      setRuntimeMetrics((current) => ({
        ...current,
        create: payload.timings || null,
      }));
      setGooseTraceState((current) =>
        completeTraceStage({
          current,
          question: prompt || chartConfig.chartTitle,
          currentActivity: '图表和报表已创建，结果继续留在 AskOne 展示',
          startedAt,
          completedSteps: buildTimedSteps(
            [
              {
                key: 'create:auth',
                title: 'superset.auth.exchange',
                kind: 'mcp',
                detail: '连接 Superset 会话',
                timingKey: 'authMs',
              },
              {
                key: 'create:dataset',
                title: 'superset.dataset.resolve',
                kind: 'mcp',
                detail: '解析当前数据源',
                timingKey: 'resolveDatasetMs',
              },
              {
                key: 'create:chart',
                title: 'superset.chart.create',
                kind: 'mcp',
                detail: chartConfig.chartTitle,
                timingKey: 'chartCreateMs',
              },
              {
                key: 'create:dashboard',
                title: 'superset.dashboard.create',
                kind: 'mcp',
                detail: chartConfig.dashboardTitle,
                timingKey: 'dashboardCreateMs',
              },
              {
                key: 'create:link',
                title: 'superset.dashboard.add_chart',
                kind: 'mcp',
                detail: '将图表挂到报表布局',
                timingKey: 'dashboardLinkMs',
              },
            ],
            payload.timings,
          ),
          textPreview: `Dataset ID: ${payload.datasetId || '-'}\nChart ID: ${
            payload.chartId || '-'
          }\nDashboard ID: ${payload.dashboardId || '-'}`,
          totalMs: payload.timings?.totalMs,
        }),
      );
      setLocalChart(nextLocalChart);
      setSqlStatus('created');
      message.success('报表已创建，并已留在 AskOne 中展示');
    } catch (nextError: any) {
      const errorPayload = nextError?.payload || {};
      setGooseTraceState((current) =>
        failTraceStage({
          current,
          question: prompt || chartConfig.chartTitle,
          currentActivity: nextError.message || 'Superset 创建失败',
          startedAt,
          failedSteps: markFailedStepByKey(
            buildTimedSteps(
              [
                {
                  key: 'create:auth',
                  title: 'superset.auth.exchange',
                  kind: 'mcp',
                  detail: '连接 Superset 会话',
                  timingKey: 'authMs',
                },
                {
                  key: 'create:dataset',
                  title: 'superset.dataset.resolve',
                  kind: 'mcp',
                  detail: '解析当前数据源',
                  timingKey: 'resolveDatasetMs',
                },
                {
                  key: 'create:chart',
                  title: 'superset.chart.create',
                  kind: 'mcp',
                  detail: chartConfig.chartTitle,
                  timingKey: 'chartCreateMs',
                },
                {
                  key: 'create:dashboard',
                  title: 'superset.dashboard.create',
                  kind: 'mcp',
                  detail: chartConfig.dashboardTitle,
                  timingKey: 'dashboardCreateMs',
                },
                {
                  key: 'create:link',
                  title: 'superset.dashboard.add_chart',
                  kind: 'mcp',
                  detail: '将图表挂到报表布局',
                  timingKey: 'dashboardLinkMs',
                },
              ],
              errorPayload.timings,
            ),
            errorPayload.failedStep,
            nextError.message || 'Superset 创建失败',
          ),
          textPreview: editedSql,
        }),
      );
      setRuntimeMetrics((current) => ({
        ...current,
        create: errorPayload.timings || current.create || null,
      }));
      setSqlStatus('error');
      setError(nextError.message || 'Superset 创建失败');
    }
  };

  const switchProject = async (nextProjectId: number) => {
    setError('');
    try {
      const payload = await requestJson('/api/projects/switch', {
        projectId: nextProjectId,
      });
      setProjectId(nextProjectId);
      setReportSession({ sessionId: '', messageId: '', executionId: '' });
      setAskoneSql('');
      setEditedSql('');
      setPreviewData(null);
      setLocalChart(null);
      setSupersetDraft({ urls: {} });
      setRuntimeMetrics({});
      setGooseTraceState(null);
      setTraceExpanded(true);
      setSqlStatus('idle');
      router.replace(
        {
          pathname: router.pathname,
          query: Object.fromEntries(
            Object.entries(router.query).filter(([key]) => key !== 'sessionId'),
          ),
        },
        undefined,
        { shallow: true, scroll: false },
      );
      window.dispatchEvent(
        new CustomEvent('askone:project-switched', {
          detail: { projectId: nextProjectId },
        }),
      );
      message.success(
        payload?.runtimeRecycle?.skipped ? '数据源已切换' : '项目已切换',
      );
    } catch (nextError: any) {
      setError(nextError.message || '切换数据源失败');
    }
  };

  return (
    <SiderLayout
      loading={false}
      sidebar={homeSidebar}
      mobileSidebarMode="hidden"
    >
      <AskingWorkbenchModeBar
        mode="analyst"
        title="智能报表"
        description="从自然语言到 SQL 预览，再创建 Superset 图表和报表"
        onModeChange={onModeChange}
        variant="goose"
      />
      <Surface>
        <GooseLikeMessage label="AskOne" role="assistant">
          <Stack>
            <Panel>
              <Stack>
                <Title level={5}>数据源</Title>
                <Toolbar>
                  <Select
                    style={{ minWidth: 280 }}
                    loading={projectLoading}
                    value={projectId || undefined}
                    placeholder="选择 AskOne 项目 / 数据源"
                    options={projects.map((item) => ({
                      label: item.isDemo
                        ? `${item.displayName} · demo`
                        : item.displayName,
                      value: item.id,
                    }))}
                    onChange={switchProject}
                  />
                  <Text type="secondary">
                    {currentProject
                      ? `当前使用 ${currentProject.displayName}${currentProject.datasourceId ? ` · ${currentProject.datasourceId}` : ''}`
                      : '请先选择数据源'}
                  </Text>
                </Toolbar>
                <Title level={5}>报表需求</Title>
                <TextArea
                  value={prompt}
                  autoSize={{ minRows: 3, maxRows: 6 }}
                  placeholder="例如：按月份统计今年订单金额，并展示 Top 10 客户贡献"
                  onChange={(event) => setPrompt(event.target.value)}
                />
                <Toolbar>
                  <Button
                    type="primary"
                    loading={sqlStatus === 'generating'}
                    onClick={generateSql}
                  >
                    生成 SQL
                  </Button>
                  <Text type="secondary">{statusText}</Text>
                </Toolbar>
              </Stack>
            </Panel>

            {error && <Alert type="error" showIcon message={error} />}

            {gooseTrace && (
              <TracePanel>
                <TraceCollapse
                  bordered={false}
                  activeKey={traceExpanded ? ['trace'] : []}
                  onChange={(keys) =>
                    setTraceExpanded(
                      Array.isArray(keys)
                        ? keys.includes('trace')
                        : String(keys || '') === 'trace',
                    )
                  }
                >
                  <Collapse.Panel
                    key="trace"
                    header={
                      <TraceHeader>
                        <TraceHeaderMain>
                          <span>Goose 思考过程</span>
                          {gooseTrace.trace.tools?.length ? (
                            <Tag>{gooseTrace.trace.tools.length} 步</Tag>
                          ) : null}
                          {gooseTrace.trace.metrics?.length ? (
                            <Tag color="blue">
                              {gooseTrace.status === 'failed'
                                ? '失败'
                                : gooseTrace.processing
                                  ? '进行中'
                                  : '可回放'}
                            </Tag>
                          ) : null}
                        </TraceHeaderMain>
                      </TraceHeader>
                    }
                  >
                    <GooseLiveTraceView
                      processing={gooseTrace.processing}
                      status={gooseTrace.status}
                      trace={gooseTrace.trace}
                    />
                  </Collapse.Panel>
                </TraceCollapse>
              </TracePanel>
            )}

            {(runtimeMetrics.generate ||
              runtimeMetrics.preview ||
              runtimeMetrics.create) && (
              <Panel>
                <Space direction="vertical" size={10} style={{ width: '100%' }}>
                  <Title level={5}>链路耗时</Title>
                  <MetricsGrid>
                    {runtimeMetricItems.map(({ label, metrics }) => (
                      <MetricsCard key={label}>
                        <MetricsTitle>{label}</MetricsTitle>
                        <MetricsTotal>
                          总耗时 {metrics?.totalMs ?? '-'} ms
                        </MetricsTotal>
                        <MetricsSteps>
                          {metrics?.steps &&
                          Object.keys(metrics.steps).length ? (
                            Object.entries(metrics.steps).map(
                              ([key, value]) => (
                                <div key={key}>
                                  {key} {Number(value)} ms
                                </div>
                              ),
                            )
                          ) : (
                            <div>暂未记录</div>
                          )}
                        </MetricsSteps>
                      </MetricsCard>
                    ))}
                  </MetricsGrid>
                </Space>
              </Panel>
            )}

            <TwoColumns>
              <Panel>
                <Stack>
                  <Title level={5}>SQL</Title>
                  <TextArea
                    value={editedSql}
                    autoSize={{ minRows: 12, maxRows: 22 }}
                    placeholder="生成后可在这里编辑 SQL"
                    onChange={(event) => setEditedSql(event.target.value)}
                  />
                  {askoneSql && editedSql !== askoneSql && (
                    <Text type="secondary">
                      已基于 AskOne 生成 SQL 手动调整
                    </Text>
                  )}
                  <Toolbar>
                    <Button disabled={!canPreview} onClick={previewSql}>
                      预览数据
                    </Button>
                  </Toolbar>
                </Stack>
              </Panel>

              <Panel>
                <Stack>
                  <Title level={5}>Superset</Title>
                  <Input
                    value={chartConfig.chartTitle}
                    placeholder="图表标题"
                    onChange={(event) =>
                      setChartConfig((current) => ({
                        ...current,
                        chartTitle: event.target.value,
                      }))
                    }
                  />
                  <Input
                    value={chartConfig.dashboardTitle}
                    placeholder="报表标题"
                    onChange={(event) =>
                      setChartConfig((current) => ({
                        ...current,
                        dashboardTitle: event.target.value,
                      }))
                    }
                  />
                  <Select
                    value={chartConfig.chartType}
                    options={chartTypeOptions}
                    onChange={(chartType) =>
                      setChartConfig((current) => ({ ...current, chartType }))
                    }
                  />
                  <Button
                    type="primary"
                    disabled={!canCreate}
                    loading={sqlStatus === 'creating'}
                    onClick={createSupersetReport}
                  >
                    {supersetResultReady
                      ? '重新创建图表/报表'
                      : '创建图表/报表'}
                  </Button>
                  {sqlStatus === 'error' && previewRecords.length ? (
                    <Text type="secondary">
                      当前创建链路失败后可直接调整配置并再次创建。
                    </Text>
                  ) : null}
                  {supersetResultReady && (
                    <ResultLinks>
                      <Tag color="blue">已同步到 Superset</Tag>
                      <Text type="secondary">
                        图表和报表对象已创建，当前继续在 AskOne 内预览与回放。
                      </Text>
                      <ResultSummaryGrid>
                        {createdResultSummary.map((item) => (
                          <ResultSummaryCard key={item.label}>
                            <ResultSummaryLabel>
                              {item.label}
                            </ResultSummaryLabel>
                            <ResultSummaryValue>
                              {item.value}
                            </ResultSummaryValue>
                          </ResultSummaryCard>
                        ))}
                      </ResultSummaryGrid>
                      <Collapse ghost defaultActiveKey={[]}>
                        <Collapse.Panel header="Superset 同步记录" key="draft">
                          <ResultLinks>
                            <Text>
                              Dataset ID: {supersetDraft.datasetId || '-'}
                            </Text>
                            <Text>
                              Database ID: {supersetDraft.databaseId || '-'}
                            </Text>
                            <Text>
                              Chart ID: {supersetDraft.chartId || '-'}
                            </Text>
                            <Text>
                              Dashboard ID: {supersetDraft.dashboardId || '-'}
                            </Text>
                            <Text>
                              AskOne Datasource:{' '}
                              {supersetDraft.datasource?.datasourceName ||
                                supersetDraft.datasource?.datasourceKey ||
                                currentProject?.datasourceId ||
                                '-'}
                            </Text>
                          </ResultLinks>
                        </Collapse.Panel>
                      </Collapse>
                      {reportSession.sessionId ? (
                        <Button
                          type="link"
                          style={{ paddingInline: 0, width: 'fit-content' }}
                          onClick={() =>
                            router.push(
                              `${Path.HomeAskPlus}/${encodeURIComponent(
                                reportSession.sessionId,
                              )}`,
                            )
                          }
                        >
                          在 Ask+ 中查看会话
                        </Button>
                      ) : null}
                    </ResultLinks>
                  )}
                </Stack>
              </Panel>
            </TwoColumns>

            <Panel>
              <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <Space align="center" size={8} wrap>
                  <Title level={5} style={{ margin: 0 }}>
                    智能图表
                  </Title>
                  {supersetResultReady ? <Tag color="blue">已创建</Tag> : null}
                </Space>
                {!localChart ? (
                  <MutedBlock>
                    创建图表后，这里会直接显示 AskOne 内的图表结果，不再跳转到
                    Superset。
                  </MutedBlock>
                ) : localChart.chartType === 'table' ? (
                  <PreviewData
                    loading={false}
                    previewData={normalizedPreviewData}
                    locale={{ emptyText: '暂无图表数据' }}
                  />
                ) : localChart.schema ? (
                  <ChartSurface>
                    <Chart
                      spec={{
                        ...localChart.schema,
                        title: localChart.title,
                      }}
                      values={localChart.records}
                      width="100%"
                      height={320}
                      hideActions
                    />
                  </ChartSurface>
                ) : (
                  <MutedBlock>
                    当前数据暂时无法生成图表，可改用表格查看。
                  </MutedBlock>
                )}
              </Space>
            </Panel>

            <Panel>
              <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <Title level={5}>预览数据</Title>
                <PreviewData
                  loading={sqlStatus === 'previewing'}
                  previewData={normalizedPreviewData}
                  locale={{ emptyText: '暂无预览数据' }}
                />
              </Space>
            </Panel>
          </Stack>
        </GooseLikeMessage>
      </Surface>
    </SiderLayout>
  );
}
