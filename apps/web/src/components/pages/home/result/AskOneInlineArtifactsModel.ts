export type InlineArtifactPreviewKind = 'image' | 'csv' | null;

const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);

const getFileExtension = (filename?: string) => {
  const parts = String(filename || '').split('.');
  return parts.length > 1 ? String(parts.pop() || '').toLowerCase() : '';
};

export const getInlineArtifactPreviewKind = (
  file: any,
): InlineArtifactPreviewKind => {
  const mimeType = String(file?.mimeType || '').toLowerCase();
  const kind = String(file?.kind || '').toLowerCase();
  const ext = getFileExtension(file?.filename);

  if (
    mimeType.startsWith('image/') ||
    kind === 'image' ||
    kind === 'chart' ||
    imageExtensions.has(ext)
  ) {
    return 'image';
  }

  if (mimeType === 'text/csv' || kind === 'csv' || ext === 'csv') {
    return 'csv';
  }

  return null;
};

export const splitInlineArtifacts = (files: any[] = []) => {
  const safeFiles = Array.isArray(files) ? files : [];
  return {
    previewable: safeFiles.filter((file) => getInlineArtifactPreviewKind(file)),
    downloadable: safeFiles,
  };
};
