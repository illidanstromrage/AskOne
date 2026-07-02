export const readConfiguredCorsOrigin = (value?: string) => {
  const raw = String(value || '').trim();
  if (!raw || raw === '*') return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
};
