import { GraphQLError } from 'graphql';
import { defaultApolloErrorHandler, GeneralErrorCodes } from './error';

describe('defaultApolloErrorHandler', () => {
  test('keeps safe diagnostics for axios-like internal errors', () => {
    const error = new GraphQLError('Request failed with status code 500', {
      extensions: {
        code: GeneralErrorCodes.INTERNAL_SERVER_ERROR,
        exception: {
          code: 'ERR_BAD_RESPONSE',
          config: {
            url: 'http://core-api:8000/v1/query/preview',
            method: 'post',
          },
          response: {
            status: 500,
            data: { detail: 'SQL execution failed' },
            headers: {
              'x-correlation-id': 'cor-1',
              'x-process-time': '22ms',
            },
          },
          stacktrace: ['stack line'],
        },
      },
    } as any);

    expect(defaultApolloErrorHandler(error)).toMatchObject({
      message: 'Request failed with status code 500',
      extensions: {
        code: GeneralErrorCodes.INTERNAL_SERVER_ERROR,
        other: {
          code: 'ERR_BAD_RESPONSE',
          detail: 'SQL execution failed',
          httpStatus: 500,
          correlationId: 'cor-1',
          processTime: '22ms',
          url: 'http://core-api:8000/v1/query/preview',
          method: 'POST',
        },
      },
    });
  });
});
