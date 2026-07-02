jest.mock('@/lib/auth', () => ({
  getCurrentProjectIdFromRequest: jest.fn(() => 7),
  getSessionFromRequest: jest.fn(() => null),
  setSessionCookie: jest.fn(),
}));

jest.mock('@/lib/authorization', () => ({
  canAccessFunctionalModule: jest.fn(() => true),
}));

jest.mock('@/lib/functionalModules', () => ({
  getFunctionalModuleForApiPath: jest.fn(() => null),
}));

jest.mock('@/lib/projects', () => ({
  canAccessProject: jest.fn(() => true),
  getDefaultProjectId: jest.fn(() => 7),
}));

import { withApiRequestContext } from './apiRequestContext';
import { getRequestContext } from './requestContext';

describe('withApiRequestContext observability', () => {
  test('stores correlation metadata and writes response headers', async () => {
    const setHeader = jest.fn();
    const handler = jest.fn(() => {
      const context = getRequestContext();
      expect(context).toMatchObject({
        currentProjectId: 7,
        correlationId: 'trace-1',
        requestId: 'req-1',
        method: 'POST',
        path: '/api/v1/run_sql',
      });
    });

    await withApiRequestContext(handler)(
      {
        headers: {
          'x-correlation-id': 'trace-1',
          'x-request-id': 'req-1',
        },
        method: 'POST',
        url: '/api/v1/run_sql?debug=1',
      } as any,
      {
        setHeader,
      } as any,
    );

    expect(handler).toHaveBeenCalledTimes(1);
    expect(setHeader).toHaveBeenCalledWith('x-correlation-id', 'trace-1');
    expect(setHeader).toHaveBeenCalledWith('x-request-id', 'req-1');
  });
});
