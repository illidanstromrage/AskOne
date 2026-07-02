type RecoveryPackageInput = {
  session: any;
  history?: any[];
};

const parseJsonObject = (value: any) => {
  if (!value) return {};
  if (typeof value !== 'string') {
    return typeof value === 'object' && !Array.isArray(value) ? value : {};
  }
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
};

const compactText = (value: any, maxLength: number) =>
  String(value || '')
    .trim()
    .slice(0, maxLength);

const normalizeArtifactRef = (value: any) => {
  const artifactId = compactText(value?.artifactId || value?.id, 120);
  if (!artifactId) return null;
  return {
    artifactId,
    filename: compactText(value?.filename || artifactId, 240),
    mimeType: compactText(
      value?.mimeType || value?.mime_type || 'application/octet-stream',
      160,
    ),
    size: Number(value?.size || 0),
    kind: compactText(value?.kind, 80),
    downloadUrl: artifactId ? `/api/artifacts/${artifactId}` : '',
  };
};

const normalizeAttachmentRef = (value: any) => {
  const ref = normalizeArtifactRef(value);
  if (!ref) return null;
  return {
    ...ref,
    processingMode: compactText(value?.processingMode || 'goose', 40),
    parseStatus: compactText(value?.parseStatus || value?.status, 80),
    currentTurn: Boolean(value?.currentTurn),
  };
};

const normalizeMessage = (message: any) => {
  const artifacts = parseJsonObject(message?.artifacts);
  return {
    id: compactText(message?.id, 120),
    role: compactText(message?.role, 40),
    content: compactText(message?.content, 4000),
    status: compactText(artifacts?.status, 80),
    sql: compactText(artifacts?.sql, 8000),
    chartType: compactText(artifacts?.chartType, 80),
    createdAt: message?.created_at || message?.createdAt || null,
  };
};

const readColumnName = (column: any) => {
  if (!column) return '';
  if (typeof column === 'string') return column;
  return String(
    column.name || column.columnName || column.field || column.title || '',
  );
};

const compactResultValue = (value: any): any => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return compactText(JSON.stringify(value), 400);
  return compactText(value, 400);
};

const compactResultRecord = (record: any) => {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(record)
      .slice(0, 40)
      .map(([key, value]) => [
        compactText(key, 120),
        compactResultValue(value),
      ]),
  );
};

const compactJsonObject = (value: any, maxLength = 6000) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const json = JSON.stringify(value);
  if (json.length <= maxLength) return value;
  return {
    truncated: true,
    preview: json.slice(0, maxLength),
  };
};

const summarizeSqlResult = (sqlResult: any) => {
  const data = sqlResult?.data || sqlResult;
  if (!data || typeof data !== 'object') return undefined;
  const columns = Array.isArray(data.columns)
    ? data.columns.map(readColumnName).filter(Boolean).slice(0, 40)
    : [];
  const sourceRecords = Array.isArray(data.records)
    ? data.records
    : Array.isArray(data.rows)
      ? data.rows
      : [];
  const sampleRecords = sourceRecords.slice(0, 3).map(compactResultRecord);
  const returnedRows =
    data?.rowCount?.returned !== undefined
      ? Number(data.rowCount.returned)
      : data?.returnedRows !== undefined
        ? Number(data.returnedRows)
        : sourceRecords.length || undefined;
  const totalRows =
    data?.rowCount?.total !== undefined
      ? Number(data.rowCount.total)
      : data?.totalRows !== undefined
        ? Number(data.totalRows)
        : undefined;
  const summary: any = {};
  if (columns.length) summary.columns = columns;
  if (Number.isFinite(returnedRows)) summary.returnedRows = returnedRows;
  if (Number.isFinite(totalRows)) summary.totalRows = totalRows;
  if (sampleRecords.length) summary.sampleRecords = sampleRecords;
  if (data.executedSql) {
    summary.executedSql = compactText(data.executedSql, 2000);
  }
  if (data.originalSql) {
    summary.originalSql = compactText(data.originalSql, 2000);
  }
  return Object.keys(summary).length ? summary : undefined;
};

const normalizeStructuredOutput = (message: any) => {
  const artifacts = parseJsonObject(message?.artifacts);
  const sql = compactText(artifacts?.sql, 8000);
  const sqlResult = summarizeSqlResult(artifacts?.sqlResult);
  const chartSchema = compactJsonObject(artifacts?.chartSchema);
  const chartType = compactText(artifacts?.chartType, 80);
  if (!sql && !sqlResult && !chartSchema && !chartType) return null;
  return {
    messageId: compactText(message?.id, 120),
    status: compactText(artifacts?.status, 80),
    createdAt: message?.created_at || message?.createdAt || null,
    ...(sql ? { sql } : {}),
    ...(sqlResult ? { sqlResult } : {}),
    ...(chartSchema || chartType
      ? {
          chart: {
            ...(chartType ? { type: chartType } : {}),
            ...(chartSchema ? { schema: chartSchema } : {}),
          },
        }
      : {}),
  };
};

const collectStructuredOutputs = (history: any[]) =>
  history.map(normalizeStructuredOutput).filter(Boolean).slice(-20);

const collectInputAttachments = (history: any[]) =>
  history
    .flatMap((message) => {
      const artifacts = parseJsonObject(message?.artifacts);
      return Array.isArray(artifacts.attachments) ? artifacts.attachments : [];
    })
    .map(normalizeAttachmentRef)
    .filter(Boolean)
    .slice(-20);

