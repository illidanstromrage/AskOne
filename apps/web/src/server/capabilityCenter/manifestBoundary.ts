export const normalizeManifestList = (
  manifest: any,
  key: string,
): string[] | null =>
  manifest && Object.prototype.hasOwnProperty.call(manifest, key)
    ? Array.isArray(manifest[key])
      ? manifest[key]
          .map((item: any) => String(item || '').trim())
          .filter(Boolean)
      : []
    : null;

export const createManifestBoundary = (
  manifest: any,
  key: string,
): Set<string> | null => {
  const values = normalizeManifestList(manifest, key);
  return values === null ? null : new Set(values);
};

export const isAllowedByManifestBoundary = (
  value: string,
  boundary: Set<string> | null,
) => !boundary || boundary.has(value);

export const runtimeToolBoundaryFromManifest = (manifest: any) => {
  if (!manifest || typeof manifest !== 'object') return null;
  return (
    createManifestBoundary(manifest, 'runtimeToolIds') ||
    createManifestBoundary(manifest, 'allowedToolIds')
  );
};

export const findGooseExtensionManifest = (manifest: any, key: string) => {
  if (!manifest || typeof manifest !== 'object') return null;
  const extensions = Array.isArray(manifest.gooseExtensions)
    ? manifest.gooseExtensions
    : [];
  return (
    extensions.find(
      (extension: any) => String(extension?.key || '').trim() === key,
    ) || null
  );
};

export const gooseExtensionToolBoundaryFromManifest = (
  manifest: any,
  key: string,
): Set<string> | null => {
  const extension = findGooseExtensionManifest(manifest, key);
  if (!extension) return null;
  const values = Array.isArray(extension.availableTools)
    ? extension.availableTools
    : Array.isArray(extension.toolIds)
      ? extension.toolIds
      : [];
  return new Set(
    values.map((item: any) => String(item || '').trim()).filter(Boolean),
  );
};

export const filterRuntimeToolPoliciesByManifest = <T extends { toolId?: any }>(
  tools: T[],
  manifest: any,
) => {
  const boundary = runtimeToolBoundaryFromManifest(manifest);
  if (!boundary) return tools;
  return tools.filter((tool) =>
    boundary.has(String(tool?.toolId || '').trim()),
  );
};
