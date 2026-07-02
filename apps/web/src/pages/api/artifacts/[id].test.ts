import fs from 'fs';
import handler from './[id]';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject } from '@/lib/projects';
import { getArtifactById, getArtifactPath } from '@/server/artifacts';

jest.mock('fs', () => ({
  __esModule: true,
  default: {
    existsSync: jest.fn(),
    createReadStream: jest.fn(),
  },
}));

jest.mock('@/common', () => ({
  components: {
    knex: {},
  },
}));

jest.mock('@/lib/auth', () => ({
  getSessionFromRequest: jest.fn(),
}));

jest.mock('@/lib/projects', () => ({
  canAccessProject: jest.fn(),
}));

jest.mock('@/server/artifacts', () => ({
  getArtifactById: jest.fn(),
  getArtifactPath: jest.fn(),
}));

const mockGetSessionFromRequest = getSessionFromRequest as jest.Mock;
const mockCanAccessProject = canAccessProject as jest.Mock;
const mockGetArtifactById = getArtifactById as jest.Mock;
const mockGetArtifactPath = getArtifactPath as jest.Mock;
const mockFs = fs as jest.Mocked<typeof fs>;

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

const buildArtifact = (overrides: Record<string, any> = {}) => ({
  id: 'art_1',
  projectId: 23,
  userId: 'owner-1',
  userEmail: 'owner@example.com',
  filename: 'result.csv',
  mimeType: 'text/csv',
  size: 12,
  status: 'READY',
  visibility: 'project',
  ...overrides,
});

describe('artifact download API authorization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanAccessProject.mockResolvedValue(true);
    mockGetArtifactPath.mockReturnValue('/tmp/result.csv');
    mockFs.existsSync.mockReturnValue(true);
    mockFs.createReadStream.mockReturnValue({
      pipe: jest.fn(),
    } as any);
  });

  test('blocks same-project users from downloading user-private artifacts they do not own', async () => {
    mockGetSessionFromRequest.mockReturnValue({
      userId: 'other-1',
      email: 'other@example.com',
      roles: ['analyst'],
    });
    mockGetArtifactById.mockResolvedValue(
      buildArtifact({ visibility: 'user' }),
    );
    const req: any = {
      method: 'GET',
      query: { id: 'art_1' },
      headers: {},
      cookies: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      error: 'No permission to access this artifact',
    });
    expect(mockFs.createReadStream).not.toHaveBeenCalled();
  });

  test('allows the artifact owner to download user-private artifacts', async () => {
    const pipe = jest.fn();
    mockFs.createReadStream.mockReturnValue({ pipe } as any);
    mockGetSessionFromRequest.mockReturnValue({
      userId: 'owner-1',
      email: 'owner@example.com',
      roles: ['analyst'],
    });
    mockGetArtifactById.mockResolvedValue(
      buildArtifact({ visibility: 'user' }),
    );
    const req: any = {
      method: 'GET',
      query: { id: 'art_1' },
      headers: {},
      cookies: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(pipe).toHaveBeenCalledWith(res);
  });

  test('allows admins to download user-private artifacts inside accessible projects', async () => {
    const pipe = jest.fn();
    mockFs.createReadStream.mockReturnValue({ pipe } as any);
    mockGetSessionFromRequest.mockReturnValue({
      userId: 'admin-1',
      email: 'admin@example.com',
      roles: ['admin'],
    });
    mockGetArtifactById.mockResolvedValue(
      buildArtifact({ visibility: 'private' }),
    );
    const req: any = {
      method: 'GET',
      query: { id: 'art_1' },
      headers: {},
      cookies: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(pipe).toHaveBeenCalledWith(res);
  });
});
