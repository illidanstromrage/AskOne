import { canAccessProject } from '@/lib/projects';
import { getSessionFromRequest, setSessionCookie } from '@/lib/auth';
import { getFunctionalModuleAccess } from '@/lib/authorization';
import handler from '@/pages/api/projects/switch';

jest.mock('@/lib/auth', () => ({
  getSessionFromRequest: jest.fn(),
  setSessionCookie: jest.fn(),
}));
jest.mock('@/lib/projects', () => ({
  canAccessProject: jest.fn(),
}));
jest.mock('@/lib/authorization', () => ({
  getFunctionalModuleAccess: jest.fn(),
}));

const mockedGetSessionFromRequest = getSessionFromRequest as jest.Mock;
const mockedCanAccessProject = canAccessProject as jest.Mock;
const mockedSetSessionCookie = setSessionCookie as jest.Mock;
const mockedGetFunctionalModuleAccess = getFunctionalModuleAccess as jest.Mock;

const createResponse = () => {
  const response: any = {
    statusCode: 200,
    headers: {} as Record<string, any>,
    body: undefined,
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

describe('project switch API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetSessionFromRequest.mockReturnValue({
      userId: 'user-a',
      email: 'user-a@example.com',
      displayName: 'User A',
      roles: ['analyst'],
      workspaceId: 'default',
      currentProjectId: 1,
    });
    mockedCanAccessProject.mockResolvedValue(true);
    mockedGetFunctionalModuleAccess.mockResolvedValue({
      modules: ['ask'],
      source: 'project_permission',
    });
  });

  test('switches only the user session and leaves project runtime recycling to idle timeout', async () => {
    const req: any = {
      method: 'POST',
      body: { projectId: 2 },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockedSetSessionCookie).toHaveBeenCalledWith(
      res,
      expect.objectContaining({ currentProjectId: 2 }),
    );
    expect(res.body.runtimeRecycle).toMatchObject({
      attempted: false,
      skipped: true,
    });
    expect(mockedGetFunctionalModuleAccess).toHaveBeenCalledWith({
      projectId: 2,
      email: 'user-a@example.com',
      roles: ['analyst'],
    });
    expect(res.body.permissions).toEqual({
      modules: ['ask'],
      source: 'project_permission',
    });
  });
});
