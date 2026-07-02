import {
  buildRequestObservabilityContext,
  normalizeCorrelationId,
} from './observability';

describe('observability request context', () => {
  test('prefers incoming x-correlation-id and mirrors it as request id', () => {
    const context = buildRequestObservabilityContext({
      headers: {
        'x-correlation-id': ' trace-123 ',
        'x-request-id': 'req-456',
      },
      method: 'POST',
      url: '/api/v1/run_sql',
    } as any);

    expect(context).toMatchObject({
      correlationId: 'trace-123',
      requestId: 'req-456',
      method: 'POST',
      path: '/api/v1/run_sql',
    });
  });

  test('falls back to request id and sanitizes unsafe values', () => {
    expect(
      buildRequestObservabilityContext({
        headers: {
          'x-request-id': '../../bad header',
        },
        method: 'GET',
        url: '/api/artifacts/a1?token=secret',
      } as any),
    ).toMatchObject({
      correlationId: 'bad-header',
      requestId: 'bad-header',
      method: 'GET',
      path: '/api/artifacts/a1',
    });
  });

  test('generates bounded ids when no header is provided', () => {
    const context = buildRequestObservabilityContext({
      headers: {},
      method: 'GET',
      url: '/api/health',
    } as any);

    expect(context.correlationId).toMatch(/^req_[a-z0-9]+_[a-z0-9]+$/);
    expect(context.requestId).toBe(context.correlationId);
    expect(context.correlationId.length).toBeLessThanOrEqual(80);
  });

  test('normalizes empty or untrusted correlation ids', () => {
    expect(normalizeCorrelationId('')).toBe('');
    expect(normalizeCorrelationId('abc_DEF-123.:/')).toBe('abc_DEF-123');
    expect(normalizeCorrelationId('a'.repeat(200))).toHaveLength(80);
  });
});
