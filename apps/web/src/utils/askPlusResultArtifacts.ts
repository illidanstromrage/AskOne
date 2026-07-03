import { sanitizeStructuredAssistantContent } from '@/utils/structuredAssistantContent';
import {
  extractStructuredResultCardObjects,
  isStructuredResultCardObject,
} from '@/utils/structuredAssistantContent';
import {
  inferDashboardChartType,
  inferResultCardSchema,
} from '@/utils/askResultChartSchema';
import { buildRecordsFromPreviewData } from '@/components/pages/home/result/ResultDataUtils';

const normalizeSql = (value?: string | null) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ');

const compactObject = (value: Record<string, any>) =>
  Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined),
  );

export const parseAskPlusArtifacts = (value: any) => {
  if (!value) return {};
  if (typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value || '{}') || {};
  } catch {
    return {};
  }
};

const normalizeChartMark = (value: any) => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  if (['line', 'area', 'point', 'arc', 'bar'].includes(normalized)) {
    return normalized;
  }
  if (['pie', 'donut'].includes(normalized)) return 'arc';
  return '';
};

const buildChartSchemaFromResultCard = (card: any) => {
  const records = Array.isArray(card?.data) ? card.data : [];
  const chartSchema =
    card?.chartSchema ||
    card?.chart_schema ||
    card?.vegaSpec ||
    card?.vega_spec;
  if (chartSchema && typeof chartSchema === 'object') return chartSchema;
  if (!records.length) return null;
  const inferred = inferResultCardSchema(records, { intentText: card?.title });
  const mark = normalizeChartMark(card?.chartType || card?.chart_type);
  const xField = String(card?.xAxis || card?.x_axis || '').trim();
  const yField = String(card?.yAxis || card?.y_axis || '').trim();
  if (!mark || !xField || !yField) return inferred;
  return {
    ...(inferred || {}),
    mark,
    title: card?.title || (inferred as any)?.title,
    encoding: {
      ...(inferred?.encoding || {}),
      x: {
        ...(inferred?.encoding?.x || {}),
        field: xField,
        type: inferred?.encoding?.x?.type || 'nominal',
      },
      y: {
        ...(inferred?.encoding?.y || {}),
        field: yField,
        type: inferred?.encoding?.y?.type || 'quantitative',
      },
    },
  };
};

const buildArtifactsFromResultCard = (card: any) => {
  if (!isStructuredResultCardObject(card)) return {};
  const records = Array.isArray(card?.data) ? card.data : [];
  const chartSchema = buildChartSchemaFromResultCard(card);
  return compactObject({
    chartSchema,
    chartType:
      card?.chartType ||
      card?.chart_type ||
      inferDashboardChartType(chartSchema) ||
      undefined,
    sqlResult: records.length
      ? {
          data: {
            records,
            returnedRows: records.length,
            totalRows: records.length,
          },
        }
      : undefined,
  });
};

const mapIntelligentReportMark = (value: any) => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  if (normalized === 'pie') return 'arc';
  if (['bar', 'line', 'area', 'point', 'arc'].includes(normalized)) {
    return normalized;
  }
  return '';
};

const buildArtifactsFromIntelligentReport = (artifacts: any) => {
  if (String(artifacts?.kind || '') !== 'intelligent_report') return {};
  const previewData = artifacts?.previewData;
  const records = Array.isArray(previewData?.records)
    ? previewData.records
    : buildRecordsFromPreviewData(previewData);
  const chartType = String(artifacts?.chartConfig?.chartType || '').trim();
  const chartTitle = String(artifacts?.chartConfig?.chartTitle || '').trim();
  const sqlResult = records.length
    ? {
        data: {
          records,
          returnedRows: records.length,
          totalRows: records.length,
          executedSql: artifacts?.sql,
        },
      }
    : undefined;
  if (!records.length || !chartType || chartType === 'table') {
    return compactObject({
      sqlResult,
      chartType: chartType || undefined,
    });
  }
  const inferred = inferResultCardSchema(records, {
    intentText: chartTitle || artifacts?.prompt,
  });
  const mark = mapIntelligentReportMark(chartType);
  const fallbackKeys = Object.keys(records[0] || {});
  const fallbackX = fallbackKeys[0];
  const fallbackY = fallbackKeys[1];
  const fallbackSchema =
    fallbackX && fallbackY
      ? {
          mark: mark || 'bar',
          ...(chartTitle ? { title: chartTitle } : {}),
          encoding: {
            x: { field: fallbackX },
            y: { field: fallbackY },
          },
        }
      : undefined;
  const chartSchema = inferred
    ? {
        ...inferred,
        ...(mark ? { mark } : {}),
        ...(chartTitle ? { title: chartTitle } : {}),
      }
    : fallbackSchema;
  return compactObject({
    sqlResult,
    chartType: inferDashboardChartType(chartSchema) || chartType,
    chartSchema,
  });
};

