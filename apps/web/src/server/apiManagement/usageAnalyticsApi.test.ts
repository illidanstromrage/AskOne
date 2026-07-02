import handler from '@/pages/api/api-management/usage-analytics';
import {
  loadAskOneUsageAnalytics,
  resolveUsageAnalyticsRange,
} from './usageAnalytics';
import {
  canAccessFunctionalModule,
  canManageSystemSettings,
} from '@/lib/authorization';
import {
  canAccessProject,
  getDefaultProjectId,
  listAccessibleProjects,
} from '@/lib/projects';

jest.mock('@/common', () => ({
  components: {
    knex: jest.fn(),
  },
}));

jest.mock('@/lib/auth', () => ({
  getSessionFromRequest: jest.fn(() => ({
    userId: 'u1',
    email: 'analyst@example.com',
    displayName: 'Analyst',
    roles: ['analyst'],
    workspaceId: 'default',
  })),
}));

jest.mock('@/lib/authorization', () => ({
  canAccessFunctionalModule: jest.fn(() => Promise.resolve(true)),
  canManageSystemSettings: jest.fn(() => false),
}));

jest.mock('@/lib/projects', () => ({
  canAccessProject: jest.fn(() => Promise.resolve(true)),
  getDefaultProjectId: jest.fn(() => Promise.resolve(23)),
  listAccessibleProjects: jest.fn(() =>
    Promise.resolve([
      { id: 23, displayName: '销售' },
      { id: 99, displayName: '财务' },
    ]),
  ),
}));

jest.mock('./usageAnalytics', () => ({
  loadAskOneUsageAnalytics: jest.fn(() =>
    Promise.resolve({
      totals: { questions: 0 },
      modes: [],
      trends: [],
      byProject: [],
      byUser: [],
      topTools: [],
      apiTypes: [],
      health: {},
    }),
  ),
  resolveUsageAnalyticsRange: jest.fn((range: string) => ({
    key: range || '30d',
    label: range === '7d' ? '近 7 天' : '近 30 天',
    startDate: new Date('2026-06-01T00:00:00.000Z'),
    endDate: new Date('2026-06-30T00:00:00.000Z'),
  })),
}));

const mockedLoadAskOneUsageAnalytics = loadAskOneUsageAnalytics as jest.Mock;
const mockedResolveUsageAnalyticsRange =
  resolveUsageAnalyticsRange as jest.Mock;
const mockedCanManageSystemSettings = canManageSystemSettings as jest.Mock;
const mockedCanAccessFunctionalModule = canAccessFunctionalModule as jest.Mock;
const mockedCanAccessProject = canAccessProject as jest.Mock;
const mockedGetDefaultProjectId = getDefaultProjectId as jest.Mock;
const mockedListAccessibleProjects = listAccessibleProjects as jest.Mock;

const createResponse = () => {
  const response: any = {
    statusCode: 200,
    body: undefined,
    headers: {} as Record<string, any>,
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(payload: any) {
      response.body = payload;
      return response;
    },
    setHeader(name: string, value: any) {
      response.headers[name] = value;
      return response;
    },
  };
  return response;
};

describe('API management usage analytics API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedCanManageSystemSettings.mockReturnValue(false);
    mockedCanAccessFunctionalModule.mockResolvedValue(true);
    mockedCanAccessProject.mockResolvedValue(true);
    mockedGetDefaultProjectId.mockResolvedValue(23);
    mockedListAccessibleProjects.mockResolvedValue([
      { id: 23, displayName: '销售' },
      { id: 99, displayName: '财务' },
    ]);
  });

  test('limits system analytics to accessible projects for non-admin users', async () => {
    const req: any = {
      method: 'GET',
      query: { scope: 'system', range: '7d' },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockedResolveUsageAnalyticsRange).toHaveBeenCalledWith('7d');
    expect(mockedLoadAskOneUsageAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({
        projectIds: [23, 99],
      }),
    );
    expect(res.body.meta).toMatchObject({
      scope: 'accessible_projects',
      projectIds: [23, 99],
      range: { key: '7d', label: '近 7 天' },
    });
  });

  test('filters non-admin system analytics by API management module access per project', async () => {
    mockedCanAccessFunctionalModule.mockImplementation(({ projectId }) =>
      Promise.resolve(Number(projectId) === 23),
    );
    const req: any = {
      method: 'GET',
      query: { scope: 'system', range: '30d' },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockedLoadAskOneUsageAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({
        projectIds: [23],
      }),
    );
    expect(res.body.meta).toMatchObject({
      scope: 'accessible_projects',
      projectIds: [23],
    });
  });

  test('rejects non-admin system analytics when no accessible project grants API management', async () => {
    mockedCanAccessFunctionalModule.mockResolvedValue(false);
    const req: any = {
      method: 'GET',
      query: { scope: 'system', range: '30d' },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(403);
    expect(mockedLoadAskOneUsageAnalytics).not.toHaveBeenCalled();
  });

  test('allows admins to request global system analytics', async () => {
    mockedCanManageSystemSettings.mockReturnValue(true);
    const req: any = {
      method: 'GET',
      query: { scope: 'system', range: '30d' },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockedLoadAskOneUsageAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({
        projectIds: undefined,
      }),
    );
    expect(res.body.meta).toMatchObject({
      scope: 'system',
      projectIds: undefined,
    });
  });

  test('rejects project analytics when the user cannot access that project', async () => {
    mockedCanAccessProject.mockResolvedValue(false);
    const req: any = {
      method: 'GET',
      query: { scope: 'project', projectId: '88' },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(403);
    expect(mockedLoadAskOneUsageAnalytics).not.toHaveBeenCalled();
  });

  test('rejects non-GET requests', async () => {
    const req: any = {
      method: 'POST',
      query: {},
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toBe('GET');
  });
});
