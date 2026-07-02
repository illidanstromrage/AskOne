import {
  getInlineArtifactPreviewKind,
  splitInlineArtifacts,
} from './AskOneInlineArtifactsModel';

describe('AskOneInlineArtifactsModel', () => {
  test('detects chart images and csv artifacts as inline previews', () => {
    expect(
      getInlineArtifactPreviewKind({
        filename: 'apple-kline.png',
        kind: 'chart',
      }),
    ).toBe('image');

    expect(
      getInlineArtifactPreviewKind({
        filename: 'sample.csv',
      }),
    ).toBe('csv');
  });

  test('keeps ordinary files downloadable without previewing them', () => {
    const result = splitInlineArtifacts([
      { filename: 'chart.png', mimeType: 'image/png' },
      { filename: 'report.pdf', mimeType: 'application/pdf' },
      { filename: 'data.xlsx', kind: 'xlsx' },
    ]);

    expect(result.previewable.map((file) => file.filename)).toEqual([
      'chart.png',
    ]);
    expect(result.downloadable.map((file) => file.filename)).toEqual([
      'chart.png',
      'report.pdf',
      'data.xlsx',
    ]);
  });
});
