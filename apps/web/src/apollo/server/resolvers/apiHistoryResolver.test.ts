import { ApiHistoryResolver } from './apiHistoryResolver';
import { ApiType } from '@server/repositories/apiHistoryRepository';
import { withRequestContext } from '@/lib/requestContext';
import {
  canAccessFunctionalModule,
  canManageSystemSettings,
} from '@/lib/authorization';
import { listAccessibleProjects } from '@/lib/projects';

jest.mock('@/lib/authorization', () => ({
  canAccessFunctionalModule: jest.fn(),
  canManageSystemSettings: jest.fn(),
}));

jest.mock('@/lib/projects', () => ({
  listAccessibleProjects: jest.fn(),
}));

const mockedCanAccessFunctionalModule = canAccessFunctionalModule as jest.Mock;
const mockedCanManageSystemSettings = canManageSystemSettings as jest.Mock;
const mockedListAccessibleProjects = listAccessibleProjects as jest.Mock;

const createContext = () =>
  ({
    apiHistoryRepository: {
      count: jest.fn(() => Promise.resolve(1)),
      findAllWithPagination: jest.fn(() =>
        Promise.resolve([
          {
            id: 'api_1',
            projectId: 23,
            apiType: ApiType.ASK,
            statusCode: 200,
            createdAt: '2026-06-20T00:00:00.000Z',
            updatedAt: '2026-06-20T00:00:00.000Z',
          },
        ]),
      ),
    },
  }) as any;

const runWithRequestContext = <T>(
  requestContext: Record<string, any>,
  callback: () => Promise<T>,
) => withRequestContext(requestContext, callback);

describe('ApiHistoryResolver', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedCanManageSystemSettings.mockReturnValue(false);
    mockedListAccessibleProjects.mockResolvedValue([
      { id: 23, displayName: '销售' },
      { id: 99, displayName: '财务' },
      { id: 100, displayName: '隐藏' },
    ]);
    mockedCanAccessFunctionalModule.mockImplementation(({ projectId }) =>
      Promise.resolve(Number(projectId) !== 100),
    );
  });

  test('requires a signed-in user from request context', async () => {
    const resolver = new ApiHistoryResolver();
    const ctx = createContext();

    await expect(
      runWithRequestContext({}, () =>
        resolver.getApiHistory(
          null,
          { pagination: { offset: 0, limit: 20 } },
          ctx,
        ),
      ),
    ).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(ctx.apiHistoryRepository.count).not.toHaveBeenCalled();
  });

  test('limits non-admin history to accessible projects with API management access', async () => {
    const resolver = new ApiHistoryResolver();
    const ctx = createContext();

    const result = await runWithRequestContext(
      {
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
      () =>
        resolver.getApiHistory(
          null,
          { pagination: { offset: 0, limit: 20 } },
          ctx,
        ),
    );

    expect(result.total).toBe(1);
    expect(ctx.apiHistoryRepository.count).toHaveBeenCalledWith(
      { projectIds: [23, 99] },
      {},
    );
    expect(ctx.apiHistoryRepository.findAllWithPagination).toHaveBeenCalledWith(
      { projectIds: [23, 99] },
      {},
      expect.objectContaining({ offset: 0, limit: 20 }),
    );
  });

  test('rejects a requested project outside the authorized project set', async () => {
    const resolver = new ApiHistoryResolver();
    const ctx = createContext();

    await expect(
      runWithRequestContext(
        {
          userId: 'u1',
          email: 'analyst@example.com',
          roles: ['analyst'],
        },
        () =>
          resolver.getApiHistory(
            null,
            {
              filter: { projectId: 100 },
              pagination: { offset: 0, limit: 20 },
            },
            ctx,
          ),
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(ctx.apiHistoryRepository.count).not.toHaveBeenCalled();
  });

  test('allows admins to query global history without project scoping', async () => {
    mockedCanManageSystemSettings.mockReturnValue(true);
    const resolver = new ApiHistoryResolver();
    const ctx = createContext();

    await runWithRequestContext(
      {
        userId: 'admin',
        email: 'admin',
        roles: ['admin'],
      },
      () =>
        resolver.getApiHistory(
          null,
          {
            filter: { apiType: ApiType.RUN_SQL, statusCode: 400 },
            pagination: { offset: 0, limit: 20 },
          },
          ctx,
        ),
    );

    expect(mockedListAccessibleProjects).not.toHaveBeenCalled();
    expect(ctx.apiHistoryRepository.count).toHaveBeenCalledWith(
      {
        apiType: ApiType.RUN_SQL,
        statusCodeRange: { min: 400, max: 499 },
      },
      {},
    );
  });
});
