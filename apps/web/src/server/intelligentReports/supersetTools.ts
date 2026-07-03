import axios, { AxiosInstance } from 'axios';
import { getProjectConfig } from '@/lib/authorization';
import { listDatasourceConfigsCached } from '@/server/configCenter/metadataCache';
import {
  buildTimings,
  measureStep,
  withTimingFailure,
} from '@/server/intelligentReports/timing';

type SupersetConfig = {
  baseUrl: string;
  username: string;
  password: string;
  provider: string;
  datasetId?: number;
  databaseId?: number;
};

type DashboardLayoutNode = {
  id: string;
  type: string;
  children: string[];
  parents: string[];
  meta?: Record<string, any>;
};

type DashboardLayout = Record<string, DashboardLayoutNode>;

export type SupersetCreateInput = {
  sql: string;
  chartType: string;
  chartTitle: string;
  dashboardTitle: string;
  projectId?: number;
};

type SupersetTarget = {
  datasetId?: number;
  databaseId?: number;
  datasetName?: string;
  datasourceKey?: string;
  datasourceName?: string;
  projectId?: number;
  source?: 'args' | 'project_config' | 'datasource_config' | 'env';
};

const readOptionalNumber = (value: any) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
};

const normalizeSupersetPublicBaseUrl = (baseUrl: string) =>
  String(baseUrl || '')
    .replace(/\/+$/, '')
    .replace('host.docker.internal', 'localhost');

export const buildSupersetUrl = (baseUrl: string, path: string) =>
  `${normalizeSupersetPublicBaseUrl(baseUrl)}/${String(path || '').replace(/^\/+/, '')}`;

export const readSupersetConfig = (): SupersetConfig => {
  const config = {
    baseUrl: String(process.env.SUPERSET_BASE_URL || '').replace(/\/+$/, ''),
    username: String(process.env.SUPERSET_USERNAME || ''),
    password: String(process.env.SUPERSET_PASSWORD || ''),
    provider: String(process.env.SUPERSET_PROVIDER || 'db'),
    datasetId: readOptionalNumber(process.env.SUPERSET_DATASET_ID),
    databaseId: readOptionalNumber(process.env.SUPERSET_DATABASE_ID),
  };
  const missing = [
    !config.baseUrl ? 'SUPERSET_BASE_URL' : '',
    !config.username ? 'SUPERSET_USERNAME' : '',
    !config.password ? 'SUPERSET_PASSWORD' : '',
  ].filter(Boolean);
  if (missing.length) {
    throw new Error(`Superset 未配置：缺少 ${missing.join(', ')}`);
  }
  return config;
};

export const assertSupersetReadOnlySql = (sql: string) => {
  const normalized = String(sql || '')
    .trim()
    .replace(/;+\s*$/, '')
    .toLowerCase();
  if (!/^(select|with)\b/.test(normalized)) {
    throw new Error('Superset 报表只允许 SELECT/WITH SQL');
  }
  if (
    /\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|merge|call|execute)\b/.test(
      normalized,
    )
  ) {
    throw new Error('Superset 报表 SQL 包含非只读关键字');
  }
};

const cookieHeaderFrom = (headers: any) => {
  const cookies = headers?.['set-cookie'];
  if (!Array.isArray(cookies)) return '';
  return cookies.map((cookie) => String(cookie).split(';')[0]).join('; ');
};

const mergeCookieHeaders = (...values: Array<string | undefined>) => {
  const cookies = new Map<string, string>();
  values
    .filter(Boolean)
    .flatMap((value) => String(value).split('; '))
    .forEach((entry) => {
      const [name, ...rest] = entry.split('=');
      if (!name || !rest.length) return;
      cookies.set(name, `${name}=${rest.join('=')}`);
    });
  return Array.from(cookies.values()).join('; ');
};

const formatSupersetError = (error: any) => {
  const response = error?.response;
  const detail =
    response?.data?.errors?.[0]?.message ||
    response?.data?.message ||
    error?.message ||
    String(error);
  return new Error(
    response?.status
      ? `Superset 请求失败（${response.status}）：${detail}`
      : detail,
  );
};

const parseJsonObject = (value: any) => {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return typeof value === 'object' ? value : {};
};

