import type { Knex } from 'knex';

type UsageRow = Record<string, any>;

export const SOURCE_ROW_LIMIT = 5000;
const SOURCE_QUERY_LIMIT = SOURCE_ROW_LIMIT + 1;

export type UsageAnalyticsRows = {
  projects?: UsageRow[];
  apiHistory?: UsageRow[];
  askExecutions?: UsageRow[];
  askPlusSessions?: UsageRow[];
  askPlusMessages?: UsageRow[];
  toolLogs?: UsageRow[];
  artifacts?: UsageRow[];
  sourceMeta?: {
    limit?: number;
    truncatedSources?: string[];
  };
};

export type UsageAnalyticsRange = {
  key: string;
  label: string;
  startDate?: Date;
  endDate?: Date;
};

type TokenUsage = {
  input: number;
  output: number;
  total: number;
};

type Counter = {
  count: number;
  total: number;
};

const QUESTION_API_TYPES = new Set([
  'ASK',
  'STREAM_ASK',
  'GENERATE_SQL',
  'STREAM_GENERATE_SQL',
  'GENERATE_SUMMARY',
  'GENERATE_VEGA_CHART',
]);

const toArray = <T>(value: T[] | undefined): T[] =>
  Array.isArray(value) ? value : [];

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const toNumber = (value: any) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const toPositiveNumber = (value: any) => {
  const number = toNumber(value);
  return number > 0 ? number : 0;
};

const read = (row: UsageRow, ...keys: string[]) => {
  for (const key of keys) {
    if (row?.[key] !== undefined && row?.[key] !== null) return row[key];
  }
  return undefined;
};

const readDate = (row: UsageRow, ...keys: string[]) => {
  const value = read(row, ...keys);
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString();
};

const dateBucket = (value: string) => (value ? value.slice(0, 10) : 'unknown');

const normalizeProjectId = (value: any) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const successRate = (successful: number, total: number) =>
  total ? Math.round((successful / total) * 100) : 0;

const average = (counter: Counter) =>
  counter.count ? Math.round(counter.total / counter.count) : 0;

const addAverage = (counter: Counter, value: any) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return;
  counter.count += 1;
  counter.total += number;
};

const addTokenUsage = (target: TokenUsage, usage?: TokenUsage) => {
  if (!usage) return;
  target.input += usage.input;
  target.output += usage.output;
  target.total += usage.total;
};

const isTokenUsagePresent = (usage?: TokenUsage) =>
  Boolean(usage && (usage.input > 0 || usage.output > 0 || usage.total > 0));

const readTokenUsageObject = (value: any): TokenUsage | null => {
  const source = parseJson(value);
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return null;
  }
  const input = toPositiveNumber(
    read(
      source,
      'inputTokens',
      'input_tokens',
      'promptTokens',
      'prompt_tokens',
      'accumulatedInputTokens',
      'accumulated_input_tokens',
    ),
  );
  const output = toPositiveNumber(
    read(
      source,
      'outputTokens',
      'output_tokens',
      'completionTokens',
      'completion_tokens',
      'accumulatedOutputTokens',
      'accumulated_output_tokens',
    ),
  );
  const explicitTotal = toPositiveNumber(
    read(source, 'totalTokens', 'total_tokens', 'total'),
  );
  const total = explicitTotal || input + output;
  if (!input && !output && !total) return null;
  return {
    input,
    output,
    total,
  };
};

export const extractTokenUsage = (...sources: any[]): TokenUsage | null => {
  for (const source of sources) {
    const value = parseJson(source);
    const direct = readTokenUsageObject(value);
    if (direct) return direct;
    const nestedCandidates = [
      value?.usage,
      value?.tokenUsage,
      value?.token_usage,
      value?.tokens,
      value?.llmUsage,
      value?.llm_usage,
      value?.contextUsage,
      value?.context_usage,
      value?.liveActivity?.contextUsage,
      value?.live_activity?.context_usage,
      value?.activity?.contextUsage,
      value?.runtimeActivity?.contextUsage,
      value?.runtime_activity?.context_usage,
    ];
    for (const candidate of nestedCandidates) {
      const nested = readTokenUsageObject(candidate);
      if (nested) return nested;
    }
  }
  return null;
};

const createProjectStats = (project: UsageRow = {}) => ({
  projectId: normalizeProjectId(read(project, 'id', 'projectId', 'project_id')),
  projectName:
    String(read(project, 'displayName', 'display_name', 'name') || '').trim() ||
    '未命名项目',
  datasourceType: String(read(project, 'type', 'datasourceType') || ''),
  questions: 0,
  askLiteQuestions: 0,
  deepAnalysisQuestions: 0,
  apiCalls: 0,
  successfulApiCalls: 0,
  executions: 0,
  successfulExecutions: 0,
  failedExecutions: 0,
  terminalExecutions: 0,
  runningExecutions: 0,
  sessions: 0,
  usersSet: new Set<string>(),
  tokens: { input: 0, output: 0, total: 0 },
  toolCalls: 0,
  failedToolCalls: 0,
  artifacts: 0,
  generatedArtifacts: 0,
  uploadedArtifacts: 0,
  failedArtifacts: 0,
  artifactBytes: 0,
  uploadedArtifactBytes: 0,
  lastActiveAt: '',
});

