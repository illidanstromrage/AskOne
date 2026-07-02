import handler from '@/pages/api/config-center/capabilities';
import { buildProjectCapabilityView } from './registry';
import { canAccessFunctionalModule } from '@/lib/authorization';

jest.mock('./registry', () => ({
  buildProjectCapabilityView: jest.fn(),
}));

jest.mock('@/lib/auth', () => ({
  getSessionFromRequest: jest.fn(() => ({
    userId: 'admin',
    email: 'admin@example.com',
    displayName: 'Admin',
    roles: ['admin'],
    workspaceId: 'default',
  })),
}));

jest.mock('@/lib/authorization', () => ({
  canAccessFunctionalModule: jest.fn(() => Promise.resolve(true)),
}));

jest.mock('@/lib/projects', () => ({
  getDefaultProjectId: jest.fn(() => Promise.resolve(23)),
}));

const mockedBuildProjectCapabilityView =
  buildProjectCapabilityView as jest.Mock;
const mockedCanAccessFunctionalModule = canAccessFunctionalModule as jest.Mock;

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

describe('config center capabilities API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedBuildProjectCapabilityView.mockResolvedValue({
      projectId: 23,
      mode: 'ask_lite',
      capabilities: [],
      manifest: {
        projectId: 23,
        mode: 'ask_lite',
        allowedToolIds: ['askdata.query'],
        askOneToolIds: ['askdata.query'],
        runtimeToolIds: [],
        gooseSkillIds: ['askone-data-analyst'],
        mcpServerKeys: ['askdata-project-23-datasource'],
        externalMcpServerKeys: [],
        externalToolIds: [],
        resultProductIds: ['askone.result.sql'],
        blockedCapabilityIds: [],
      },
      summary: {
        total: 0,
        loadable: 0,
        blocked: 0,
        notInMode: 0,
        byKind: {
          result_product: 0,
          mcp: 0,
          skill: 0,
          runtime_tool: 0,
        },
      },
    });
  });

  test('returns the current project capability view for a mode', async () => {
    const req: any = {
      method: 'GET',
      query: { mode: 'ask_lite' },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockedBuildProjectCapabilityView).toHaveBeenCalledWith({
      projectId: 23,
      mode: 'ask_lite',
    });
    expect(res.body).toMatchObject({
      projectId: 23,
      mode: 'ask_lite',
      manifest: {
        allowedToolIds: ['askdata.query'],
        resultProductIds: ['askone.result.sql'],
      },
    });
  });

  test('checks access against the requested project id', async () => {
    const req: any = {
      method: 'GET',
      query: { projectId: '99', mode: 'deep_analysis' },
      cookies: {},
      headers: {},
    };
    const res = createResponse();

    await handler(req, res);

    expect(mockedCanAccessFunctionalModule).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 99,
        module: 'settings',
      }),
    );
    expect(mockedBuildProjectCapabilityView).toHaveBeenCalledWith({
      projectId: 99,
      mode: 'deep_analysis',
    });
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