const buildDashboardLayoutWithChart = ({
  currentLayout,
  chartId,
  sliceName,
}: {
  currentLayout: DashboardLayout;
  chartId: number;
  sliceName: string;
}) => {
  const layout: DashboardLayout = Object.keys(currentLayout || {}).length
    ? { ...currentLayout }
    : {
        ROOT_ID: {
          id: 'ROOT_ID',
          type: 'ROOT',
          children: ['GRID_ID'],
          parents: [],
        },
        GRID_ID: {
          id: 'GRID_ID',
          type: 'GRID',
          children: [],
          parents: ['ROOT_ID'],
        },
      };

  if (!layout.ROOT_ID) {
    layout.ROOT_ID = {
      id: 'ROOT_ID',
      type: 'ROOT',
      children: ['GRID_ID'],
      parents: [],
    };
  }
  if (!layout.GRID_ID) {
    layout.GRID_ID = {
      id: 'GRID_ID',
      type: 'GRID',
      children: [],
      parents: ['ROOT_ID'],
    };
  }
  if (!Array.isArray(layout.ROOT_ID.children)) {
    layout.ROOT_ID.children = ['GRID_ID'];
  } else if (!layout.ROOT_ID.children.includes('GRID_ID')) {
    layout.ROOT_ID.children.push('GRID_ID');
  }
  if (!Array.isArray(layout.GRID_ID.children)) {
    layout.GRID_ID.children = [];
  }

  const chartNode = `CHART-${chartId}`;
  if (layout[chartNode]) return layout;

  const rowNode = `ROW-${chartId}`;
  layout.GRID_ID.children.push(rowNode);
  layout[rowNode] = {
    id: rowNode,
    type: 'ROW',
    children: [chartNode],
    parents: ['GRID_ID'],
    meta: { background: 'BACKGROUND_TRANSPARENT' },
  };
  layout[chartNode] = {
    id: chartNode,
    type: 'CHART',
    children: [],
    parents: [rowNode],
    meta: {
      chartId,
      height: 50,
      width: 12,
      sliceName,
    },
  };
  return layout;
};

const createSupersetClient = async (config = readSupersetConfig()) => {
  try {
    const client = axios.create({
      baseURL: config.baseUrl,
      timeout: 30000,
      headers: { 'content-type': 'application/json' },
    });
    const login = await client.post('/api/v1/security/login', {
      username: config.username,
      password: config.password,
      provider: config.provider,
      refresh: true,
    });
    const accessToken = login.data?.access_token;
    if (!accessToken) throw new Error('Superset 登录失败：未返回 access_token');
    const loginCookie = cookieHeaderFrom(login.headers);
    client.defaults.headers.common.Authorization = `Bearer ${accessToken}`;
    if (loginCookie) client.defaults.headers.common.Cookie = loginCookie;
    const csrf = await client.get('/api/v1/security/csrf_token/');
    const csrfToken = csrf.data?.result;
    const csrfCookie = cookieHeaderFrom(csrf.headers);
    const mergedCookie = mergeCookieHeaders(loginCookie, csrfCookie);
    if (mergedCookie) client.defaults.headers.common.Cookie = mergedCookie;
    if (csrfToken) client.defaults.headers.common['X-CSRFToken'] = csrfToken;
    return client;
  } catch (error: any) {
    throw formatSupersetError(error);
  }
};

export const exchangeSupersetAuth = async () => {
  const config = readSupersetConfig();
  await createSupersetClient(config);
  return {
    baseUrl: config.baseUrl,
    authenticated: true,
    username: config.username,
  };
};

export const validateSupersetSql = async (sql: string) => {
  assertSupersetReadOnlySql(sql);
  return {
    valid: true,
    normalizedSql: String(sql || '')
      .trim()
      .replace(/;+\s*$/, ''),
  };
};

const getDatasourceForProject = (datasources: any[], projectId: number) =>
  datasources.find((item) => {
    const projectIds = [
      item.value?.projectId,
      ...(item.value?.projectIds || []),
    ]
      .map((value: any) => Number(value))
      .filter((value: number) => Number.isFinite(value));
    return projectIds.includes(projectId);
  });

const readSupersetTargetFromValue = (value: any = {}) => {
  const superset = value?.superset || {};
  return {
    datasetId: readOptionalNumber(
      superset.datasetId || value?.supersetDatasetId,
    ),
    databaseId: readOptionalNumber(
      superset.databaseId || value?.supersetDatabaseId,
    ),
    datasetName: String(
      superset.datasetName || value?.supersetDatasetName || '',
    ),
  };
};