const createUserStats = (identity: {
  userEmail?: string;
  userId?: string;
}) => ({
  userEmail: identity.userEmail || identity.userId || 'unknown',
  userId: identity.userId || '',
  questions: 0,
  askLiteQuestions: 0,
  deepAnalysisQuestions: 0,
  projectsSet: new Set<number>(),
  apiCalls: 0,
  executions: 0,
  successfulExecutions: 0,
  failedExecutions: 0,
  terminalExecutions: 0,
  runningExecutions: 0,
  tokens: { input: 0, output: 0, total: 0 },
  toolCalls: 0,
  artifacts: 0,
  generatedArtifacts: 0,
  uploadedArtifacts: 0,
  failedArtifacts: 0,
  lastActiveAt: '',
});

const createTrendStats = (date: string) => ({
  date,
  questions: 0,
  askLiteQuestions: 0,
  deepAnalysisQuestions: 0,
  apiCalls: 0,
  executions: 0,
  failedExecutions: 0,
  usersSet: new Set<string>(),
  tokens: 0,
  toolCalls: 0,
  artifacts: 0,
  uploadedArtifacts: 0,
  failedArtifacts: 0,
});

const createModeStats = (key: string, label: string) => ({
  key,
  label,
  questions: 0,
  apiCalls: 0,
  executions: 0,
  successful: 0,
  failed: 0,
  avgLatencyMs: { count: 0, total: 0 },
  tokens: { input: 0, output: 0, total: 0 },
});

const updateLastActiveAt = (target: { lastActiveAt: string }, at: string) => {
  if (!at) return;
  if (!target.lastActiveAt || at > target.lastActiveAt)
    target.lastActiveAt = at;
};

const userKeyFor = (row: UsageRow) =>
  String(
    read(row, 'user_email', 'userEmail', 'email', 'user_id', 'userId') || '',
  )
    .trim()
    .toLowerCase();

const userIdentityFor = (row: UsageRow) => ({
  userEmail: String(read(row, 'user_email', 'userEmail', 'email') || '').trim(),
  userId: String(read(row, 'user_id', 'userId') || '').trim(),
});

const normalizeStatus = (value: any) => String(value || '').toUpperCase();

const isExecutionSuccess = (row: UsageRow) =>
  ['SUCCEEDED', 'FINISHED', 'SUCCESS'].includes(
    normalizeStatus(read(row, 'status')),
  );

const isExecutionFailure = (row: UsageRow) =>
  ['FAILED', 'ERROR', 'CANCELLED', 'STOPPED'].includes(
    normalizeStatus(read(row, 'status')),
  );

const readOutputArtifactIds = (row: UsageRow) => {
  const value = parseJson(
    read(row, 'output_artifact_ids', 'outputArtifactIds'),
  );
  return Array.isArray(value) ? value.filter(Boolean) : [];
};

