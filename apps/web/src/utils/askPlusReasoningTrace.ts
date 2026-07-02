import { normalizeExecutionStages } from './executionDetail';
import {
  humanizeExecutionText,
  humanizeExecutionToolLabel,
} from './askExecutionPresentation';

export type AskPlusReasoningTraceStep = {
  key: string;
  title: string;
  status?: string;
  summary?: string;
  items?: string[];
  details?: string;
  latencyMs?: number | null;
};

type BuildAskPlusReasoningTraceInput = {
  message?: any;
  execution?: any;
  toolLogs?: any[];
};

const compact = (items: any[]) =>
  items.map((item) => String(item || '').trim()).filter(Boolean);

const limitText = (value: any, max = 1800) => {
  const text = String(value || '').trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}...[truncated]` : text;
};

const listText = (items: any[], max = 8) => {
  const values = compact(items);
  if (!values.length) return '';
  const head = values.slice(0, max).join('、');
  return values.length > max ? `${head} 等 ${values.length} 个` : head;
};

const toolName = (tool: any, index: number) =>
  humanizeExecutionToolLabel(tool, index);

const countFailedTools = (toolLogs: any[]) =>
  toolLogs.filter(
    (tool) => String(tool?.status || '').toUpperCase() === 'FAILED',
  ).length;

const summarizeToolLogs = (toolLogs: any[]) => {
  if (!toolLogs.length) return [];
  const failedCount = countFailedTools(toolLogs);
  const items = [`工具调用 ${toolLogs.length} 次`];
  if (failedCount > 0) items.push(`失败工具 ${failedCount} 次`);
  const slowest = [...toolLogs]
    .filter((tool) => Number.isFinite(Number(tool?.latencyMs)))
    .sort((a, b) => Number(b.latencyMs) - Number(a.latencyMs))[0];
  if (slowest) {
    items.push(`最耗时：${toolName(slowest, 0)} ${slowest.latencyMs} ms`);
  }
  const failedTools = toolLogs
    .filter((tool) => String(tool?.status || '').toUpperCase() === 'FAILED')
    .slice(-3)
    .map((tool, index) => {
      const message = tool?.error?.message || tool?.error;
      return compact([
        `失败：${toolName(tool, index)}`,
        message ? limitText(message, 120) : '',
      ]).join(' · ');
    });
  items.push(...failedTools);
  return items;
};

const summarizeToolDetails = (toolLogs: any[]) => {
  const failures = toolLogs
    .filter((tool) => String(tool?.status || '').toUpperCase() === 'FAILED')
    .slice(-3)
    .map((tool, index) =>
      compact([
        toolName(tool, index),
        tool?.latencyMs !== undefined && tool?.latencyMs !== null
          ? `${tool.latencyMs} ms`
          : '未上报单步耗时',
        tool?.error?.message || tool?.error,
      ]).join(' · '),
    );
  return failures.length ? failures.join('\n') : '';
};

export const buildAskPlusReasoningTrace = ({
  message,
  execution,
  toolLogs: toolLogsInput,
}: BuildAskPlusReasoningTraceInput = {}): AskPlusReasoningTraceStep[] => {
  const resolvedExecution = execution || message?.execution || {};
  const outputArtifacts = resolvedExecution?.outputArtifacts || {};
  const trace = message?.artifacts?.trace || outputArtifacts?.trace || {};
  const route = trace?.route || outputArtifacts?.route || {};
  const stages = normalizeExecutionStages(
    Array.isArray(outputArtifacts?.stages) ? outputArtifacts.stages : [],
    resolvedExecution?.latencyMs,
  );
  const retrievedTables = Array.isArray(outputArtifacts?.retrievedTables)
    ? outputArtifacts.retrievedTables
    : [];
  const quickAsk = outputArtifacts?.quickAsk || {};
  const quickAskTables =
    Array.isArray(quickAsk?.tables) && quickAsk.tables.length
      ? quickAsk.tables
      : retrievedTables;
  const toolLogs = Array.isArray(toolLogsInput)
    ? toolLogsInput
    : Array.isArray(message?.toolLogs)
      ? message.toolLogs
      : [];
  const steps: AskPlusReasoningTraceStep[] = [];

  const routeSummary = compact([
    route.intent ? `意图 ${route.intent}` : '',
    route.reason,
    outputArtifacts.intentReasoning,
  ]).join('；');
  if (routeSummary || route.intent) {
    steps.push({
      key: 'route',
      title: '理解问题',
      status: resolvedExecution?.status || message?.artifacts?.status,
      summary: humanizeExecutionText(limitText(routeSummary || route.intent)),
      items: compact([
        route.mode ? `处理方式：${route.mode}` : '',
        route.executor ? `执行方式：${route.executor}` : '',
        route.confidence ? `置信度：${route.confidence}` : '',
      ]),
    });
  }

  const contextItems = compact([
    trace.createdSession === true
      ? '新建运行会话'
      : trace.loadedSession
        ? '复用运行会话'
        : '',
    trace.runtimeMode ? `运行方式：${trace.runtimeMode}` : '',
    trace.pptEngine ? `PPT 引擎：${trace.pptEngine}` : '',
    trace.mcpServers?.length
      ? `可用工具服务：${trace.mcpServers.length} 个`
      : '',
  ]);
  if (contextItems.length) {
    steps.push({
      key: 'context',
      title: '上下文',
      items: contextItems,
    });
  }

  if (
    retrievedTables.length ||
    outputArtifacts.quickAskScoped ||
    quickAsk.scoped
  ) {
    steps.push({
      key: 'models',
      title: '数据范围',
      summary:
        outputArtifacts.quickAskScoped || quickAsk.scoped
          ? '已按当前通用问数范围处理。'
          : undefined,
      items: compact([
        quickAskTables.length ? `使用数据：${listText(quickAskTables)}` : '',
        outputArtifacts.quickAskModelCount
          ? `可用数据范围：${outputArtifacts.quickAskModelCount} 个`
          : quickAsk.modelCount
            ? `可用数据范围：${quickAsk.modelCount} 个`
            : '',
      ]),
    });
  }

  const sqlDetails = compact([
    outputArtifacts.sqlGenerationReasoning,
    outputArtifacts.sql ? `查询语句：${outputArtifacts.sql}` : '',
  ]).join('\n\n');
  if (sqlDetails || outputArtifacts.sqlPersistence) {
    steps.push({
      key: 'sql',
      title: '查询依据',
      summary: outputArtifacts.sqlPersistence?.recommended
        ? '该问题与查询语句可沉淀复用。'
        : undefined,
      items: compact([
        outputArtifacts.sqlPersistence?.reason
          ? `沉淀原因：${outputArtifacts.sqlPersistence.reason}`
          : '',
      ]),
      details: limitText(sqlDetails),
    });
  }

  if (toolLogs.length) {
    steps.push({
      key: 'tools',
      title: '工具过程',
      items: summarizeToolLogs(toolLogs),
      details: summarizeToolDetails(toolLogs),
    });
  }

  const artifactCount =
    outputArtifacts.artifactCount || outputArtifacts.artifacts?.length || 0;
  if (
    artifactCount ||
    outputArtifacts.answerStatus ||
    outputArtifacts.chartStatus ||
    outputArtifacts.chartType
  ) {
    steps.push({
      key: 'result',
      title: '结果',
      items: compact([
        outputArtifacts.answerStatus
          ? `回答：${outputArtifacts.answerStatus}`
          : '',
        outputArtifacts.chartType || outputArtifacts.chartStatus
          ? `图表：${outputArtifacts.chartType || outputArtifacts.chartStatus}`
          : '',
        artifactCount ? `产物：${artifactCount} 个` : '',
      ]),
    });
  }

  if (stages.length) {
    const totalLatency = stages.reduce((sum: number, stage: any) => {
      const latency = Number(stage?.meta?.latencyMs);
      return Number.isFinite(latency) ? sum + latency : sum;
    }, 0);
    steps.push({
      key: 'progress',
      title: '耗时',
      latencyMs: totalLatency || null,
      items: stages.map((stage: any) =>
        compact([
          stage.label || stage.key || '阶段',
          stage.status || 'UNKNOWN',
          stage?.meta?.latencyMs !== undefined
            ? `${stage.meta.latencyMs} ms`
            : stage?.meta?.latencyNote || '',
        ]).join(' · '),
      ),
    });
  }

  return steps;
};