export const resolveSupersetDataset = async (
  args: {
    datasetId?: number;
    databaseId?: number;
    sql?: string;
    projectId?: number;
  } = {},
) => {
  const config = readSupersetConfig();
  const argDatasetId = readOptionalNumber(args.datasetId);
  const argDatabaseId = readOptionalNumber(args.databaseId);
  if (argDatasetId || argDatabaseId) {
    return {
      datasetId: argDatasetId,
      databaseId: argDatabaseId,
      datasetName: argDatasetId ? `dataset:${argDatasetId}` : undefined,
      projectId: readOptionalNumber(args.projectId),
      source: 'args' as const,
    };
  }

  const projectId = readOptionalNumber(args.projectId);
  if (projectId) {
    const [projectConfig, datasources] = await Promise.all([
      getProjectConfig(projectId).catch(() => ({})),
      listDatasourceConfigsCached().catch(() => []),
    ]);

    const projectTarget = readSupersetTargetFromValue(projectConfig);
    if (projectTarget.datasetId || projectTarget.databaseId) {
      return {
        ...projectTarget,
        datasetName:
          projectTarget.datasetName ||
          (projectTarget.datasetId
            ? `dataset:${projectTarget.datasetId}`
            : undefined),
        projectId,
        source: 'project_config' as const,
      };
    }

    const datasource = getDatasourceForProject(datasources, projectId);
    const datasourceTarget = readSupersetTargetFromValue(
      datasource?.value || {},
    );
    if (datasourceTarget.datasetId || datasourceTarget.databaseId) {
      return {
        ...datasourceTarget,
        datasetName:
          datasourceTarget.datasetName ||
          datasource?.value?.displayName ||
          (datasourceTarget.datasetId
            ? `dataset:${datasourceTarget.datasetId}`
            : undefined),
        datasourceKey: datasource?.key || '',
        datasourceName: datasource?.value?.displayName || '',
        projectId,
        source: 'datasource_config' as const,
      };
    }
  }

  const datasetId = config.datasetId;
  const databaseId = config.databaseId;
  if (!datasetId && !databaseId) {
    throw new Error(
      'Superset 缺少数据集配置：请在项目配置、数据源配置或环境变量中设置 dataset/database 目标',
    );
  }
  return {
    datasetId,
    databaseId,
    datasetName: datasetId ? `dataset:${datasetId}` : undefined,
    projectId,
    source: 'env' as const,
  };
};

export const createSupersetChart = async ({
  sql,
  chartType,
  chartTitle,
  projectId,
}: {
  sql: string;
  chartType: string;
  chartTitle: string;
  projectId?: number;
}) => {
  await validateSupersetSql(sql);
  const config = readSupersetConfig();
  const target = await resolveSupersetDataset({ projectId });
  const client = await createSupersetClient(config);
  return createChart({
    client,
    config,
    target,
    input: {
      sql,
      chartType,
      chartTitle,
      dashboardTitle: '',
      projectId,
    },
  });
};

const createChart = async ({
  client,
  config,
  target,
  input,
}: {
  client: AxiosInstance;
  config: SupersetConfig;
  target: SupersetTarget;
  input: SupersetCreateInput;
}) => {
  const datasetId = target.datasetId;
  if (!datasetId) {
    throw new Error(
      '创建 Superset 图表需要可用的 Superset datasetId；P1 会补 dataset.create_virtual',
    );
  }
  let response;
  try {
    response = await client.post('/api/v1/chart/', {
      slice_name: input.chartTitle,
      viz_type: input.chartType,
      datasource_id: datasetId,
      datasource_type: 'table',
      params: JSON.stringify({
        query_mode: 'raw',
        sql: input.sql,
        viz_type: input.chartType,
      }),
    });
  } catch (error: any) {
    throw formatSupersetError(error);
  }
  const chartId = Number(response.data?.result?.id || response.data?.id);
  if (!Number.isFinite(chartId)) throw new Error('Superset 未返回 chart id');
  return {
    chartId,
    sliceName: input.chartTitle,
    url: buildSupersetUrl(
      config.baseUrl,
      `/superset/explore/?slice_id=${chartId}`,
    ),
    raw: response.data,
  };
};

export const createSupersetDashboard = async ({ title }: { title: string }) => {
  const config = readSupersetConfig();
  const client = await createSupersetClient(config);
  return createDashboard({ client, config, title });
};