const collectOutputArtifacts = (history: any[]) =>
  history
    .flatMap((message) => {
      const artifacts = parseJsonObject(message?.artifacts);
      return Array.isArray(artifacts.artifacts) ? artifacts.artifacts : [];
    })
    .map(normalizeArtifactRef)
    .filter(Boolean)
    .slice(-40);

export const buildGooseRuntimeRecoveryPackage = ({
  session,
  history = [],
}: RecoveryPackageInput) => {
  const gooseSessionId = session?.goose_session_id
    ? compactText(session.goose_session_id, 160)
    : null;
  return {
    schemaVersion: 1,
    sourceOfTruth: 'platform',
    session: {
      id: compactText(session?.id, 120),
      projectId: Number(session?.project_id || session?.projectId || 0),
      userId: compactText(session?.user_id || session?.userId, 160),
      userEmail: compactText(session?.user_email || session?.userEmail, 240),
      gooseSessionId,
      runtimeKey: compactText(
        session?.goose_runtime_key || session?.runtimeKey,
        180,
      ),
      runtimeStatus: compactText(
        session?.runtime_status || session?.runtimeStatus,
        80,
      ),
    },
    stores: {
      messages: 'ask_plus_message',
      artifacts: 'artifact',
      executions: 'ask_execution',
      toolLogs: 'tool_execution_log',
    },
    history: {
      messages: history.map(normalizeMessage).slice(-20),
    },
    files: {
      inputAttachments: collectInputAttachments(history),
      outputArtifacts: collectOutputArtifacts(history),
    },
    results: {
      structuredOutputs: collectStructuredOutputs(history),
    },
    restorePlan: [
      ...(gooseSessionId ? ['try_load_goose_session'] : []),
      'reconstruct_prompt_from_platform_history',
      'hydrate_platform_artifacts',
    ],
  };
};

const compactRecoveryMessages = (messages: any[] = []) =>
  messages.slice(-8).map((message) => ({
    id: compactText(message?.id, 120),
    role: compactText(message?.role, 40),
    status: compactText(message?.status, 80),
    createdAt: message?.createdAt || null,
    content: compactText(message?.content, 1200),
    sql: compactText(message?.sql, 1800),
    chartType: compactText(message?.chartType, 80),
  }));

const compactRecoveryFiles = (files: any[] = [], limit: number) =>
  files.slice(-limit).map((file) => ({
    artifactId: compactText(file?.artifactId, 120),
    filename: compactText(file?.filename, 240),
    mimeType: compactText(file?.mimeType, 160),
    size: Number(file?.size || 0),
    kind: compactText(file?.kind, 80),
    processingMode: compactText(file?.processingMode, 40),
    parseStatus: compactText(file?.parseStatus, 80),
    downloadUrl: compactText(file?.downloadUrl, 240),
    localPath: compactText(file?.localPath, 300),
  }));

const compactRecoveryStructuredOutputs = (items: any[] = [], limit: number) =>
  items.slice(-limit).map((item) => ({
    messageId: compactText(item?.messageId, 120),
    status: compactText(item?.status, 80),
    createdAt: item?.createdAt || null,
    sql: compactText(item?.sql, 1800),
    sqlResult: item?.sqlResult || undefined,
    chart: item?.chart || undefined,
  }));

export const formatGooseRuntimeRecoveryPrompt = (recoveryPackage: any) => {
  if (!recoveryPackage || recoveryPackage.sourceOfTruth !== 'platform') {
    return '';
  }

  const promptPackage = {
    schemaVersion: recoveryPackage.schemaVersion || 1,
    sourceOfTruth: 'platform',
    session: recoveryPackage.session || {},
    stores: recoveryPackage.stores || {},
    restorePlan: Array.isArray(recoveryPackage.restorePlan)
      ? recoveryPackage.restorePlan
      : [],
    history: {
      messages: compactRecoveryMessages(
        Array.isArray(recoveryPackage.history?.messages)
          ? recoveryPackage.history.messages
          : [],
      ),
    },
    files: {
      inputAttachments: compactRecoveryFiles(
        Array.isArray(recoveryPackage.files?.inputAttachments)
          ? recoveryPackage.files.inputAttachments
          : [],
        12,
      ),
      outputArtifacts: compactRecoveryFiles(
        Array.isArray(recoveryPackage.files?.outputArtifacts)
          ? recoveryPackage.files.outputArtifacts
          : [],
        16,
      ),
    },
    results: {
      structuredOutputs: compactRecoveryStructuredOutputs(
        Array.isArray(recoveryPackage.results?.structuredOutputs)
          ? recoveryPackage.results.structuredOutputs
          : [],
        10,
      ),
    },
  };

  return [
    'AskOne 平台恢复包：',
    '这是容器回收、Goose 原生 session 丢失或新 runtime 创建后的恢复契约。平台数据库和 artifact 存储是事实源；Goose 原生 session 只作为可选加速缓存。',
    '只能把其中的历史、附件和产物引用作为连续性线索；当前问题的 schema、字段、SQL、数据结果和权限仍必须重新通过当前项目 AskOne MCP 校验。',
    '如果需要读取历史附件或产物，只使用 artifactId/downloadUrl 这类平台引用或本轮附件清单提供的 localPath；不要猜测容器旧路径，不要向用户展示内部路径或 artifactId。',
    JSON.stringify(promptPackage, null, 2).slice(0, 16000),
  ].join('\n');
};
