import { message } from 'antd';
import { getColumnType } from './ResultDataUtils';
import { copyTextToClipboard } from '@/utils/clipboard';
import {
  isTemporalField,
  withInferredTemporalAxis,
} from '@/utils/chartTemporalAxis';
import { inferResultCardSchema } from '@/utils/askResultChartSchema';

export type ChartType = 'bar' | 'line' | 'area' | 'point' | 'arc';

export type ChartFormValues = {
  chartType?: ChartType;
  dimensionFields?: string[];
  metricFields?: string[];
  xField?: string;
  yField?: string;
  colorField?: string;
};

export const CHART_TYPE_OPTIONS: Array<{ label: string; value: ChartType }> = [
  { label: '柱状图', value: 'bar' },
  { label: '折线图', value: 'line' },
  { label: '面积图', value: 'area' },
  { label: '散点图', value: 'point' },
  { label: '饼图', value: 'arc' },
];

export const askOneArtifactDataUrl = (artifact: any) => {
  if (!artifact?.contentBase64) return artifact?.downloadUrl || '';
  return `data:${artifact.mimeType || 'application/octet-stream'};base64,${
    artifact.contentBase64
  }`;
};

export const collectAskOneArtifacts = (
  artifacts: any,
  storedArtifacts: any[] = [],
) => {
  const inlineArtifacts = (artifacts?.toolCalls || []).flatMap(
    (toolCall: any) => toolCall?.result?.data?.artifacts || [],
  );
  const registeredArtifacts = Array.isArray(artifacts?.artifacts)
    ? artifacts.artifacts
    : [];
  const byKey = new Map<string, any>();
  [...inlineArtifacts, ...registeredArtifacts, ...storedArtifacts].forEach(
    (artifact) => {
      const key =
        artifact?.artifactId || artifact?.id || artifact?.downloadUrl || '';
      if (!key) return;
      byKey.set(key, { ...byKey.get(key), ...artifact });
    },
  );
  return [...byKey.values()];
};

export const normalizeSqlText = (value: string) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ');

export const formatSqlForDisplay = (value?: string | null) => {
  const sql = String(value || '').trim();
  if (!sql) return '';
  if (sql.includes('\n')) return sql;

  return sql
    .replace(/\s+/g, ' ')
    .replace(
      /\s+(from|where|group\s+by|having|order\s+by|limit|offset|union\s+all|union|join|left\s+join|right\s+join|inner\s+join|outer\s+join)\b/gi,
      (_match, keyword) => `\n${String(keyword).toUpperCase()}`,
    )
    .replace(
      /\s+(and|or)\s+/gi,
      (_match, keyword) => `\n  ${keyword.toUpperCase()} `,
    )
    .replace(/,\s*/g, ',\n  ')
    .trim();
};

const escapeCsvCell = (value: any) => {
  if (value === null || value === undefined) return '';
  const text =
    typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
};

const buildCsv = (records: any[], columns: string[]) =>
  [
    columns.map(escapeCsvCell).join(','),
    ...records.map((record) =>
      columns.map((column) => escapeCsvCell(record?.[column])).join(','),
    ),
  ].join('\n');

export const downloadCsv = (records: any[], columns: string[]) => {
  if (typeof window === 'undefined' || !records.length || !columns.length) {
    return;
  }
  const blob = new Blob([`\uFEFF${buildCsv(records, columns)}`], {
    type: 'text/csv;charset=utf-8',
  });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ask-plus-result.csv';
  link.click();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 0);
};

const escapeHtmlCell = (value: any) =>
  escapeCsvCell(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const downloadExcel = (records: any[], columns: string[]) => {
  if (typeof window === 'undefined' || !records.length || !columns.length) {
    return;
  }
  const table = [
    '<html><head><meta charset="UTF-8" /></head><body><table>',
    '<thead><tr>',
    columns.map((column) => `<th>${escapeHtmlCell(column)}</th>`).join(''),
    '</tr></thead><tbody>',
    records
      .map(
        (record) =>
          `<tr>${columns
            .map((column) => `<td>${escapeHtmlCell(record?.[column])}</td>`)
            .join('')}</tr>`,
      )
      .join(''),
    '</tbody></table></body></html>',
  ].join('');
  const blob = new Blob([table], {
    type: 'application/vnd.ms-excel;charset=utf-8',
  });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'askone-result.xls';
  link.click();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 0);
};

