const YEAR_ONLY_PATTERN = /^\d{4}$/;
const MONTH_ONLY_PATTERN = /^\d{4}[-/]\d{1,2}$/;
const DATE_ONLY_PATTERN = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/;
const DATETIME_PATTERN =
  /^\d{4}[-/]\d{1,2}[-/]\d{1,2}[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_MONTH_MIN_STEP_MS = 28 * ONE_DAY_MS;
const ONE_YEAR_MIN_STEP_MS = 365 * ONE_DAY_MS;

type TemporalKind = 'year' | 'month' | 'date' | 'datetime';

const definedValues = (records: any[], key: string) =>
  (records || [])
    .map((record) => record?.[key])
    .filter((value) => value !== null && value !== undefined && value !== '');

const allStringsMatch = (values: any[], pattern: RegExp) =>
  values.length > 0 &&
  values.every(
    (value) => typeof value === 'string' && pattern.test(value.trim()),
  );

const parseTemporalMs = (value: any) => {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/\//g, '-');
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
};

const isMidnight = (value: any) => {
  const ms = parseTemporalMs(value);
  if (ms === null) return false;
  const date = new Date(ms);
  return (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
};

const inferDatetimeMinStep = (values: any[]) => {
  const timestamps = Array.from(
    new Set(
      values
        .map(parseTemporalMs)
        .filter((value): value is number => value !== null),
    ),
  ).sort((a, b) => a - b);
  const deltas = timestamps
    .slice(1)
    .map((value, index) => value - timestamps[index])
    .filter((value) => value > 0);
  return deltas.length ? Math.min(...deltas) : undefined;
};

export const inferTemporalKind = (
  records: any[],
  key: string,
): TemporalKind | undefined => {
  const values = definedValues(records, key);
  if (!values.length) return undefined;
  if (allStringsMatch(values, YEAR_ONLY_PATTERN)) return 'year';
  if (allStringsMatch(values, MONTH_ONLY_PATTERN)) return 'month';
  if (allStringsMatch(values, DATE_ONLY_PATTERN)) return 'date';
  if (allStringsMatch(values, DATETIME_PATTERN)) {
    return values.every(isMidnight) ? 'date' : 'datetime';
  }
  if (values.every((value) => value instanceof Date)) {
    return values.every(isMidnight) ? 'date' : 'datetime';
  }
  return undefined;
};

export const isTemporalField = (records: any[], key: string) =>
  Boolean(inferTemporalKind(records, key));

export const withInferredTemporalAxis = (
  records: any[],
  key: string,
  encoding: Record<string, any>,
) => {
  if (encoding.type !== 'temporal') return encoding;
  const kind = inferTemporalKind(records, key);
  if (!kind) return encoding;

  const axis = { ...(encoding.axis || {}) };
  if (kind === 'year') {
    return {
      ...encoding,
      timeUnit: encoding.timeUnit || 'year',
      axis: {
        ...axis,
        format: axis.format || '%Y',
        tickMinStep: axis.tickMinStep || ONE_YEAR_MIN_STEP_MS,
      },
    };
  }
  if (kind === 'month') {
    return {
      ...encoding,
      timeUnit: encoding.timeUnit || 'yearmonth',
      axis: {
        ...axis,
        format: axis.format || '%Y-%m',
        tickMinStep: axis.tickMinStep || ONE_MONTH_MIN_STEP_MS,
      },
    };
  }
  if (kind === 'date') {
    return {
      ...encoding,
      timeUnit: encoding.timeUnit || 'yearmonthdate',
      axis: {
        ...axis,
        format: axis.format || '%Y-%m-%d',
        tickMinStep: axis.tickMinStep || ONE_DAY_MS,
      },
    };
  }

  const minStep = inferDatetimeMinStep(definedValues(records, key));
  return {
    ...encoding,
    axis: {
      ...axis,
      format: axis.format || '%Y-%m-%d %H:%M',
      ...(axis.tickMinStep || !minStep ? {} : { tickMinStep: minStep }),
    },
  };
};
