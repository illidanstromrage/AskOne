export const readPositiveInteger = (value: any, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

export const resolveQueryPreviewLimit = (
  value: any,
  options: { defaultLimit?: number; maxLimit?: number } = {},
) => {
  const defaultLimit = readPositiveInteger(options.defaultLimit, 50);
  const maxLimit = Math.max(
    readPositiveInteger(options.maxLimit, 500),
    defaultLimit,
  );
  const requestedLimit = readPositiveInteger(value, defaultLimit);
  const appliedLimit = Math.min(requestedLimit, maxLimit);
  return {
    requestedLimit,
    appliedLimit,
    defaultLimit,
    maxLimit,
    capped: requestedLimit > appliedLimit,
  };
};

export const detectTrailingSqlLimit = (sql: string) => {
  const normalized = String(sql || '')
    .trim()
    .replace(/;+\s*$/, '');
  const match = normalized.match(/\blimit\s+(\d+)(?:\s+offset\s+\d+)?\s*$/i);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
};

export const stripTrailingSqlLimit = (sql: string) => {
  const normalized = String(sql || '')
    .trim()
    .replace(/;+\s*$/, '');
  return normalized
    .replace(/\blimit\s+\d+(?:\s+offset\s+\d+)?\s*$/i, '')
    .trim();
};

export const buildCountSql = (sql: string) => {
  const baseSql = stripTrailingSqlLimit(sql);
  if (!baseSql) return '';
  return `SELECT COUNT(*) AS total_rows FROM (${baseSql}) AS askone_count_source`;
};

export const readCountValue = (record: Record<string, any> | undefined) => {
  if (!record) return undefined;
  const entry = Object.entries(record).find(([key]) =>
    /(^|_)count$|total_rows|row_count/i.test(key),
  );
  const value = entry ? Number(entry[1]) : Number(Object.values(record)[0]);
  return Number.isFinite(value) ? value : undefined;
};

export const buildQueryRowCount = ({
  returnedRows,
  totalRows,
  limit,
  sql,
}: {
  returnedRows: number;
  totalRows?: number;
  limit: ReturnType<typeof resolveQueryPreviewLimit>;
  sql: string;
}) => {
  const sqlLimit = detectTrailingSqlLimit(sql);
  return {
    returned: returnedRows,
    total: totalRows,
    hasMore:
      typeof totalRows === 'number'
        ? totalRows > returnedRows
        : returnedRows >= limit.appliedLimit,
    requestedLimit: limit.requestedLimit,
    appliedLimit: limit.appliedLimit,
    sqlLimit,
    capped: limit.capped,
    scope: 'result_page',
  };
};
