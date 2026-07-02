import {
  canAccessAskPlusRuntime,
  canAccessContainerInventoryItem,
  filterVisibleContainerInventoryItems,
  filterVisibleAskPlusRuntimes,
  filterAskOneRuntimeContainerInventoryItems,
} from './runtimeAuthorization';

describe('ask plus runtime authorization', () => {
  test('admin can access every runtime', () => {
    expect(
      canAccessAskPlusRuntime({
        user: { email: 'admin@example.com', roles: ['admin'] },
        runtime: { userEmail: 'other@example.com', projectId: 42 },
      }),
    ).toBe(true);
  });

  test('regular user can access only own runtime', () => {
    expect(
      canAccessAskPlusRuntime({
        user: { email: 'analyst@example.com', roles: ['analyst'] },
        runtime: { userEmail: 'analyst@example.com', projectId: 1 },
      }),
    ).toBe(true);
    expect(
      canAccessAskPlusRuntime({
        user: { email: 'analyst@example.com', roles: ['analyst'] },
        runtime: { userEmail: 'other@example.com', projectId: 1 },
      }),
    ).toBe(false);
  });

  test('project admin can access managed project runtimes', () => {
    expect(
      canAccessAskPlusRuntime({
        user: { email: 'owner@example.com', roles: ['project_admin'] },
        runtime: { userEmail: 'other@example.com', projectId: '23' },
        managedProjectIds: [23],
      }),
    ).toBe(true);
    expect(
      canAccessAskPlusRuntime({
        user: { email: 'owner@example.com', roles: ['project_admin'] },
        runtime: { userEmail: 'other@example.com', projectId: '24' },
        managedProjectIds: [23],
      }),
    ).toBe(false);
  });

  test('uses stored session ownership when runtime summary is incomplete', () => {
    expect(
      canAccessAskPlusRuntime({
        user: { email: 'analyst@example.com', roles: ['analyst'] },
        runtime: { projectId: 1 },
        session: { user_email: 'analyst@example.com', project_id: 1 },
      }),
    ).toBe(true);
  });

  test('filters list by ownership and managed projects', () => {
    const sessionsById = new Map([
      ['s2', { user_email: 'member@example.com', project_id: 9 }],
    ]);
    expect(
      filterVisibleAskPlusRuntimes(
        [
          { sessionId: 's1', userEmail: 'member@example.com', projectId: 1 },
          { sessionId: 's2', userEmail: 'other@example.com', projectId: 9 },
          { sessionId: 's3', userEmail: 'other@example.com', projectId: 10 },
        ],
        {
          user: { email: 'member@example.com', roles: ['project_admin'] },
          sessionsById,
          managedProjectIds: [9],
        },
      ).map((item) => item.sessionId),
    ).toEqual(['s1', 's2']);
  });

  test('allows all-container inventory only to admins for non-dynamic containers', () => {
    expect(
      canAccessContainerInventoryItem({
        user: { email: 'admin@example.com', roles: ['admin'] },
        container: { id: 'postgres', kind: 'platform', isDynamic: false },
      }),
    ).toBe(true);
    expect(
      canAccessContainerInventoryItem({
        user: { email: 'owner@example.com', roles: ['project_admin'] },
        container: { id: 'postgres', kind: 'platform', isDynamic: false },
        managedProjectIds: [23],
      }),
    ).toBe(false);
  });

  test('keeps project-scoped visibility for dynamic containers in the all-container inventory', () => {
    expect(
      filterVisibleContainerInventoryItems(
        [
          { id: 'postgres', isDynamic: false, kind: 'platform' },
          {
            id: 'runtime-23',
            isDynamic: true,
            sessionId: 's1',
            projectId: 23,
            userEmail: 'other@example.com',
          },
          {
            id: 'runtime-24',
            isDynamic: true,
            sessionId: 's2',
            projectId: 24,
            userEmail: 'other@example.com',
          },
        ],
        {
          user: { email: 'owner@example.com', roles: ['project_admin'] },
          managedProjectIds: [23],
        },
      ).map((item) => item.id),
    ).toEqual(['runtime-23']);
  });

  test('keeps only intelligent ask runtime containers in the container inventory', () => {
    expect(
      filterAskOneRuntimeContainerInventoryItems([
        { id: 'runtime-23', isDynamic: true, kind: 'dynamic' },
        {
          id: 'ask',
          name: 'wren-askdata-ask-1',
          composeProject: 'wren-askdata',
          composeService: 'ask',
        },
        {
          id: 'goose',
          name: 'wren-askdata-goose-1',
          composeProject: 'wren-askdata',
          composeService: 'goose',
        },
        {
          id: 'manager',
          name: 'wren-askdata-goose-manager-1',
          composeProject: 'wren-askdata',
          composeService: 'goose-manager',
        },
        {
          id: 'mcp',
          name: 'wren-askdata-askone-mcp-server-1',
          composeProject: 'wren-askdata',
          composeService: 'askone-mcp-server',
        },
        {
          id: 'web',
          name: 'wren-askdata-web-1',
          composeProject: 'wren-askdata',
          composeService: 'web',
        },
        {
          id: 'postgres',
          name: 'wren-askdata-postgres-1',
          composeProject: 'wren-askdata',
          composeService: 'postgres',
        },
        {
          id: 'superset',
          name: 'superset_app',
          composeProject: 'superset',
          composeService: 'superset',
        },
      ]).map((item) => item.id),
    ).toEqual(['runtime-23', 'ask', 'goose', 'manager', 'mcp']);
  });
});