export const buildAskOneUsageAnalytics = (rows: UsageAnalyticsRows = {}) => {
  const projectStats = new Map<number, ReturnType<typeof createProjectStats>>();
  const userStats = new Map<string, ReturnType<typeof createUserStats>>();
  const trendStats = new Map<string, ReturnType<typeof createTrendStats>>();
  const apiTypeStats = new Map<
    string,
    {
      apiType: string;
      calls: number;
      successfulCalls: number;
      failedCalls: number;
      avgDurationMs: Counter;
      tokens: TokenUsage;
    }
  >();
  const toolStats = new Map<
    string,
    {
      toolId: string;
      toolName: string;
      providerId: string;
      calls: number;
      successfulCalls: number;
      failedCalls: number;
      avgLatencyMs: Counter;
      artifactCount: number;
      lastUsedAt: string;
    }
  >();
  const modeStats = {
    ask_lite: createModeStats('ask_lite', '通用问数'),
    deep_analysis: createModeStats('deep_analysis', '深度分析'),
    api: createModeStats('api', 'API 调用'),
  };

  const totals = {
    projects: toArray(rows.projects).length,
    activeProjects: 0,
    activeUsers: 0,
    questions: 0,
    askLiteQuestions: 0,
    deepAnalysisQuestions: 0,
    apiQuestionRequests: 0,
    apiCalls: 0,
    successfulApiCalls: 0,
    failedApiCalls: 0,
    executions: 0,
    successfulExecutions: 0,
    failedExecutions: 0,
    terminalExecutions: 0,
    runningExecutions: 0,
    sessions: 0,
    deepAnalysisSessions: 0,
    avgLatencyMs: 0,
    successRate: 0,
    tokens: {
      input: 0,
      output: 0,
      total: 0,
      recordsWithUsage: 0,
      measuredRecords: 0,
      coverageRate: 0,
    },
    toolCalls: 0,
    failedToolCalls: 0,
    artifacts: 0,
    generatedArtifacts: 0,
    uploadedArtifacts: 0,
    failedArtifacts: 0,
    artifactBytes: 0,
    uploadedArtifactBytes: 0,
  };
  const executionLatency: Counter = { count: 0, total: 0 };
  const activeProjectIds = new Set<number>();
  const activeUserKeys = new Set<string>();
  const executionsWithTokenByMessageId = new Set<string>();

  const ensureProject = (projectId: number) => {
    if (!projectStats.has(projectId)) {
      projectStats.set(projectId, createProjectStats({ id: projectId }));
    }
    return projectStats.get(projectId)!;
  };
  for (const project of toArray(rows.projects)) {
    const projectId = normalizeProjectId(
      read(project, 'id', 'projectId', 'project_id'),
    );
    if (projectId) projectStats.set(projectId, createProjectStats(project));
  }
  const ensureTrend = (at: string) => {
    const key = dateBucket(at);
    if (!trendStats.has(key)) trendStats.set(key, createTrendStats(key));
    return trendStats.get(key)!;
  };
  const ensureUser = (row: UsageRow) => {
    const identity = userIdentityFor(row);
    const key = userKeyFor(row);
    if (!key) return null;
    if (!userStats.has(key)) userStats.set(key, createUserStats(identity));
    return userStats.get(key)!;
  };
  const markActivity = (row: UsageRow, at: string) => {
    const projectId = normalizeProjectId(read(row, 'project_id', 'projectId'));
    if (projectId) {
      activeProjectIds.add(projectId);
      updateLastActiveAt(ensureProject(projectId), at);
    }
    const userKey = userKeyFor(row);
    if (userKey) {
      activeUserKeys.add(userKey);
      const user = ensureUser(row);
      if (user) {
        addUserProject(user, projectId);
        updateLastActiveAt(user, at);
      }
    }
  };
  const addUserProject = (
    user: ReturnType<typeof createUserStats> | null,
    projectId: number,
  ) => {
    if (user && projectId) user.projectsSet.add(projectId);
  };
  const addProjectUser = (
    project: ReturnType<typeof createProjectStats>,
    row: UsageRow,
  ) => {
    const key = userKeyFor(row);
    if (key) project.usersSet.add(key);
  };
  const recordTokenUsage = ({
    projectId,
    user,
    trend,
    mode,
    usage,
  }: {
    projectId: number;
    user: ReturnType<typeof createUserStats> | null;
    trend: ReturnType<typeof createTrendStats>;
    mode?: ReturnType<typeof createModeStats>;
    usage?: TokenUsage | null;
  }) => {
    totals.tokens.measuredRecords += 1;
    if (!isTokenUsagePresent(usage || undefined)) return;
    totals.tokens.recordsWithUsage += 1;
    addTokenUsage(totals.tokens, usage!);
    if (projectId) addTokenUsage(ensureProject(projectId).tokens, usage!);
    if (user) addTokenUsage(user.tokens, usage!);
    if (mode) addTokenUsage(mode.tokens, usage!);
    trend.tokens += usage!.total;
  };

  for (const item of toArray(rows.apiHistory)) {
    const projectId = normalizeProjectId(read(item, 'project_id', 'projectId'));
    const at = readDate(
      item,
      'created_at',
      'createdAt',
      'updated_at',
      'updatedAt',
    );
    const trend = ensureTrend(at);
    const project = ensureProject(projectId);
    const apiType = String(read(item, 'api_type', 'apiType') || 'UNKNOWN');
    const statusCode = Number(read(item, 'status_code', 'statusCode') || 0);
    const ok = statusCode >= 200 && statusCode < 300;
    const usage = extractTokenUsage(
      read(item, 'response_payload', 'responsePayload'),
      read(item, 'request_payload', 'requestPayload'),
    );

    totals.apiCalls += 1;
    totals.successfulApiCalls += ok ? 1 : 0;
    totals.failedApiCalls += ok ? 0 : 1;
    totals.apiQuestionRequests += QUESTION_API_TYPES.has(apiType) ? 1 : 0;
    modeStats.api.apiCalls += 1;
    modeStats.api.successful += ok ? 1 : 0;
    modeStats.api.failed += ok ? 0 : 1;
    addAverage(
      modeStats.api.avgLatencyMs,
      read(item, 'duration_ms', 'durationMs'),
    );
    trend.apiCalls += 1;
    project.apiCalls += 1;
    project.successfulApiCalls += ok ? 1 : 0;
    activeProjectIds.add(projectId);
    updateLastActiveAt(project, at);

    if (!apiTypeStats.has(apiType)) {
      apiTypeStats.set(apiType, {
        apiType,
        calls: 0,
        successfulCalls: 0,
        failedCalls: 0,
        avgDurationMs: { count: 0, total: 0 },
        tokens: { input: 0, output: 0, total: 0 },
      });
    }
    const apiTypeStat = apiTypeStats.get(apiType)!;
    apiTypeStat.calls += 1;
    apiTypeStat.successfulCalls += ok ? 1 : 0;
    apiTypeStat.failedCalls += ok ? 0 : 1;
    addAverage(
      apiTypeStat.avgDurationMs,
      read(item, 'duration_ms', 'durationMs'),
    );
    addTokenUsage(apiTypeStat.tokens, usage || undefined);
    recordTokenUsage({
      projectId,
      user: null,
      trend,
      mode: modeStats.api,
      usage,
    });
  }

  for (const item of toArray(rows.askPlusSessions)) {
    const projectId = normalizeProjectId(read(item, 'project_id', 'projectId'));
    const at = readDate(
      item,
      'last_active_at',
      'lastActiveAt',
      'updated_at',
      'updatedAt',
      'created_at',
      'createdAt',
    );
    const project = ensureProject(projectId);
    totals.sessions += 1;
    totals.deepAnalysisSessions += 1;
    project.sessions += 1;
    markActivity(item, at);
  }

  for (const item of toArray(rows.askExecutions)) {
    const projectId = normalizeProjectId(read(item, 'project_id', 'projectId'));
    const at = readDate(
      item,
      'created_at',
      'createdAt',
      'started_at',
      'startedAt',
    );
    const trend = ensureTrend(at);
    const project = ensureProject(projectId);
    const user = ensureUser(item);
    const executorType = String(
      read(item, 'executor_type', 'executorType') || '',
    );
    const isFastAsk = executorType === 'FAST_ASK';
    const mode = isFastAsk ? modeStats.ask_lite : modeStats.deep_analysis;
    const success = isExecutionSuccess(item);
    const failure = isExecutionFailure(item);
    const usage = extractTokenUsage(
      read(item, 'output_artifacts', 'outputArtifacts'),
      read(item, 'input_context', 'inputContext'),
    );
    const messageId = String(
      read(item, 'ask_plus_message_id', 'askPlusMessageId') || '',
    );
    if (messageId && isTokenUsagePresent(usage || undefined)) {
      executionsWithTokenByMessageId.add(messageId);
    }

    totals.executions += 1;
    totals.successfulExecutions += success ? 1 : 0;
    totals.failedExecutions += failure ? 1 : 0;
    totals.terminalExecutions += success || failure ? 1 : 0;
    totals.runningExecutions += success || failure ? 0 : 1;
    totals.askLiteQuestions += isFastAsk ? 1 : 0;
    mode.executions += 1;
    mode.successful += success ? 1 : 0;
    mode.failed += failure ? 1 : 0;
    project.executions += 1;
    project.successfulExecutions += success ? 1 : 0;
    project.failedExecutions += failure ? 1 : 0;
    project.terminalExecutions += success || failure ? 1 : 0;
    project.runningExecutions += success || failure ? 0 : 1;
    if (user) {
      user.executions += 1;
      user.successfulExecutions += success ? 1 : 0;
      user.failedExecutions += failure ? 1 : 0;
      user.terminalExecutions += success || failure ? 1 : 0;
      user.runningExecutions += success || failure ? 0 : 1;
    }
    trend.executions += 1;
    trend.failedExecutions += failure ? 1 : 0;
    addAverage(executionLatency, read(item, 'latency_ms', 'latencyMs'));
    addAverage(mode.avgLatencyMs, read(item, 'latency_ms', 'latencyMs'));

    if (isFastAsk) {
      totals.questions += 1;
      project.questions += 1;
      project.askLiteQuestions += 1;
      mode.questions += 1;
      trend.questions += 1;
      trend.askLiteQuestions += 1;
      if (user) {
        user.questions += 1;
        user.askLiteQuestions += 1;
      }
    }
    addProjectUser(project, item);
    addUserProject(user, projectId);
    markActivity(item, at);
    if (user) updateLastActiveAt(user, at);
    const executionTrendUserKey = userKeyFor(item);
    if (executionTrendUserKey) trend.usersSet.add(executionTrendUserKey);
    recordTokenUsage({ projectId, user, trend, mode, usage });
  }

  for (const item of toArray(rows.askPlusMessages)) {
    const role = String(read(item, 'role') || '').toLowerCase();
    if (role !== 'user') continue;
    const projectId = normalizeProjectId(read(item, 'project_id', 'projectId'));
    const at = readDate(item, 'created_at', 'createdAt');
    const trend = ensureTrend(at);
    const project = ensureProject(projectId);
    const user = ensureUser(item);
    const messageId = String(read(item, 'id') || '');
    const messageUsage = executionsWithTokenByMessageId.has(messageId)
      ? null
      : extractTokenUsage(read(item, 'artifacts'));

    totals.questions += 1;
    totals.deepAnalysisQuestions += 1;
    project.questions += 1;
    project.deepAnalysisQuestions += 1;
    modeStats.deep_analysis.questions += 1;
    trend.questions += 1;
    trend.deepAnalysisQuestions += 1;
    if (user) {
      user.questions += 1;
      user.deepAnalysisQuestions += 1;
    }
    addProjectUser(project, item);
    addUserProject(user, projectId);
    markActivity(item, at);
    if (user) updateLastActiveAt(user, at);
    const messageTrendUserKey = userKeyFor(item);
    if (messageTrendUserKey) trend.usersSet.add(messageTrendUserKey);
    if (messageUsage) {
      recordTokenUsage({
        projectId,
        user,
        trend,
        mode: modeStats.deep_analysis,
        usage: messageUsage,
      });
    }
  }

  for (const item of toArray(rows.toolLogs)) {
    const projectId = normalizeProjectId(read(item, 'project_id', 'projectId'));
    const at = readDate(item, 'created_at', 'createdAt');
    const trend = ensureTrend(at);
    const project = ensureProject(projectId);
    const user = ensureUser(item);
    const status = normalizeStatus(read(item, 'status'));
    const failed = status === 'FAILED' || status === 'ERROR';
    const toolId = String(read(item, 'tool_id', 'toolId') || 'unknown');
    const toolName = String(read(item, 'tool_name', 'toolName') || toolId);
    const providerId = String(read(item, 'provider_id', 'providerId') || '');
    const toolKey = `${providerId}:${toolId}:${toolName}`;
    const artifactCount = readOutputArtifactIds(item).length;

    totals.toolCalls += 1;
    totals.failedToolCalls += failed ? 1 : 0;
    project.toolCalls += 1;
    project.failedToolCalls += failed ? 1 : 0;
    trend.toolCalls += 1;
    if (user) {
      user.toolCalls += 1;
      addUserProject(user, projectId);
      updateLastActiveAt(user, at);
    }
    addProjectUser(project, item);
    markActivity(item, at);

    if (!toolStats.has(toolKey)) {
      toolStats.set(toolKey, {
        toolId,
        toolName,
        providerId,
        calls: 0,
        successfulCalls: 0,
        failedCalls: 0,
        avgLatencyMs: { count: 0, total: 0 },
        artifactCount: 0,
        lastUsedAt: '',
      });
    }
    const stat = toolStats.get(toolKey)!;
    stat.calls += 1;
    stat.successfulCalls += failed ? 0 : 1;
    stat.failedCalls += failed ? 1 : 0;
    stat.artifactCount += artifactCount;
    addAverage(stat.avgLatencyMs, read(item, 'latency_ms', 'latencyMs'));
    if (at && (!stat.lastUsedAt || at > stat.lastUsedAt)) {
      stat.lastUsedAt = at;
    }
  }

  for (const item of toArray(rows.artifacts)) {
    const projectId = normalizeProjectId(read(item, 'project_id', 'projectId'));
    const at = readDate(item, 'created_at', 'createdAt');
    const trend = ensureTrend(at);
    const project = ensureProject(projectId);
    const user = ensureUser(item);
    const size = toPositiveNumber(read(item, 'size'));
    const kind = String(read(item, 'kind') || '').toLowerCase();
    const status = normalizeStatus(read(item, 'status'));
    const isUpload = kind === 'upload';
    const isReady = status === 'READY' || !status;
    const failed = status === 'FAILED' || status === 'ERROR';
    const generatedReady = isReady && !isUpload;
    const uploadedReady = isReady && isUpload;

    totals.artifacts += generatedReady ? 1 : 0;
    totals.generatedArtifacts += generatedReady ? 1 : 0;
    totals.uploadedArtifacts += uploadedReady ? 1 : 0;
    totals.failedArtifacts += failed ? 1 : 0;
    totals.artifactBytes += generatedReady ? size : 0;
    totals.uploadedArtifactBytes += uploadedReady ? size : 0;
    project.artifacts += generatedReady ? 1 : 0;
    project.generatedArtifacts += generatedReady ? 1 : 0;
    project.uploadedArtifacts += uploadedReady ? 1 : 0;
    project.failedArtifacts += failed ? 1 : 0;
    project.artifactBytes += generatedReady ? size : 0;
    project.uploadedArtifactBytes += uploadedReady ? size : 0;
    trend.artifacts += generatedReady ? 1 : 0;
    trend.uploadedArtifacts += uploadedReady ? 1 : 0;
    trend.failedArtifacts += failed ? 1 : 0;
    if (user) {
      user.artifacts += generatedReady ? 1 : 0;
      user.generatedArtifacts += generatedReady ? 1 : 0;
      user.uploadedArtifacts += uploadedReady ? 1 : 0;
      user.failedArtifacts += failed ? 1 : 0;
      addUserProject(user, projectId);
      updateLastActiveAt(user, at);
    }
    addProjectUser(project, item);
    markActivity(item, at);
  }

  totals.projects = Math.max(totals.projects, projectStats.size);
  totals.activeProjects = activeProjectIds.size;
  totals.activeUsers = activeUserKeys.size;
  totals.avgLatencyMs = average(executionLatency);
  totals.successRate = successRate(
    totals.successfulExecutions,
    totals.terminalExecutions,
  );
  totals.tokens.coverageRate = successRate(
    totals.tokens.recordsWithUsage,
    totals.tokens.measuredRecords,
  );

  const modes = [
    modeStats.ask_lite,
    modeStats.deep_analysis,
    modeStats.api,
  ].map((mode) => ({
    key: mode.key,
    label: mode.label,
    questions: mode.questions,
    apiCalls: mode.apiCalls,
    executions: mode.executions,
    successful: mode.successful,
    failed: mode.failed,
    successRate: successRate(mode.successful, mode.successful + mode.failed),
    avgLatencyMs: average(mode.avgLatencyMs),
    tokens: mode.tokens.total,
    inputTokens: mode.tokens.input,
    outputTokens: mode.tokens.output,
  }));

  const byProject = [...projectStats.values()]
    .filter(
      (item) =>
        item.questions ||
        item.apiCalls ||
        item.executions ||
        item.toolCalls ||
        item.artifacts ||
        item.uploadedArtifacts ||
        item.failedArtifacts ||
        item.sessions,
    )
    .map((item) => ({
      projectId: item.projectId,
      projectName: item.projectName,
      datasourceType: item.datasourceType,
      questions: item.questions,
      askLiteQuestions: item.askLiteQuestions,
      deepAnalysisQuestions: item.deepAnalysisQuestions,
      apiCalls: item.apiCalls,
      successRate: successRate(
        item.successfulExecutions,
        item.terminalExecutions,
      ),
      users: item.usersSet.size,
      executions: item.executions,
      failedExecutions: item.failedExecutions,
      terminalExecutions: item.terminalExecutions,
      runningExecutions: item.runningExecutions,
      sessions: item.sessions,
      tokens: item.tokens.total,
      inputTokens: item.tokens.input,
      outputTokens: item.tokens.output,
      toolCalls: item.toolCalls,
      failedToolCalls: item.failedToolCalls,
      artifacts: item.artifacts,
      generatedArtifacts: item.generatedArtifacts,
      uploadedArtifacts: item.uploadedArtifacts,
      failedArtifacts: item.failedArtifacts,
      artifactBytes: item.artifactBytes,
      uploadedArtifactBytes: item.uploadedArtifactBytes,
      lastActiveAt: item.lastActiveAt,
    }))
    .sort(
      (a, b) =>
        b.questions - a.questions ||
        b.apiCalls - a.apiCalls ||
        String(b.lastActiveAt).localeCompare(String(a.lastActiveAt)),
    );

  const byUser = [...userStats.values()]
    .map((item) => ({
      userEmail: item.userEmail,
      userId: item.userId,
      questions: item.questions,
      askLiteQuestions: item.askLiteQuestions,
      deepAnalysisQuestions: item.deepAnalysisQuestions,
      projects: item.projectsSet.size,
      apiCalls: item.apiCalls,
      executions: item.executions,
      successRate: successRate(
        item.successfulExecutions,
        item.terminalExecutions,
      ),
      failedExecutions: item.failedExecutions,
      terminalExecutions: item.terminalExecutions,
      runningExecutions: item.runningExecutions,
      tokens: item.tokens.total,
      inputTokens: item.tokens.input,
      outputTokens: item.tokens.output,
      toolCalls: item.toolCalls,
      artifacts: item.artifacts,
      generatedArtifacts: item.generatedArtifacts,
      uploadedArtifacts: item.uploadedArtifacts,
      failedArtifacts: item.failedArtifacts,
      lastActiveAt: item.lastActiveAt,
    }))
    .sort(
      (a, b) =>
        b.questions - a.questions ||
        b.executions - a.executions ||
        String(b.lastActiveAt).localeCompare(String(a.lastActiveAt)),
    );

  const topTools = [...toolStats.values()]
    .map((item) => ({
      toolId: item.toolId,
      toolName: item.toolName,
      providerId: item.providerId,
      calls: item.calls,
      successfulCalls: item.successfulCalls,
      failedCalls: item.failedCalls,
      successRate: successRate(item.successfulCalls, item.calls),
      avgLatencyMs: average(item.avgLatencyMs),
      artifactCount: item.artifactCount,
      lastUsedAt: item.lastUsedAt,
    }))
    .sort((a, b) => b.calls - a.calls || b.artifactCount - a.artifactCount)
    .slice(0, 12);

  const apiTypes = [...apiTypeStats.values()]
    .map((item) => ({
      apiType: item.apiType,
      calls: item.calls,
      successfulCalls: item.successfulCalls,
      failedCalls: item.failedCalls,
      successRate: successRate(item.successfulCalls, item.calls),
      avgDurationMs: average(item.avgDurationMs),
      tokens: item.tokens.total,
    }))
    .sort((a, b) => b.calls - a.calls || a.apiType.localeCompare(b.apiType));

  const trends = [...trendStats.values()]
    .filter((item) => item.date !== 'unknown')
    .map((item) => ({
      date: item.date,
      questions: item.questions,
      askLiteQuestions: item.askLiteQuestions,
      deepAnalysisQuestions: item.deepAnalysisQuestions,
      apiCalls: item.apiCalls,
      executions: item.executions,
      failedExecutions: item.failedExecutions,
      users: item.usersSet.size,
      tokens: item.tokens,
      toolCalls: item.toolCalls,
      artifacts: item.artifacts,
      uploadedArtifacts: item.uploadedArtifacts,
      failedArtifacts: item.failedArtifacts,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const sourceLimit = rows.sourceMeta?.limit || SOURCE_ROW_LIMIT;
  const truncatedSources = rows.sourceMeta?.truncatedSources || [];
  const healthNotes = [
    totals.tokens.measuredRecords > totals.tokens.recordsWithUsage
      ? '部分调用缺少 Token usage，统计只展示已采集记录。'
      : '',
    totals.activeProjects === 0 ? '当前范围内暂无问数或 API 活动。' : '',
    truncatedSources.length
      ? `部分统计来源超过 ${sourceLimit.toLocaleString(
          'en-US',
        )} 行，当前展示为最近记录抽样。`
      : '',
  ].filter(Boolean);

  return {
    generatedAt: new Date().toISOString(),
    totals,
    modes,
    trends,
    byProject,
    byUser,
    topTools,
    apiTypes,
    health: {
      tokenCoverageRate: totals.tokens.coverageRate,
      sourceCounts: {
        projects: toArray(rows.projects).length,
        apiHistory: toArray(rows.apiHistory).length,
        askExecutions: toArray(rows.askExecutions).length,
        askPlusSessions: toArray(rows.askPlusSessions).length,
        askPlusMessages: toArray(rows.askPlusMessages).length,
        toolLogs: toArray(rows.toolLogs).length,
        artifacts: toArray(rows.artifacts).length,
      },
      notes: healthNotes,
      sourceLimit,
      isTruncated: truncatedSources.length > 0,
      truncatedSources,
    },
  };
};

export const resolveUsageAnalyticsRange = (
  key: string = '30d',
  now = new Date(),
): UsageAnalyticsRange => {
  const normalized = String(key || '30d').toLowerCase();
  const presets: Record<string, { days?: number; label: string }> = {
    '7d': { days: 7, label: '近 7 天' },
    '30d': { days: 30, label: '近 30 天' },
    '90d': { days: 90, label: '近 90 天' },
    all: { label: '全部时间' },
  };
  const preset = presets[normalized] || presets['30d'];
  if (!preset.days)
    return { key: normalized === 'all' ? 'all' : '30d', label: preset.label };
  const endDate = new Date(now);
  const startDate = new Date(now);
  startDate.setDate(startDate.getDate() - preset.days + 1);
  startDate.setHours(0, 0, 0, 0);
  return {
    key: presets[normalized] ? normalized : '30d',
    label: preset.label,
    startDate,
    endDate,
  };
};

const applyProjectFilter = (
  query: Knex.QueryBuilder,
  projectIds?: number[],
) => {
  if (projectIds && projectIds.length === 0) {
    query.whereRaw('1 = 0');
  } else if (projectIds?.length === 1) {
    query.where({ project_id: projectIds[0] });
  } else if (projectIds?.length) {
    query.whereIn('project_id', projectIds);
  }
};

const applyDateFilter = (
  query: Knex.QueryBuilder,
  column: string,
  range?: UsageAnalyticsRange,
) => {
  if (range?.startDate)
    query.where(column, '>=', range.startDate.toISOString());
  if (range?.endDate) query.where(column, '<=', range.endDate.toISOString());
};

const clampSourceRows = <T>(
  source: string,
  rows: T[],
  sourceMeta: { truncatedSources: string[] },
) => {
  if (rows.length > SOURCE_ROW_LIMIT) {
    sourceMeta.truncatedSources.push(source);
    return rows.slice(0, SOURCE_ROW_LIMIT);
  }
  return rows;
};

export const loadAskOneUsageAnalytics = async ({
  knex,
  projectIds,
  range,
}: {
  knex: Knex;
  projectIds?: number[];
  range?: UsageAnalyticsRange;
}) => {
  const normalizedProjectIds = projectIds?.map(Number).filter(Number.isFinite);
  const projectQuery = knex('project')
    .select('id', 'display_name', 'type', 'created_at')
    .orderBy('id', 'asc');
  if (normalizedProjectIds?.length) {
    projectQuery.whereIn('id', normalizedProjectIds);
  } else if (projectIds && !normalizedProjectIds?.length) {
    projectQuery.whereRaw('1 = 0');
  }

  const apiHistoryQuery = knex('api_history')
    .select(
      'id',
      'project_id',
      'api_type',
      'thread_id',
      'request_payload',
      'response_payload',
      'status_code',
      'duration_ms',
      'created_at',
      'updated_at',
    )
    .orderBy('created_at', 'desc')
    .limit(SOURCE_QUERY_LIMIT);
  applyProjectFilter(apiHistoryQuery, normalizedProjectIds);
  applyDateFilter(apiHistoryQuery, 'created_at', range);

  const executionQuery = knex('ask_execution')
    .select(
      'id',
      'project_id',
      'user_id',
      'user_email',
      'executor_type',
      'status',
      'trace_id',
      'thread_id',
      'thread_response_id',
      'ask_plus_session_id',
      'ask_plus_message_id',
      'input_context',
      'output_artifacts',
      'error',
      'latency_ms',
      'started_at',
      'finished_at',
      'created_at',
      'updated_at',
    )
    .orderBy('created_at', 'desc')
    .limit(SOURCE_QUERY_LIMIT);
  applyProjectFilter(executionQuery, normalizedProjectIds);
  applyDateFilter(executionQuery, 'created_at', range);

  const askPlusSessionQuery = knex('ask_plus_session')
    .select(
      'id',
      'project_id',
      'user_id',
      'user_email',
      'status',
      'runtime_status',
      'llm_profile',
      'last_active_at',
      'created_at',
      'updated_at',
    )
    .orderBy('last_active_at', 'desc')
    .limit(SOURCE_QUERY_LIMIT);
  applyProjectFilter(askPlusSessionQuery, normalizedProjectIds);
  applyDateFilter(askPlusSessionQuery, 'last_active_at', range);

  const askPlusMessageQuery = knex('ask_plus_message as message')
    .leftJoin('ask_plus_session as session', 'session.id', 'message.session_id')
    .where('message.role', 'user')
    .select(
      'message.id',
      'message.session_id',
      'message.role',
      'message.content',
      'message.artifacts',
      'message.created_at',
      'message.updated_at',
      'session.project_id',
      'session.user_id',
      'session.user_email',
    )
    .orderBy('message.created_at', 'desc')
    .limit(SOURCE_QUERY_LIMIT);
  if (normalizedProjectIds && normalizedProjectIds.length === 0) {
    askPlusMessageQuery.whereRaw('1 = 0');
  } else if (normalizedProjectIds?.length === 1) {
    askPlusMessageQuery.where({
      'session.project_id': normalizedProjectIds[0],
    });
  } else if (normalizedProjectIds?.length) {
    askPlusMessageQuery.whereIn('session.project_id', normalizedProjectIds);
  }
  applyDateFilter(askPlusMessageQuery, 'message.created_at', range);

  const toolLogQuery = knex('tool_execution_log')
    .select(
      'id',
      'execution_id',
      'project_id',
      'user_id',
      'user_email',
      'tool_id',
      'tool_name',
      'provider_id',
      'provider_version',
      'status',
      'latency_ms',
      'output_artifact_ids',
      'error',
      'created_at',
      'updated_at',
    )
    .orderBy('created_at', 'desc')
    .limit(SOURCE_QUERY_LIMIT);
  applyProjectFilter(toolLogQuery, normalizedProjectIds);
  applyDateFilter(toolLogQuery, 'created_at', range);

  const artifactQuery = knex('artifact')
    .select(
      'id',
      'project_id',
      'user_id',
      'user_email',
      'session_id',
      'execution_id',
      'message_id',
      'kind',
      'filename',
      'mime_type',
      'size',
      'status',
      'created_at',
      'updated_at',
    )
    .orderBy('created_at', 'desc')
    .limit(SOURCE_QUERY_LIMIT);
  applyProjectFilter(artifactQuery, normalizedProjectIds);
  applyDateFilter(artifactQuery, 'created_at', range);

  const [
    projects,
    apiHistory,
    askExecutions,
    askPlusSessions,
    askPlusMessages,
    toolLogs,
    artifacts,
  ] = await Promise.all([
    projectQuery,
    apiHistoryQuery,
    executionQuery,
    askPlusSessionQuery,
    askPlusMessageQuery,
    toolLogQuery,
    artifactQuery,
  ]);

  const sourceMeta = {
    limit: SOURCE_ROW_LIMIT,
    truncatedSources: [] as string[],
  };

  return buildAskOneUsageAnalytics({
    projects,
    apiHistory: clampSourceRows('apiHistory', apiHistory, sourceMeta),
    askExecutions: clampSourceRows('askExecutions', askExecutions, sourceMeta),
    askPlusSessions: clampSourceRows(
      'askPlusSessions',
      askPlusSessions,
      sourceMeta,
    ),
    askPlusMessages: clampSourceRows(
      'askPlusMessages',
      askPlusMessages,
      sourceMeta,
    ),
    toolLogs: clampSourceRows('toolLogs', toolLogs, sourceMeta),
    artifacts: clampSourceRows('artifacts', artifacts, sourceMeta),
    sourceMeta,
  });
};
