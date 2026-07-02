import { askOneArtifactDataUrl } from './AskOneResultUtils';

const formatBytes = (value?: number) => {
  const size = Number(value || 0);
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  if (size >= 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${size} B`;
};

const kindLabelMap: Record<string, string> = {
  ppt: 'PPT',
  pptx: 'PPTX',
  xls: 'Excel',
  xlsx: 'Excel',
  csv: 'CSV',
  doc: 'Word',
  docx: 'Word',
  png: 'Image',
  jpg: 'Image',
  jpeg: 'Image',
  svg: 'Image',
  image: 'Image',
  chart: 'Chart',
};

const inferKind = (file: any) => {
  const explicit = String(file.kind || '').toLowerCase();
  if (explicit) return explicit;
  const filename = String(file.filename || '');
  const ext = filename.includes('.') ? filename.split('.').pop() : '';
  return String(ext || 'file').toLowerCase();
};

const buildSubtitle = (file: any, sizeLabel: string) => {
  const parts = [sizeLabel];
  if (file.registered || file.artifactId || file.id) parts.push('已登记');
  if (file.storageBackend) parts.push(file.storageBackend);
  return parts.join(' · ');
};

export const getArtifactCardViewModels = (files: any[]) =>
  (files || []).map((file, index) => {
    const kind = inferKind(file);
    const sizeLabel = formatBytes(file.size);
    const artifactId = file.artifactId || file.id || '';
    return {
      key: `${artifactId || file.filename}-${index}`,
      href: file.downloadUrl || askOneArtifactDataUrl(file),
      kind,
      kindLabel: kindLabelMap[kind] || kind.toUpperCase(),
      filename: file.filename,
      mimeType: file.mimeType || 'application/octet-stream',
      sizeLabel,
      subtitle: buildSubtitle(file, sizeLabel),
      artifactId,
      registered: Boolean(file.registered || artifactId),
      downloadable: Boolean(file.downloadUrl || file.contentBase64),
    };
  });
