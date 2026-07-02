import axios from 'axios';
import {
  readPlatformConfigValue,
  recordConfigHistory,
} from '@/lib/configHistory';
import handler from '@/pages/api/config-center/[namespace]/[key]';

jest.mock('axios');
jest.mock('@/apollo/server/config', () => ({
  getConfig: () => ({
    wrenMetadataEndpoint: 'http://metadata.local',
    wrenMetadataServiceToken: '',
  }),
}));
jest.mock('@/lib/auth', () => {
  const actual = jest.requireActual('@/lib/auth');
  return {
    ...actual,
    getSessionFromRequest: jest.fn(() => ({
      userId: 'admin',
      email: 'admin@example.com',
      displayName: 'Admin',
      roles: ['admin'],
      workspaceId: 'default',
    })),
  };
});
jest.mock('@/lib/authorization', () => ({
  canManageProjectSettings: jest.fn(),
  canManageSystemSettings: jest.fn(() => true),
}));
jest.mock('@/lib/audit', () => ({
  recordAuditEvent: jest.fn(),
}));
jest.mock('@/lib/configHistory', () => ({
  readPlatformConfigValue: jest.fn(() => Promise.resolve({})),
  recordConfigHistory: jest.fn(() => Promise.resolve(null)),
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedReadPlatformConfigValue = readPlatformConfigValue as jest.Mock;
const mockedRecordConfigHistory = recordConfigHistory as jest.Mock;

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

describe('config center user config API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedReadPlatformConfigValue.mockResolvedValue({});
    mockedAxios.put.mockResolvedValue({
      data: { namespace: 'user', key: 'default', value: {} },
    });
  });

  test('persists member usernames and temporary passwords as hashes when saving user config', async () => {
    const req: any = {
      method: 'PUT',
      query: { namespace: 'user', key: 'default' },
      body: {
        value: {
          adminUsername: 'admin',
          defaultRole: 'analyst',
          allowSelfService: false,
          members: [
            {
              username: 'u0001',
              displayName: 'New User',
              password: 'temporary-password',
              roles: ['analyst'],
              projectIds: ['23'],
              modelIds: ['orders'],
              projectPermissions: [],
            },
          ],
        },
      },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    const savedBody = mockedAxios.put.mock.calls[0][1] as any;
    const savedMember = savedBody.value.members[0];
    expect(savedMember.username).toBe('u0001');
    expect(savedMember.email).toBeUndefined();
    expect(savedMember.password).toBeUndefined();
    expect(savedMember.passwordHash).toEqual(
      expect.stringMatching(/^pbkdf2_sha256\$/),
    );
    expect(savedMember.passwordHash).not.toContain('temporary-password');
    expect(mockedRecordConfigHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        nextValue: expect.objectContaining({
          members: [
            expect.objectContaining({
              username: 'u0001',
              passwordHash: '[REDACTED]',
            }),
          ],
        }),
      }),
    );
  });

  test('preserves existing member password hashes when password is left blank', async () => {
    mockedReadPlatformConfigValue.mockResolvedValue({
      members: [
        {
          username: 'u0001',
          passwordHash: 'pbkdf2_sha256$100000$existing-salt$existing-hash',
        },
      ],
    });
    const req: any = {
      method: 'PUT',
      query: { namespace: 'user', key: 'default' },
      body: {
        value: {
          adminUsername: 'admin',
          defaultRole: 'analyst',
          allowSelfService: false,
          members: [
            {
              username: 'u0001',
              displayName: 'New User',
              password: '',
              roles: ['analyst'],
              projectIds: [23],
              projectPermissions: [],
            },
          ],
        },
      },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    const savedBody = mockedAxios.put.mock.calls[0][1] as any;
    expect(savedBody.value.members[0].passwordHash).toBe(
      'pbkdf2_sha256$100000$existing-salt$existing-hash',
    );
  });
});
