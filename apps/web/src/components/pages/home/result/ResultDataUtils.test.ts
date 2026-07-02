import {
  buildPreviewDataFromRecords,
  buildRecordsFromPreviewData,
  getPreviewDataColumns,
} from './ResultDataUtils';

describe('result data utils', () => {
  test('builds preview data columns with inferred types', () => {
    expect(
      buildPreviewDataFromRecords([
        {
          month: '2026-05',
          revenue: 12.5,
          active: true,
          meta: { source: 'ask+' },
        },
      ]),
    ).toEqual({
      columns: [
        { name: 'month', type: 'STRING' },
        { name: 'revenue', type: 'DOUBLE' },
        { name: 'active', type: 'BOOLEAN' },
        { name: 'meta', type: 'JSON' },
      ],
      data: [['2026-05', 12.5, true, { source: 'ask+' }]],
    });
  });

  test('builds chart records from preview data rows', () => {
    const previewData = {
      columns: [
        { name: 'month', type: 'STRING' },
        { name: 'revenue', type: 'DOUBLE' },
      ],
      data: [
        ['Jan', 10],
        ['Feb', 15],
      ],
    };

    expect(getPreviewDataColumns(previewData)).toEqual(previewData.columns);
    expect(buildRecordsFromPreviewData(previewData)).toEqual([
      { month: 'Jan', revenue: 10 },
      { month: 'Feb', revenue: 15 },
    ]);
  });

  test('handles missing preview data safely', () => {
    expect(getPreviewDataColumns()).toEqual([]);
    expect(buildRecordsFromPreviewData()).toEqual([]);
  });
});
