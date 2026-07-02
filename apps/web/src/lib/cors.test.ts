import { readConfiguredCorsOrigin } from './cors';

describe('CORS configuration', () => {
  test('disables CORS when no explicit origin is configured', () => {
    expect(readConfiguredCorsOrigin('')).toBeUndefined();
    expect(readConfiguredCorsOrigin(undefined)).toBeUndefined();
  });

  test('does not allow wildcard origins for credentialed APIs', () => {
    expect(readConfiguredCorsOrigin('*')).toBeUndefined();
  });

  test('normalizes explicit HTTP origins', () => {
    expect(readConfiguredCorsOrigin('https://askone.example.com/path')).toBe(
      'https://askone.example.com',
    );
  });
});