export const copyText = async (value: string, label = '内容') => {
  if (await copyTextToClipboard(value || '')) {
    message.success(`${label}已复制`);
    return;
  }
  message.error('复制失败，请手动选择复制');
};

export const getDefaultViewName = (messageItem: any, answer: any) =>
  String(answer?.question || messageItem?.content || 'AskPlusResult')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

export const inferVegaType = (records: any[], key: string) => {
  const sample = records.find(
    (record) => record?.[key] !== null && record?.[key] !== undefined,
  )?.[key];
  if (typeof sample === 'number') return 'quantitative';
  if (sample instanceof Date || isTemporalField(records, key)) {
    return 'temporal';
  }
  return 'nominal';
};

const DIMENSION_FIELD_RE =
  /(^id$|_id$|id$|code$|_code$|no$|_no$|number$|date$|time$|year$|month$|day$|quarter$|week$|flag$|type$|status$|state$|level$|rank$|category$|class$|ticker$|symbol$)/i;

const MEASURE_FIELD_RE =
  /(amount|amt|balance|bal|count|cnt|sum|total|avg|average|mean|median|min|max|price|volume|turnover|revenue|income|profit|cost|fee|rate|ratio|percent|pct|score|value|val|open|close|high|low|eps|margin|assets?|liabilit)/i;

const getDefinedValues = (records: any[], key: string) =>
  (records || [])
    .map((record) => record?.[key])
    .filter((value) => value !== null && value !== undefined && value !== '');

const isLikelyNumericDimension = (records: any[], key: string) => {
  if (inferVegaType(records, key) !== 'quantitative') return false;
  if (DIMENSION_FIELD_RE.test(key) && !MEASURE_FIELD_RE.test(key)) return true;
  const values = getDefinedValues(records, key);
  const uniqueValues = new Set(values.map(String)).size;
  return (
    values.length >= 8 &&
    uniqueValues <= 20 &&
    uniqueValues / values.length <= 0.35 &&
    !MEASURE_FIELD_RE.test(key)
  );
};

const isDimensionField = (records: any[], key: string) =>
  inferVegaType(records, key) !== 'quantitative' ||
  isLikelyNumericDimension(records, key);

const isMeasureField = (records: any[], key: string) =>
  inferVegaType(records, key) === 'quantitative' &&
  !isLikelyNumericDimension(records, key);

const inferDimensionVegaType = (records: any[], key: string) => {
  const type = inferVegaType(records, key);
  if (type !== 'quantitative') return type;
  return isLikelyNumericDimension(records, key) ? 'nominal' : type;
};

const getDefaultChartControls = (records: any[]): ChartFormValues => {
  const keys = Object.keys(records?.[0] || {});
  const dimension = keys.find((key) => isDimensionField(records, key));
  const metric =
    keys.find((key) => key !== dimension && isMeasureField(records, key)) ||
    keys.find(
      (key) =>
        key !== dimension && inferVegaType(records, key) === 'quantitative',
    );
  if (!metric || !dimension) return {};
  const dimensionType = inferDimensionVegaType(records, dimension);
  return {
    chartType: dimensionType === 'temporal' ? 'line' : 'bar',
    dimensionFields: [dimension],
    metricFields: [metric],
    xField: dimension,
    yField: metric,
  };
};

const getChartMarkType = (schema: any): ChartType | undefined => {
  const mark =
    typeof schema?.mark === 'string' ? schema.mark : schema?.mark?.type;
  return CHART_TYPE_OPTIONS.some((option) => option.value === mark)
    ? mark
    : undefined;
};

