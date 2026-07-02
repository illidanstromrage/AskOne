const TEMPORAL_FIELD_RE =
  /(date|time|datetime|timestamp|day|month|quarter|year|日期|时间|月份|季度|年份)/i;

const ID_LIKE_FIELD_RE =
  /(^id$|_id$|id$|code$|_code$|no$|_no$|number|编号|编码|代码)/i;

const METRIC_FIELD_RE =
  /(amount|amt|balance|count|cnt|sum|total|avg|average|mean|min|max|price|volume|turnover|revenue|income|profit|cost|fee|rate|ratio|percent|pct|score|value|eps|margin|asset|liabilit|金额|数量|收入|利润|成本|费用|价格|成交|比率|比例|得分|收益|资产|负债)/i;

const STRONG_SHARE_FIELD_RE =
  /(share|proportion|portion|composition|占比|比例|份额|比重|构成)/i;

const PERCENT_FIELD_RE = /(^|_)(pct|percent|percentage)(_|$)/i;

const PIE_INTENT_RE =
  /(饼图|环图|圆环图|占比|比例|份额|比重|结构|构成|composition|share|proportion|pie|donut)/i;

const getFirstDefinedValue = (records: any[], key: string) =>
  records.find(
    (record) =>
      record?.[key] !== null &&
      record?.[key] !== undefined &&
      record?.[key] !== '',
  )?.[key];

const isTemporalValue = (value: any) => {
  if (value instanceof Date) return true;
  if (typeof value !== 'string') return false;
  if (!/^\d{4}[-/]\d{1,2}([-/]\d{1,2})?/.test(value.trim())) return false;
  return !Number.isNaN(Date.parse(value));
};

export const inferResultVegaType = (records: any[], key: string) => {
  const sample = getFirstDefinedValue(records, key);
  if (TEMPORAL_FIELD_RE.test(key) || isTemporalValue(sample)) {
    return 'temporal';
  }
  return typeof sample === 'number' ? 'quantitative' : 'nominal';
};

const isMetricField = (records: any[], key: string) =>
  inferResultVegaType(records, key) === 'quantitative' &&
  (!ID_LIKE_FIELD_RE.test(key) || METRIC_FIELD_RE.test(key));

const isDimensionField = (records: any[], key: string) =>
  inferResultVegaType(records, key) !== 'quantitative' ||
  !isMetricField(records, key);

const getNumericValues = (records: any[], key: string) =>
  records
    .map((record) => record?.[key])
    .filter((value) => typeof value === 'number' && Number.isFinite(value));

const isCompletePercentDistribution = (records: any[], key: string) => {
  const values = getNumericValues(records, key);
  if (!values.length || values.length !== records.length) return false;
  if (values.some((value) => value < 0)) return false;
  const sum = values.reduce((total, value) => total + value, 0);
  return (sum >= 0.98 && sum <= 1.02) || (sum >= 98 && sum <= 102);
};

const isShareMetricField = (records: any[], key: string, intentText?: any) => {
  if (!isMetricField(records, key)) return false;
  if (STRONG_SHARE_FIELD_RE.test(key)) return true;
  if (!PERCENT_FIELD_RE.test(key)) return false;
  return (
    PIE_INTENT_RE.test(String(intentText || '')) ||
    isCompletePercentDistribution(records, key)
  );
};

export const inferResultCardSchema = (
  records: any[],
  options: { intentText?: any } = {},
) => {
  if (!Array.isArray(records) || records.length < 2) return null;
  const keys = Object.keys(records[0] || {});
  const dimension =
    keys.find((key) => inferResultVegaType(records, key) === 'temporal') ||
    keys.find((key) => isDimensionField(records, key));
  const xType = dimension ? inferResultVegaType(records, dimension) : null;
  const shareMetric =
    xType !== 'temporal'
      ? keys.find((key) =>
          key !== dimension
            ? isShareMetricField(records, key, options.intentText)
            : false,
        )
      : undefined;
  const metric =
    shareMetric ||
    keys.find((key) => key !== dimension && isMetricField(records, key));
  if (!dimension || !metric) return null;
  const tooltip = keys.map((key) => ({
    field: key,
    type: inferResultVegaType(records, key),
  }));
  if (shareMetric) {
    return {
      mark: 'arc',
      encoding: {
        theta: {
          field: shareMetric,
          type: 'quantitative',
        },
        color: {
          field: dimension,
          type: inferResultVegaType(records, dimension),
        },
        tooltip,
      },
    };
  }
  return {
    mark: xType === 'temporal' ? 'line' : 'bar',
    encoding: {
      x: {
        field: dimension,
        type: xType,
        sort: xType === 'nominal' ? '-y' : undefined,
      },
      y: {
        field: metric,
        type: 'quantitative',
      },
      tooltip,
    },
  };
};

export const inferDashboardChartType = (chartSchema: any) => {
  if (!chartSchema) return null;
  const mark =
    typeof chartSchema.mark === 'string'
      ? chartSchema.mark
      : chartSchema.mark?.type;
  const normalized = String(mark || '').toLowerCase();
  if (normalized === 'bar') {
    return chartSchema.encoding?.color || chartSchema.encoding?.xOffset
      ? 'GROUPED_BAR'
      : 'BAR';
  }
  if (normalized === 'line') return 'LINE';
  if (normalized === 'area') return 'AREA';
  if (normalized === 'arc') return 'PIE';
  return 'TABLE';
};
