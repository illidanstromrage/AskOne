export type EnterpriseArtifactKind =
  | 'xlsx'
  | 'docx'
  | 'pptx'
  | 'image'
  | 'csv'
  | 'chart'
  | 'json'
  | 'pdf'
  | 'text'
  | 'output';

type ArtifactLike = {
  id?: string;
  artifactId?: string;
  kind?: string;
  filename?: string;
  mimeType?: string;
  mime_type?: string;
  size?: number;
  downloadUrl?: string;
  metadata?: Record<string, any>;
};

export const inferEnterpriseArtifactKind = (
  artifact: ArtifactLike,
): EnterpriseArtifactKind => {
  const mimeType = String(artifact.mimeType || artifact.mime_type || '');
  const filename = String(artifact.filename || '').toLowerCase();
  const explicitKind = String(artifact.kind || '').toLowerCase();

  if (explicitKind === 'xlsx' || filename.endsWith('.xlsx')) return 'xlsx';
  if (explicitKind === 'docx' || filename.endsWith('.docx')) return 'docx';
  if (explicitKind === 'pptx' || filename.endsWith('.pptx')) return 'pptx';
  if (explicitKind === 'csv' || filename.endsWith('.csv')) return 'csv';
  if (explicitKind === 'chart') return 'chart';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.includes('spreadsheet')) return 'xlsx';
  if (mimeType.includes('wordprocessingml')) return 'docx';
  if (mimeType.includes('presentationml')) return 'pptx';
  if (mimeType.includes('pdf') || filename.endsWith('.pdf')) return 'pdf';
  if (mimeType === 'application/json' || filename.endsWith('.json'))
    return 'json';
  if (mimeType.startsWith('text/') || filename.endsWith('.txt')) return 'text';
  return 'output';
};

export const normalizeEnterpriseArtifactRef = (artifact: ArtifactLike) => {
  const artifactId = artifact.artifactId || artifact.id || '';
  const metadata = artifact.metadata || {};
  return {
    artifactId,
    id: artifactId,
    filename: artifact.filename || artifactId || 'artifact',
    kind: inferEnterpriseArtifactKind(artifact),
    mimeType:
      artifact.mimeType || artifact.mime_type || 'application/octet-stream',
    size: Number(artifact.size || 0),
    downloadUrl:
      artifact.downloadUrl ||
      (artifactId ? `/api/artifacts/${artifactId}` : ''),
    source: {
      tool: metadata.tool || metadata.toolName,
      runId: metadata.runId,
      sessionId: metadata.sessionId,
      artifactIndex: metadata.artifactIndex,
    },
  };
};
