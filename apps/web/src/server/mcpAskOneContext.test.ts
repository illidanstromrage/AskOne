import {
  authorizeAskOneMcpContextToken,
  intersectAllowedAskOneTools,
} from './mcpAskOneContext';
import { signMcpContextToken } from './mcpContextToken';

describe('AskOne MCP context token', () => {
  test('authorizes project scoped internal AskOne MCP context', () => {
    const token = signMcpContextToken(
      {
        projectId: 23,
        sessionId: 'apx_1',
        userId: 'u1',
        userEmail: 'analyst@example.com',
        userRoles: ['analyst'],
        allowedServerKeys: ['askdata-project-23-datasource'],
        allowedTools: ['askdata.metadata', 'askdata.query'],
        ttlMs: 60000,
      },
      'test-secret',
    );

    expect(
      authorizeAskOneMcpContextToken({
        token,
        projectId: 23,
        secret: 'test-secret',
      }),
    ).toMatchObject({
      sessionId: 'apx_1',
      userContext: {
        userId: 'u1',
        email: 'analyst@example.com',
        roles: ['analyst'],
      },
      allowedToolNames: ['askdata.metadata', 'askdata.query'],
    });
  });

  test('authorizes project built-in AskOne server keys', () => {
    const token = signMcpContextToken(
      {
        projectId: 23,
        sessionId: 'apx_builtin',
        userId: 'u1',
        userEmail: 'analyst@example.com',
        userRoles: ['analyst'],
        allowedServerKeys: [
          'askdata-project-23-metadata',
          'askdata-project-23-datasource',
        ],
        allowedTools: ['askdata.metadata', 'askdata.query'],
        ttlMs: 60000,
      },
      'test-secret',
    );

    expect(
      authorizeAskOneMcpContextToken({
        token,
        projectId: 23,
        secret: 'test-secret',
      }),
    ).toMatchObject({
      sessionId: 'apx_builtin',
      allowedToolNames: ['askdata.metadata', 'askdata.query'],
    });
  });

  test('rejects mismatched project tokens', () => {
    const token = signMcpContextToken(
      {
        projectId: 23,
        allowedTools: ['askdata.query'],
        ttlMs: 60000,
      },
      'test-secret',
    );

    expect(() =>
      authorizeAskOneMcpContextToken({
        token,
        projectId: 24,
        secret: 'test-secret',
      }),
    ).toThrow('MCP context token project mismatch');
  });

  test.each([
    {
      name: 'empty server key list',
      allowedServerKeys: [],
    },
    {
      name: 'another project built-in server',
      allowedServerKeys: ['askdata-project-24-datasource'],
    },
    {
      name: 'external project server',
      allowedServerKeys: ['project-23-finance'],
    },
  ])(
    'rejects $name at the internal AskOne MCP boundary',
    ({ allowedServerKeys }) => {
      const token = signMcpContextToken(
        {
          projectId: 23,
          sessionId: 'apx_blocked',
          userId: 'u1',
          userEmail: 'analyst@example.com',
          userRoles: ['analyst'],
          allowedServerKeys,
          allowedTools: ['askdata.query'],
          ttlMs: 60000,
        },
        'test-secret',
      );

      expect(() =>
        authorizeAskOneMcpContextToken({
          token,
          projectId: 23,
          secret: 'test-secret',
        }),
      ).toThrow('MCP context token server not allowed');
    },
  );

  test('intersects requested tools with context token tools', () => {
    expect(
      intersectAllowedAskOneTools({
        requestedToolNames: ['askdata.metadata', 'askdata.query'],
        contextAllowedToolNames: ['askdata.query'],
      }),
    ).toEqual(['askdata.query']);
  });
});
