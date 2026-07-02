import { buildAppContextPayload, buildPublicConfigPayload } from './appContext';

describe('app context payload', () => {
  test('contains config user projects and permissions', () => {
    const payload = buildAppContextPayload({
      user: {
        userId: 'u1',
        email: 'a@example.com',
        roles: ['admin'],
        workspaceId: 'default',
        displayName: 'A',
      },
      currentProjectId: 1,
      projects: [{ id: 1, displayName: 'Demo', type: 'duckdb' }],
      permissions: { modules: ['ask', 'settings'], source: 'system_admin' },
      config: buildPublicConfigPayload({
        telemetryEnabled: false,
        posthogApiKey: 'ph_key',
        posthogHost: 'https://posthog.example',
        userUUID: 'uuid-1',
      }),
    });

    expect(payload.currentProjectId).toBe(1);
    expect(payload.permissions.modules).toContain('settings');
    expect(payload.projects[0]).toMatchObject({
      id: 1,
      displayName: 'Demo',
      type: 'duckdb',
    });
    expect(payload.config.telemetryKey).toBe(
      Buffer.from('ph_key').toString('base64'),
    );
  });
});
