export type ResultPreviewColumn = {
  name: string;
  type?: string;
};

export type ResultPreviewData = {
  columns?: ResultPreviewColumn[];
  data?: any[][];
};

export const getColumnType = (records: any[], key: string) => {
  const sample = records.find(
    (record) => record?.[key] !== null && record?.[key] !== undefined,
  )?.[key];
  if (sample instanceof Date) return 'TIMESTAMP';
  if (typeof sample === 'number') {
    return Number.isInteger(sample) ? 'INTEGER' : 'DOUBLE';
  }
  if (typeof sample === 'boolean') return 'BOOLEAN';
  if (typeof sample === 'object') return 'JSON';
  return 'STRING';
};

export const buildPreviewDataFromRecords = (records: any[]) => {
  const keys = Object.keys(records?.[0] || {});
  return {
    columns: keys.map((key) => ({
      name: key,
      type: getColumnType(records, key),
    })),
    data: (records || []).map((record) => keys.map((key) => record?.[key])),
  };
};

export const getPreviewDataColumns = (previewData?: ResultPreviewData) =>
  previewData?.columns || [];

export const buildRecordsFromPreviewData = (previewData?: ResultPreviewData) =>
  (previewData?.data || []).map((values) =>
    getPreviewDataColumns(previewData).reduce(
      (record, column, columnIndex) => ({
        ...record,
        [column.name]: values[columnIndex],
      }),
      {},
    ),
  );
