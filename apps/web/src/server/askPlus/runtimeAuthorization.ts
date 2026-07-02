type RuntimeUser = {
  email?: string;
  userId?: string;
  roles?: string[];
};

type RuntimeRef = {
  id?: string;
  name?: string;
  composeProject?: string;
  composeService?: string;
  userEmail?: string;
  user_email?: string;
  userId?: string;
  user_id?: string;
  projectId?: string | number | null;
  project_id?: string | number | null;
  runtimeKey?: string;
  goose_runtime_key?: string;
  isDynamic?: boolean;
  kind?: string;
};

const ASK_ONE_RUNTIME_SERVICES = new Set([
  'ask',
  'goose',
  'goose-manager',
  'askone-mcp-server',
]);

export function canAccessAskPlusRuntime(input: {
  user: RuntimeUser;
  runtime?: RuntimeRef | null;
  session?: RuntimeRef | null;
  managedProjectIds?: Array<string | number>;
}) {
  const { user, runtime, session } = input;
  const roles = user.roles || [];
  if (roles.includes('admin')) return true;

  if (isOwnRuntime(user, runtime) || isOwnRuntime(user, session)) {
    return true;
  }

  if (!roles.includes('project_admin')) return false;

  const managedProjectIds = new Set(
    (input.managedProjectIds || []).map((projectId) => Number(projectId)),
  );
  const projectId = normalizeProjectId(runtime) ?? normalizeProjectId(session);
  return projectId !== null && managedProjectIds.has(projectId);
}

export function filterVisibleAskPlusRuntimes<T extends RuntimeRef>(
  items: T[],
  input: {
    user: RuntimeUser;
    sessionsById?: Map<string, RuntimeRef>;
    managedProjectIds?: Array<string | number>;
  },
) {
  return items.filter((item: any) =>
    canAccessAskPlusRuntime({
      user: input.user,
      runtime: item,
      session: input.sessionsById?.get(String(item.sessionId || '')),
      managedProjectIds: input.managedProjectIds,
    }),
  );
}

export function canAccessContainerInventoryItem(input: {
  user: RuntimeUser;
  container?: RuntimeRef | null;
  session?: RuntimeRef | null;
  managedProjectIds?: Array<string | number>;
}) {
  const roles = input.user.roles || [];
  if (roles.includes('admin')) return true;
  if (!input.container?.isDynamic) return false;
  return canAccessAskPlusRuntime({
    user: input.user,
    runtime: input.container,
    session: input.session,
    managedProjectIds: input.managedProjectIds,
  });
}

export function filterVisibleContainerInventoryItems<T extends RuntimeRef>(
  items: T[],
  input: {
    user: RuntimeUser;
    sessionsById?: Map<string, RuntimeRef>;
    managedProjectIds?: Array<string | number>;
  },
) {
  return items.filter((item: any) =>
    canAccessContainerInventoryItem({
      user: input.user,
      container: item,
      session: input.sessionsById?.get(String(item.sessionId || '')),
      managedProjectIds: input.managedProjectIds,
    }),
  );
}

export function isAskOneRuntimeContainerInventoryItem(item: RuntimeRef = {}) {
  if (item.isDynamic || item.runtimeKey || item.goose_runtime_key) return true;

  const composeProject = normalizeString(item.composeProject).toLowerCase();
  const composeService = normalizeString(item.composeService).toLowerCase();
  if (
    composeProject === 'wren-askdata' &&
    ASK_ONE_RUNTIME_SERVICES.has(composeService)
  ) {
    return true;
  }

  const name = normalizeString(item.name || item.id).toLowerCase();
  return (
    /^wren-askdata-(ask|goose|goose-manager|askone-mcp-server)-\d+$/.test(
      name,
    ) || /^askdata-goose-user-/.test(name)
  );
}

export function filterAskOneRuntimeContainerInventoryItems<
  T extends RuntimeRef,
>(items: T[]) {
  return items.filter(isAskOneRuntimeContainerInventoryItem);
}

function isOwnRuntime(user: RuntimeUser, ref?: RuntimeRef | null) {
  if (!ref) return false;
  const email = normalizeString(ref.userEmail || ref.user_email);
  const userId = normalizeString(ref.userId || ref.user_id);
  return Boolean(
    (user.email && email && user.email === email) ||
      (user.userId && userId && user.userId === userId),
  );
}

function normalizeProjectId(ref?: RuntimeRef | null) {
  const value = ref?.projectId ?? ref?.project_id;
  const projectId = Number(value);
  return Number.isFinite(projectId) ? projectId : null;
}

function normalizeString(value: unknown) {
  return String(value || '').trim();
}
