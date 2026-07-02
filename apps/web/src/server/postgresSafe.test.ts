import {
  sanitizePostgresText,
  serializePostgresJson,
  truncatePostgresText,
} from './postgresSafe';

describe('postgres safe serialization', () => {
  test('removes null bytes and invalid surrogate halves from text', () => {
    expect(sanitizePostgresText('a\u0000b\uD800c\uDC00d📈')).toBe('abcd📈');
  });

  test('serializes json without postgres jsonb-unsafe unicode escapes', () => {
    const json = serializePostgresJson({
      'bad\u0000field': 'value\u0000with-null',
      high: 'bad\uD800text',
      low: 'bad\uDC00text',
      ok: 'ok📈',
    });

    expect(json).toContain('badfield');
    expect(json).toContain('valuewith-null');
    expect(json).toContain('ok📈');
    expect(json).not.toContain('\\u0000');
    expect(json.toLowerCase()).not.toContain('\\ud800');
    expect(json.toLowerCase()).not.toContain('\\udc00');
  });

  test('does not split surrogate pairs when truncating text', () => {
    const value = `${'a'.repeat(3)}📈tail`;
    expect(truncatePostgresText(value, 4, '...')).toBe('aaa...');
  });
});
