export const sanitizePostgresText = (value: any) => {
  const text = typeof value === 'string' ? value : String(value ?? '');
  let output = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 0) continue;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        output += text[index] + text[index + 1];
        index += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    output += text[index];
  }
  return output;
};

export const truncatePostgresText = (
  value: any,
  maxLength: number,
  suffix = '',
) => {
  const sanitized = sanitizePostgresText(value);
  if (sanitized.length <= maxLength) return sanitized;
  let truncated = sanitized.slice(0, maxLength);
  const lastCode = truncated.charCodeAt(truncated.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}${suffix}`;
};

export const sanitizePostgresJsonValue = (value: any): any => {
  if (typeof value === 'string') return sanitizePostgresText(value);
  if (Array.isArray(value)) return value.map(sanitizePostgresJsonValue);
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  return Object.entries(value).reduce((record, [key, item]) => {
    const safeKey = truncatePostgresText(key, 200) || '_key';
    return {
      ...record,
      [safeKey]: sanitizePostgresJsonValue(item),
    };
  }, {});
};

export const serializePostgresJson = (value: any) =>
  JSON.stringify(sanitizePostgresJsonValue(value));
