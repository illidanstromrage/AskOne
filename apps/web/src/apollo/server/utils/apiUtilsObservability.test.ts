import { withRequestContext } from '@/lib/requestContext';
import { withObservabilityHeaders } from './apiUtils';

describe('api utils observability headers', () => {
  test('adds request context correlation headers for api history', () => {
    const headers = withRequestContext(
      {
        correlationId: 'trace-1',
        requestId: 'req-1',
      },
      () =>
        withObservabilityHeaders({
          host: 'askone.local',
        }),
    );

    expect(headers).toEqual({
      host: 'askone.local',
      'x-correlation-id': 'trace-1',
      'x-request-id': 'req-1',
    });
  });

  test('keeps existing headers when request context is empty', () => {
    expect(withObservabilityHeaders({ host: 'askone.local' })).toEqual({
      host: 'askone.local',
    });
  });
});
