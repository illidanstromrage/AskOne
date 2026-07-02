import { ThreadResponse } from '@/apollo/client/graphql/__types__';
import {
  clearAskPlusSqlDependentArtifacts,
  hasAskPlusSqlChanged,
  parseAskPlusArtifacts,
} from '@/utils/askPlusResultArtifacts';
import {
  inferDashboardChartType,
  inferResultCardSchema,
} from '@/utils/askResultChartSchema';
import { sanitizeStructuredAssistantContent } from '@/utils/structuredAssistantContent';

export const sanitizeAskLiteStructuredAnswer = (
  answer: string,
  artifacts: any = {},
) => sanitizeStructuredAssistantContent(answer, artifacts);

export const buildAskLiteRecordsFromPreviewData = (previewData: any = {}) => {
  if (Array.isArray(previewData?.records)) return previewData.records;
  const columns = previewData?.columns || [];
  const columnNames = columns.map((column: any) =>
    typeof column === 'string' ? column : column?.name,
  );
  return (previewData?.data || []).map((values: any[]) =>
    columnNames.reduce(
      (record: Record<string, any>, column: string, columnIndex: number) => ({
        ...record,
        [column]: values?.[columnIndex],
      }),
      {},
    ),
  );
};

const clearAskLiteSqlResultError = (artifacts: any) => {
  const next = { ...parseAskPlusArtifacts(artifacts) };
  delete next.sqlResultError;
  return next;
};

export const buildAskLiteSqlPreviewArtifacts = ({
  artifacts,
  sql,
  previewData,
}: {
  artifacts: any;
  sql: string;
  previewData: any;
}) => {
  const currentArtifacts = parseAskPlusArtifacts(artifacts);
  const sqlChanged = hasAskPlusSqlChanged(currentArtifacts.sql, sql);
  const baseArtifacts = sqlChanged
    ? clearAskPlusSqlDependentArtifacts(currentArtifacts)
    : clearAskLiteSqlResultError(currentArtifacts);
  const records = buildAskLiteRecordsFromPreviewData(previewData);
  const chartSchema = inferResultCardSchema(records, {
    intentText: currentArtifacts.question,
  });
  const shouldRefreshChart = sqlChanged || !baseArtifacts.chartSchema;
  return {
    ...baseArtifacts,
    ...(shouldRefreshChart
      ? {
          chartSchema,
          chartType: inferDashboardChartType(chartSchema),
        }
      : {}),
    sql,
    sqlResultError: null,
    sqlResult: {
      ...(baseArtifacts.sqlResult || {}),
      data: {
        ...previewData,
        records,
        rowCount: {
          ...previewData?.rowCount,
          returned:
            previewData?.rowCount?.returned ??
            previewData?.returnedRows ??
            records.length,
          total:
            previewData?.rowCount?.total ??
            previewData?.totalRows ??
            records.length,
        },
      },
    },
  };
};

const formatAskLiteFailureAnswer = (threadResponse: ThreadResponse) => {
  const question = threadResponse?.question || '';
  return [
    '通用问数暂时无法完成这个问题。',
    question ? `问题：${question}` : '',
    '可以补充更明确的表名、字段名或业务口径后重试；需要多轮推理、文件处理或复杂分析时，建议切换到深度分析。',
  ]
    .filter(Boolean)
    .join('\n\n');
};

const inferAskLiteChartArtifacts = (artifacts: any, intentText: any) => {
  if (!artifacts || artifacts.chartSchema) return artifacts;
  const records = artifacts?.sqlResult?.data?.records;
  const chartSchema = inferResultCardSchema(records, { intentText });
  if (!chartSchema) return artifacts;
  return {
    ...artifacts,
    chartSchema,
    chartType: inferDashboardChartType(chartSchema),
  };
};

export const buildAskLiteResultMessage = (threadResponse: ThreadResponse) => {
  const askingTask = threadResponse?.askingTask;
  const artifacts = askingTask?.askNative?.artifacts;
  if (!artifacts && !askingTask) return null;
  const fallbackContent =
    threadResponse.answerDetail?.content ||
    askingTask?.sqlGenerationReasoning ||
    askingTask?.intentReasoning ||
    '';
  const failedContent =
    askingTask?.status === 'FAILED'
      ? formatAskLiteFailureAnswer(threadResponse)
      : '';
  const normalizedArtifacts = inferAskLiteChartArtifacts(
    artifacts || {
      mode: 'askLite',
      runtimeMode: 'native_goose_acp',
      status: askingTask?.status || 'RUNNING',
      question: threadResponse.question,
      answer: failedContent || fallbackContent,
      sql: null,
      sqlResult: null,
      chartSchema: null,
      toolCalls: [],
      trace: {},
      ...(askingTask?.error ? { error: askingTask.error } : {}),
    },
    `${threadResponse.question || ''}\n${failedContent || fallbackContent}`,
  );
  return {
    id: `ask-lite-${threadResponse.id}`,
    role: 'assistant',
    content: sanitizeAskLiteStructuredAnswer(
      normalizedArtifacts.answer || fallbackContent,
      normalizedArtifacts,
    ),
    artifacts: normalizedArtifacts,
  };
};
