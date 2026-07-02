import { getArtifactCardViewModels } from './ResultArtifactCardsModel';

describe('ResultArtifactCards', () => {
  test('builds enterprise artifact card view models with kind labels and downloads', () => {
    expect(
      getArtifactCardViewModels([
        {
          artifactId: 'art_1',
          filename: 'analysis.xlsx',
          kind: 'xlsx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          size: 128,
          downloadUrl: '/api/artifacts/art_1',
        },
        {
          artifactId: 'art_2',
          filename: 'deck.pptx',
          kind: 'pptx',
          mimeType:
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          size: 2048,
          downloadUrl: '/api/artifacts/art_2',
        },
      ]),
    ).toEqual([
      {
        artifactId: 'art_1',
        downloadable: true,
        key: 'art_1-0',
        href: '/api/artifacts/art_1',
        kind: 'xlsx',
        kindLabel: 'Excel',
        filename: 'analysis.xlsx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        registered: true,
        sizeLabel: '128 B',
        subtitle: '128 B · 已登记',
      },
      {
        artifactId: 'art_2',
        downloadable: true,
        key: 'art_2-1',
        href: '/api/artifacts/art_2',
        kind: 'pptx',
        kindLabel: 'PPTX',
        filename: 'deck.pptx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        registered: true,
        sizeLabel: '2.0 KB',
        subtitle: '2.0 KB · 已登记',
      },
    ]);
  });

  test('infers kind from filename and marks non-downloadable artifacts', () => {
    expect(
      getArtifactCardViewModels([
        {
          filename: 'chart.png',
          mimeType: 'image/png',
        },
      ]),
    ).toEqual([
      {
        artifactId: '',
        downloadable: false,
        key: 'chart.png-0',
        href: '',
        kind: 'png',
        kindLabel: 'Image',
        filename: 'chart.png',
        mimeType: 'image/png',
        registered: false,
        sizeLabel: '0 B',
        subtitle: '0 B',
      },
    ]);
  });
});