export const mergeContentStructuredResultArtifacts = (
  artifacts: any,
  content: any,
) => {
  const base = parseAskPlusArtifacts(artifacts);
  const intelligentReportArtifacts = buildArtifactsFromIntelligentReport(base);
  if (Object.keys(intelligentReportArtifacts).length) {
    return {
      ...base,
      ...intelligentReportArtifacts,
    };
  }
  if (base.chartSchema || base.sqlResult || base.sqlResultError) return base;
  const [firstCard] = extractStructuredResultCardObjects(String(content || ''));
  if (!firstCard) return base;
  return {
    ...base,
    ...buildArtifactsFromResultCard(firstCard),
  };
};

export const normalizeAskPlusMessageItem = (item: any) => {
  if (!item) return item;
  return {
    ...item,
    artifacts: mergeContentStructuredResultArtifacts(
      item.artifacts,
      item.content,
    ),
  };
};

export const buildAskPlusVisibleAssistantContent = (item: any) =>
  sanitizeStructuredAssistantContent(
    item?.content || '',
    parseAskPlusArtifacts(item?.artifacts),
  );

export const hasAskPlusSqlChanged = (
  currentSql?: string | null,
  nextSql?: string | null,
) => normalizeSql(currentSql) !== normalizeSql(nextSql);

export const clearAskPlusSqlDependentArtifacts = (artifacts: any) => {
  const next = { ...parseAskPlusArtifacts(artifacts) };
  delete next.chartSchema;
  delete next.chartType;
  delete next.chartAdjustedAt;
  delete next.chartAdjustedBy;
  delete next.savedSqlPair;
  delete next.savedView;
  delete next.pinnedDashboardItem;
  delete next.sqlResultError;
  return next;
};

export const clearAskPlusDashboardPinArtifact = (artifacts: any) => {
  const next = { ...parseAskPlusArtifacts(artifacts) };
  delete next.pinnedDashboardItem;
  return next;
};

export const mergeAskPlusResultArtifactPatch = (
  artifacts: any,
  patch: Record<string, any>,
) => ({
  ...parseAskPlusArtifacts(artifacts),
  ...patch,
});

export const buildSavedSqlPairArtifact = ({
  item,
  question,
  savedAt,
  savedBy,
}: {
  item: any;
  question?: string;
  savedAt: string;
  savedBy?: string;
}) => ({
  savedSqlPair: compactObject({
    id: item?.id,
    question,
    savedAt,
    savedBy,
  }),
});

export const buildPinnedDashboardItemArtifact = ({
  item,
  displayName,
  savedAt,
  savedBy,
}: {
  item: any;
  displayName?: string;
  savedAt: string;
  savedBy?: string;
}) => ({
  pinnedDashboardItem: compactObject({
    id: item?.id,
    dashboardId: item?.dashboardId,
    displayName,
    savedAt,
    savedBy,
  }),
});

export const buildSavedViewArtifact = ({
  item,
  displayName,
  savedAt,
  savedBy,
}: {
  item: any;
  displayName?: string;
  savedAt: string;
  savedBy?: string;
}) => ({
  savedView: compactObject({
    id: item?.id,
    name: item?.name,
    displayName,
    savedAt,
    savedBy,
  }),
});

export const getAskPlusResultSavedState = (artifacts: any) => {
  const value = parseAskPlusArtifacts(artifacts);
  return {
    sqlPairSaved: Boolean(value.savedSqlPair?.id),
    viewSaved: Boolean(value.savedView?.id),
    dashboardPinned: Boolean(value.pinnedDashboardItem?.id),
  };
};
