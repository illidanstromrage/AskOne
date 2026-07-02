import { signMcpContextToken, verifyMcpContextToken } from './mcpContextToken';

describe('MCP context token', () => {
  test('signs and verifies project scoped MCP context', () => {
    const token = signMcpContextToken(
      {
        projectId: 23,
        sessionId: 'apx_1',
        userId: 'u1',
        userEmail: 'analyst@example.com',
        userRoles: ['analyst'],
        allowedServerKeys: ['project-23-finance'],
        allowedTools: ['finance.research'],
        ttlMs: 60000,
      },
      'test-secret',
    );

    expect(verifyMcpContextToken(token, 'test-secret')).toMatchObject({
      projectId: 23,
      sessionId: 'apx_1',
      userId: 'u1',
      userEmail: 'analyst@example.com',
      userRoles: ['analyst'],
      allowedServerKeys: ['project-23-finance'],
      allowedTools: ['finance.research'],
    });
  });

  test('rejects tampered tokens', () => {
    const token = signMcpContextToken(
      {
        projectId: 23,
        allowedServerKeys: ['project-23-finance'],
        allowedTools: ['finance.research'],
        ttlMs: 60000,
      },
      'test-secret',
    );
    const tampered = token.replace(/.$/, token.endsWith('a') ? 'b' : 'a');

    expect(() => verifyMcpContextToken(tampered, 'test-secret')).toThrow(
      'MCP context token signature invalid',
    );
  });

  test('rejects expired tokens', () => {
    const token = signMcpContextToken(
      {
        projectId: 23,
        allowedServerKeys: ['project-23-finance'],
        allowedTools: ['finance.research'],
        ttlMs: -1000,
      },
      'test-secret',
    );

    expect(() => verifyMcpContextToken(token, 'test-secret')).toThrow(
      'MCP context token expired',
    );
  });
});