const createDashboard = async ({
  client,
  config,
  title,
}: {
  client: AxiosInstance;
  config: SupersetConfig;
  title: string;
}) => {
  let response;
  try {
    response = await client.post('/api/v1/dashboard/', {
      dashboard_title: title,
    });
  } catch (error: any) {
    throw formatSupersetError(error);
  }
  const dashboardId = Number(response.data?.result?.id || response.data?.id);
  if (!Number.isFinite(dashboardId)) {
    throw new Error('Superset 未返回 dashboard id');
  }
  return {
    dashboardId,
    url: buildSupersetUrl(
      config.baseUrl,
      `/superset/dashboard/${dashboardId}/`,
    ),
    raw: response.data,
  };
};

export const addSupersetChartToDashboard = async ({
  dashboardId,
  chartId,
  sliceName,
}: {
  dashboardId: number;
  chartId: number;
  sliceName?: string;
}) => {
  const config = readSupersetConfig();
  const client = await createSupersetClient(config);
  return addChartToDashboard({
    client,
    config,
    dashboardId,
    chartId,
    sliceName,
  });
};

const addChartToDashboard = async ({
  client,
  config,
  dashboardId,
  chartId,
  sliceName,
}: {
  client: AxiosInstance;
  config: SupersetConfig;
  dashboardId: number;
  chartId: number;
  sliceName?: string;
}) => {
  let chartResponse;
  try {
    chartResponse = await client.get(`/api/v1/chart/${chartId}`);
  } catch (error: any) {
    throw formatSupersetError(error);
  }
  const chart = chartResponse.data?.result || {};
  const currentDashboardIds = Array.isArray(chart.dashboards)
    ? chart.dashboards
        .map((item: any) =>
          typeof item === 'number' ? item : Number(item?.id || item),
        )
        .filter((item: number) => Number.isFinite(item))
    : [];
  const nextDashboardIds = Array.from(
    new Set([...currentDashboardIds, dashboardId]),
  );
  try {
    await client.put(`/api/v1/chart/${chartId}`, {
      dashboards: nextDashboardIds,
      slice_name: sliceName || chart.slice_name || `Chart ${chartId}`,
    });
  } catch (error: any) {
    throw formatSupersetError(error);
  }

  let current;
  try {
    current = await client.get(`/api/v1/dashboard/${dashboardId}`);
  } catch (error: any) {
    throw formatSupersetError(error);
  }
  const dashboard = current.data?.result || {};
  const nextLayout = buildDashboardLayoutWithChart({
    currentLayout: parseJsonObject(dashboard.position_json) as DashboardLayout,
    chartId,
    sliceName:
      sliceName ||
      chart.slice_name ||
      dashboard?.charts?.find?.((item: any) => Number(item?.id) === chartId)
        ?.slice_name ||
      `Chart ${chartId}`,
  });
  const nextMetadata = {
    timed_refresh_immune_slices: [],
    expanded_slices: {},
    refresh_frequency: 0,
    color_scheme: '',
    label_colors: {},
    shared_label_colors: {},
    color_scheme_domain: [],
    cross_filters_enabled: false,
    ...parseJsonObject(dashboard.json_metadata),
  };
  let response;
  try {
    response = await client.put(`/api/v1/dashboard/${dashboardId}`, {
      dashboard_title: dashboard.dashboard_title,
      position_json: JSON.stringify(nextLayout),
      json_metadata: JSON.stringify(nextMetadata),
    });
  } catch (error: any) {
    throw formatSupersetError(error);
  }
  return {
    dashboardId,
    chartId,
    url: buildSupersetUrl(
      config.baseUrl,
      `/superset/dashboard/${dashboardId}/`,
    ),
    raw: response.data,
  };
};

export const getSupersetDashboard = async (dashboardId: number) => {
  const config = readSupersetConfig();
  const client = await createSupersetClient(config);
  let response;
  try {
    response = await client.get(`/api/v1/dashboard/${dashboardId}`);
  } catch (error: any) {
    throw formatSupersetError(error);
  }
  return {
    dashboardId,
    url: buildSupersetUrl(
      config.baseUrl,
      `/superset/dashboard/${dashboardId}/`,
    ),
    raw: response.data,
  };
};

