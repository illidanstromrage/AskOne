import { isTransientNetworkError } from './transientNetworkError';

describe('transient network error', () => {
  test('detects browser load failures as recoverable network interruptions', () => {
    expect(isTransientNetworkError(new Error('Load failed'))).toBe(true);
    expect(
      isTransientNetworkError({
        networkError: new Error('Failed to fetch'),
      }),
    ).toBe(true);
  });

  test('keeps HTTP and business errors out of transient recovery', () => {
    expect(
      isTransientNetworkError({
        networkError: {
          statusCode: 500,
          message: 'Internal server error',
        },
      }),
    ).toBe(false);
    expect(isTransientNetworkError(new Error('sql is invalid'))).toBe(false);
  });
});
