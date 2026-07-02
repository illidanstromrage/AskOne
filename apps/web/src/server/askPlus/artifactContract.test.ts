import {
  inferEnterpriseArtifactKind,
  normalizeEnterpriseArtifactRef,
} from './artifactContract';

describe('Ask+ enterprise artifact contract', () => {
  test('infers enterprise artifact kinds from mime types and filenames', () => {
    expect(
      inferEnterpriseArtifactKind({
        filename: 'analysis.xlsx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    ).toBe('xlsx');
    expect(
      inferEnterpriseArtifactKind({
        filename: 'report.docx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    ).toBe('docx');
    expect(
      inferEnterpriseArtifactKind({
        filename: 'deck.pptx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      }),
    ).toBe('pptx');
    expect(
      inferEnterpriseArtifactKind({
        filename: 'chart.png',
        mimeType: 'image/png',
      }),
    ).toBe('image');
    expect(
      inferEnterpriseArtifactKind({
        filename: 'metrics.csv',
        mimeType: 'text/csv',
      }),
    ).toBe('csv');
  });

  test('normalizes artifact refs for UI and trace evidence', () => {
    expect(
      normalizeEnterpriseArtifactRef({
        id: 'art_1',
        filename: 'forecast.csv',
        mimeType: 'text/csv',
        size: 42,
        downloadUrl: '/api/artifacts/art_1',
        metadata: {
          tool: 'askdata.python',
          runId: 'run_1',
          sessionId: 'apx_1',
          artifactIndex: 0,
        },
      }),
    ).toEqual({
      artifactId: 'art_1',
      id: 'art_1',
      filename: 'forecast.csv',
      kind: 'csv',
      mimeType: 'text/csv',
      size: 42,
      downloadUrl: '/api/artifacts/art_1',
      source: {
        tool: 'askdata.python',
        runId: 'run_1',
        sessionId: 'apx_1',
        artifactIndex: 0,
      },
    });
  });
});