export const callSupersetTool = async (tool: string, args: any = {}) => {
  if (tool === 'superset.auth.exchange') {
    return exchangeSupersetAuth();
  }
  if (tool === 'superset.dataset.resolve') {
    return resolveSupersetDataset(args);
  }
  if (tool === 'superset.sql.validate') {
    return validateSupersetSql(String(args.sql || ''));
  }
  if (tool === 'superset.chart.create') {
    return createSupersetChart({
      sql: String(args.sql || ''),
      chartType: String(args.chartType || args.vizType || 'table'),
      chartTitle: String(args.chartTitle || args.title || 'AskOne Chart'),
      projectId: readOptionalNumber(args.projectId),
    });
  }
  if (tool === 'superset.dashboard.create') {
    return createSupersetDashboard({
      title: String(args.dashboardTitle || args.title || 'AskOne Dashboard'),
    });
  }
  if (tool === 'superset.dashboard.add_chart') {
    return addSupersetChartToDashboard({
      dashboardId: Number(args.dashboardId),
      chartId: Number(args.chartId),
      sliceName: String(args.sliceName || args.chartTitle || ''),
    });
  }
  if (tool === 'superset.dashboard.get') {
    return getSupersetDashboard(Number(args.dashboardId));
  }
  const error = new Error(`未知 Superset MCP 工具：${tool}`) as Error & {
    statusCode?: number;
  };
  error.statusCode = 404;
  throw error;
};

export const createSupersetReport = async (input: SupersetCreateInput) => {
  const startedAt = Date.now();
  const timingSteps: Record<string, number> = {};
  try {
    await measureStep(timingSteps, 'validateSqlMs', () =>
      validateSupersetSql(input.sql),
    );
  } catch (error) {
    throw withTimingFailure({
      error,
      startedAt,
      steps: timingSteps,
      failedStep: 'create:auth',
    });
  }
  let config;
  try {
    config = await measureStep(timingSteps, 'readConfigMs', async () =>
      readSupersetConfig(),
    );
  } catch (error) {
    throw withTimingFailure({
      error,
      startedAt,
      steps: timingSteps,
      failedStep: 'create:auth',
    });
  }
  let target;
  try {
    target = await measureStep(timingSteps, 'resolveDatasetMs', () =>
      resolveSupersetDataset({ projectId: input.projectId }),
    );
  } catch (error) {
    throw withTimingFailure({
      error,
      startedAt,
      steps: timingSteps,
      failedStep: 'create:dataset',
    });
  }
  let client;
  try {
    client = await measureStep(timingSteps, 'authMs', () =>
      createSupersetClient(config),
    );
  } catch (error) {
    throw withTimingFailure({
      error,
      startedAt,
      steps: timingSteps,
      failedStep: 'create:auth',
    });
  }
  let chart;
  try {
    chart = await measureStep(timingSteps, 'chartCreateMs', () =>
      createChart({ client, config, target, input }),
    );
  } catch (error) {
    throw withTimingFailure({
      error,
      startedAt,
      steps: timingSteps,
      failedStep: 'create:chart',
    });
  }
  let dashboard;
  try {
    dashboard = await measureStep(timingSteps, 'dashboardCreateMs', () =>
      createDashboard({
        client,
        config,
        title: input.dashboardTitle,
      }),
    );
  } catch (error) {
    throw withTimingFailure({
      error,
      startedAt,
      steps: timingSteps,
      failedStep: 'create:dashboard',
    });
  }
  try {
    await measureStep(timingSteps, 'dashboardLinkMs', () =>
      addChartToDashboard({
        client,
        config,
        dashboardId: dashboard.dashboardId,
        chartId: chart.chartId,
        sliceName: chart.sliceName,
      }),
    );
  } catch (error) {
    throw withTimingFailure({
      error,
      startedAt,
      steps: timingSteps,
      failedStep: 'create:link',
    });
  }
  return {
    datasetId: target.datasetId,
    databaseId: target.databaseId,
    chartId: chart.chartId,
    dashboardId: dashboard.dashboardId,
    timings: buildTimings(startedAt, timingSteps),
    datasource: {
      projectId: target.projectId,
      datasourceKey: target.datasourceKey,
      datasourceName: target.datasourceName,
      datasetName: target.datasetName,
      source: target.source,
    },
    urls: {
      chart: chart.url,
      dashboard: dashboard.url,
    },
    raw: {
      chart: chart.raw,
      dashboard: dashboard.raw,
    },
  };
};
