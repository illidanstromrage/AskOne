import {
  assertCurrentThreadAccess,
  canManageProjectSettings,
  getFunctionalModuleAccess,
  getAuthorizedModelKeys,
  isModelVisible,
} from './authorization';
import { getPlatformConfigValue } from '@/lib/platformConfig';
import { withRequestContext } from '@/lib/requestContext';

jest.mock('@/common', () => ({
  components: {
    projectRepository: {
      findAll: jest
        .fn()
        .mockResolvedValue([{ id: 23, displayName: '项目 23' }]),
    },
  },
}));
jest.mock('@/lib/platformConfig', () => ({
  getPlatformConfigValue: jest.fn(),
}));

const mockedGetPlatformConfigValue = getPlatformConfigValue as jest.Mock;

describe('functional module authorization', () => {
  beforeEach(() => {
    mockedGetPlatformConfigValue.mockReset();
  });

  test('admin can access every functional module', async () => {
    const access = await getFunctionalModuleAccess({
      projectId: 23,
      email: 'admin@example.com',
      roles: ['admin'],
    });

    expect(access.modules).toEqual(
      expect.arrayContaining([
        'dashboard',
        'ask',
        'modeling',
        'knowledge',
        'runtime',
        'api-management',
        'settings',
      ]),
    );
    expect(access.source).toBe('system_admin');
  });

  test('project permissions narrow role defaults and global modules', async () => {
    mockedGetPlatformConfigValue.mockImplementation((namespace, key) => {
      if (namespace === 'permission' && key === 'default') {
        return Promise.resolve({
          functionalModules: ['ask', 'settings', 'runtime'],
        });
      }
      if (namespace === 'user' && key === 'default') {
        return Promise.resolve({
          members: [
            {
              email: 'owner@example.com',
              roles: ['project_admin'],
              projectPermissions: [
                {
                  projectId: 23,
                  functionalModules: ['settings', 'runtime', 'modeling'],
                },
              ],
            },
          ],
        });
      }
      return Promise.resolve({});
    });

    const access = await getFunctionalModuleAccess({
      projectId: 23,
      email: 'owner@example.com',
      roles: ['project_admin'],
    });

    expect(access.modules.sort()).toEqual(['runtime', 'settings']);
    expect(access.source).toBe('project_permission');
  });

  test('project permissions can be matched by username instead of email', async () => {
    mockedGetPlatformConfigValue.mockImplementation((namespace, key) => {
      if (namespace === 'permission' && key === 'default') {
        return Promise.resolve({});
      }
      if (namespace === 'user' && key === 'default') {
        return Promise.resolve({
          members: [
            {
              username: 'u0001',
              roles: ['project_admin'],
              projectPermissions: [
                {
                  projectId: 23,
                  functionalModules: ['settings'],
                },
              ],
            },
          ],
        });
      }
      return Promise.resolve({});
    });

    await expect(
      canManageProjectSettings({
        projectId: 23,
        email: 'u0001',
        roles: ['project_admin'],
      }),
    ).resolves.toBe(true);
  });

  test('project settings management also requires the settings module', async () => {
    mockedGetPlatformConfigValue.mockImplementation((namespace, key) => {
      if (namespace === 'permission' && key === 'default') {
        return Promise.resolve({});
      }
      if (namespace === 'user' && key === 'default') {
        return Promise.resolve({
          members: [
            {
              email: 'owner@example.com',
              roles: ['project_admin'],
              projectPermissions: [
                {
                  projectId: 23,
                  functionalModules: ['runtime'],
                },
              ],
            },
          ],
        });
      }
      return Promise.resolve({});
    });

    await expect(
      canManageProjectSettings({
        projectId: 23,
        email: 'owner@example.com',
        roles: ['project_admin'],
      }),
    ).resolves.toBe(false);
  });

  test('empty authorized model set hides all models', () => {
    expect(
      isModelVisible(
        { id: 1, referenceName: 'orders', displayName: 'Orders' },
        new Set(),
      ),
    ).toBe(false);
    expect(
      isModelVisible(
        { id: 1, referenceName: 'orders', displayName: 'Orders' },
        null,
      ),
    ).toBe(true);
  });

  test('project model scope narrows project admin model visibility', async () => {
    mockedGetPlatformConfigValue.mockImplementation((namespace, key) => {
      if (namespace === 'project' && key === '23') {
        return Promise.resolve({ allowedModelIds: ['orders', 'customers'] });
      }
      if (namespace === 'permission' && key === 'default') {
        return Promise.resolve({ defaultModelIds: ['orders', 'customers'] });
      }
      if (namespace === 'user' && key === 'default') {
        return Promise.resolve({
          members: [
            {
              email: 'owner@example.com',
              roles: ['project_admin'],
              projectPermissions: [
                {
                  projectId: 23,
                  functionalModules: ['settings', 'modeling'],
                  modelIds: ['orders'],
                },
              ],
            },
          ],
        });
      }
      return Promise.resolve({});
    });

    const keys = await getAuthorizedModelKeys({
      projectId: 23,
      email: 'owner@example.com',
      roles: ['project_admin'],
    });

    expect(keys).toEqual(new Set(['orders']));
    expect(isModelVisible({ id: 1, referenceName: 'orders' }, keys)).toBe(true);
    expect(isModelVisible({ id: 2, referenceName: 'customers' }, keys)).toBe(
      false,
    );
  });

  test('analyst with empty allowlist cannot see models', async () => {
    mockedGetPlatformConfigValue.mockImplementation((namespace, key) => {
      if (namespace === 'project' && key === '23') {
        return Promise.resolve({});
      }
      if (namespace === 'permission' && key === 'default') {
        return Promise.resolve({
          modelAuthorizationMode: 'allowlist',
          defaultModelIds: [],
        });
      }
      if (namespace === 'user' && key === 'default') {
        return Promise.resolve({
          members: [{ email: 'analyst@example.com', roles: ['analyst'] }],
        });
      }
      return Promise.resolve({});
    });

    const keys = await getAuthorizedModelKeys({
      projectId: 23,
      email: 'analyst@example.com',
      roles: ['analyst'],
    });

    expect(keys).toEqual(new Set());
    expect(isModelVisible({ id: 1, referenceName: 'orders' }, keys)).toBe(
      false,
    );
  });

  test('thread access is scoped to the owner user email', async () => {
    mockedGetPlatformConfigValue.mockImplementation((namespace, key) => {
      if (namespace === 'user' && key === 'default') {
        return Promise.resolve({
          members: [
            {
              email: 'owner@example.com',
              roles: ['analyst'],
              projectIds: [23],
            },
            {
              email: 'other@example.com',
              roles: ['analyst'],
              projectIds: [23],
            },
          ],
        });
      }
      return Promise.resolve({});
    });

    await expect(
      withRequestContext(
        {
          currentProjectId: 23,
          email: 'owner@example.com',
          roles: ['analyst'],
        },
        () =>
          assertCurrentThreadAccess({
            projectId: 23,
            ownerUserEmail: 'owner@example.com',
          }),
      ),
    ).resolves.toBeUndefined();

    await expect(
      withRequestContext(
        {
          currentProjectId: 23,
          email: 'other@example.com',
          roles: ['analyst'],
        },
        () =>
          assertCurrentThreadAccess({
            projectId: 23,
            ownerUserEmail: 'owner@example.com',
          }),
      ),
    ).rejects.toThrow('无权访问该问数会话');
  });
});