export const getChartControlsFromSchema = (
  schema: any,
  records: any[],
): ChartFormValues => {
  const defaults = getDefaultChartControls(records);
  const encoding = schema?.encoding || {};
  const foldFields = Array.isArray(schema?.transform)
    ? schema.transform.find((item: any) => Array.isArray(item?.fold))?.fold
    : undefined;
  const xField = encoding.x?.field || defaults.xField;
  const yField = encoding.y?.field || encoding.theta?.field || defaults.yField;
  const colorField =
    encoding.color?.field &&
    encoding.color?.field !== encoding.x?.field &&
    encoding.color?.field !== 'Metric'
      ? encoding.color.field
      : undefined;
  return {
    ...defaults,
    chartType: getChartMarkType(schema) || defaults.chartType,
    dimensionFields: [...new Set([xField, colorField].filter(Boolean))],
    metricFields: foldFields || [yField].filter(Boolean),
    xField,
    yField,
    colorField,
  };
};

export const getChartFieldOptions = (records: any[]) =>
  Object.keys(records?.[0] || {}).map((key) => ({
    label: `${key} (${getColumnType(records, key)})`,
    value: key,
  }));

export const buildChartSchemaFromControls = (
  controls: ChartFormValues,
  records: any[],
) => {
  const keys = Object.keys(records?.[0] || {});
  const chartType = controls.chartType || 'bar';
  const dimensionFields =
    controls.dimensionFields?.length && controls.dimensionFields[0]
      ? controls.dimensionFields
      : [controls.xField].filter(Boolean);
  const metricFields =
    controls.metricFields?.length && controls.metricFields[0]
      ? controls.metricFields
      : [controls.yField].filter(Boolean);
  const xField = dimensionFields[0];
  const colorField = controls.colorField || dimensionFields[1];
  const yField = metricFields[0];
  if (!xField || !yField) return null;
  const tooltip = keys.map((key) => ({
    field: key,
    type: inferVegaType(records, key),
  }));

  if (chartType === 'arc') {
    return {
      mark: 'arc',
      encoding: {
        theta: {
          field: yField,
          type: 'quantitative',
        },
        color: {
          field: controls.colorField || xField,
          type: inferDimensionVegaType(records, controls.colorField || xField),
        },
        tooltip,
      },
    };
  }

  const xType = inferDimensionVegaType(records, xField);
  const hasMultipleMetrics = metricFields.length > 1;
  const metricEncoding = hasMultipleMetrics
    ? { field: 'Value', type: 'quantitative' }
    : {
        field: yField,
        type: inferVegaType(records, yField),
      };
  const colorEncoding = hasMultipleMetrics
    ? { field: 'Metric', type: 'nominal' }
    : colorField
      ? {
          field: colorField,
          type: inferDimensionVegaType(records, colorField),
        }
      : undefined;
  return {
    mark: chartType,
    transform: hasMultipleMetrics
      ? [
          {
            fold: metricFields,
            as: ['Metric', 'Value'],
          },
        ]
      : undefined,
    encoding: {
      x: {
        ...withInferredTemporalAxis(records, xField, {
          field: xField,
          type: xType,
          sort: xType === 'nominal' && chartType === 'bar' ? '-y' : undefined,
        }),
      },
      y: metricEncoding,
      xOffset:
        chartType === 'bar' && !hasMultipleMetrics && colorField
          ? {
              field: colorField,
              type: inferDimensionVegaType(records, colorField),
            }
          : undefined,
      color: colorEncoding,
      tooltip,
    },
  };
};

export const buildDefaultChartSchema = (
  records: any[],
  options: { intentText?: any } = {},
) => {
  const inferred = inferResultCardSchema(records, {
    intentText: options.intentText,
  });
  if (getChartMarkType(inferred) === 'arc') return inferred;
  return buildChartSchemaFromControls(
    getDefaultChartControls(records),
    records,
  );
};
