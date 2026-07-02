import { assertFunctionalModuleAccess } from '@/lib/authorization';
import { canAccessProject } from '@/lib/projects';
import {
  assertMcpProjectModuleAccess,
  toSessionUserFromMcpContext,
} from './mcpAuthorization';

jest.mock('@/lib/authorization', () => ({
  assertFunctionalModuleAccess: jest.fn(),
}));

jest.mock('@/lib/projects', () => ({
  canAccessProject: jest.fn(),
}));

const mockedAssertFunctionalModuleAccess =
  assertFunctionalModuleAccess as jest.Mock;
const mockedCanAccessProject = canAccessProject as jest.Mock;

describe('MCP authorization', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('builds a session user from forwarded MCP headers', () => {
    expect(
      toSessionUserFromMcpContext({
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      }),
    ).toMatchObject({
      userId: 'u1',
      email: 'analyst@example.com',
      roles: ['analyst'],
      workspaceId: 'default',
    });
  });

  test('rejects calls without user context', async () => {
    await expect(
      assertMcpProjectModuleAccess({ projectId: 23 }),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'MCP 工具调用缺少用户上下文，已拒绝执行',
    });
  });

  test('checks both project access and functional module access', async () => {
    mockedCanAccessProject.mockResolvedValue(true);
    mockedAssertFunctionalModuleAccess.mockResolvedValue(undefined);

    await assertMcpProjectModuleAccess({
      projectId: 23,
      module: 'ask',
      userContext: {
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
    });

    expect(mockedCanAccessProject).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'analyst@example.com',
        roles: ['analyst'],
      }),
      23,
    );
    expect(mockedAssertFunctionalModuleAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 23,
        email: 'analyst@example.com',
        roles: ['analyst'],
        module: 'ask',
      }),
    );
  });

  test('rejects project access before checking module access', async () => {
    mockedCanAccessProject.mockResolvedValue(false);

    await expect(
      assertMcpProjectModuleAccess({
        projectId: 23,
        userContext: { email: 'viewer@example.com', roles: ['viewer'] },
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: '当前用户无权访问该项目 MCP 工具',
    });
    expect(mockedAssertFunctionalModuleAccess).not.toHaveBeenCalled();
  });
});
