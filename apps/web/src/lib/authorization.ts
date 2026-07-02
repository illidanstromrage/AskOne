import { components } from '@/common';
import type { SessionUser } from '@/lib/auth';
import {
  ALL_FUNCTIONAL_MODULES,
  FunctionalModule,
  getRoleDefaultFunctionalModules,
  normalizeFunctionalModules,
} from '@/lib/functionalModules';
import { getPlatformConfigValue } from '@/lib/platformConfig';
import { getRequestContext } from '@/lib/requestContext';

type MemberConfig = {
  username?: string;
  email?: string;
  roles?: string[];
  projectIds?: Array<string | number>;
  modelIds?: Array<string | number>;
  projectPermissions?: Array<{
    projectId: string | number;
    functionalModules?: string[];
    modelIds?: Array<string | number>;
    llmProfile?: string;
  }>;
};

type PermissionConfig = {
  defaultModelIds?: Array<string | number>;
  functionalModules?: string[];
};

export function canManageModels(roles: string[] = []) {
  return (
    roles.includes('admin') ||
    roles.includes('project_admin') ||
    roles.includes('modeler')
  );
}

export function canManageSystemSettings(roles: string[] = []) {
  return roles.includes('admin');
}

export async function canManageProjectSettings(input: {
  projectId: number;
  email?: string;
  roles?: string[];
}) {
  if (canManageSystemSettings(input.roles)) return true;
  if (!input.roles?.includes('project_admin')) return false;
  const memberConfig = await getMemberConfig(input.email).catch(() => null);
  if (!memberConfig) return false;
  const projectIds = new Set(
    (memberConfig.projectIds || []).map((projectId) => Number(projectId)),
  );
  (memberConfig.projectPermissions || []).forEach((permission) => {
    if (permission.projectId !== undefined && permission.projectId !== null) {
      projectIds.add(Number(permission.projectId));
    }
  });
  if (!projectIds.has(Number(input.projectId))) return false;
  return canAccessFunctionalModule({
    projectId: Number(input.projectId),
    email: input.email,
    roles: input.roles,
    module: 'settings',
  });
}

export async function getFunctionalModuleAccess(input: {
  projectId?: number;
  email?: string;
  roles?: string[];
}) {
  const roles = input.roles || [];
  if (canManageSystemSettings(roles)) {
    return {
      modules: [...ALL_FUNCTIONAL_MODULES],
      source: 'system_admin',
    };
  }

  const [permissionConfig, memberConfig] = await Promise.all([
    getPlatformConfigValue('permission', 'default').catch(() => ({})),
    getMemberConfig(input.email).catch(() => null),
  ]);

  const roleModules = getRoleDefaultFunctionalModules(roles);
  const globalModules = normalizeFunctionalModules(
    (permissionConfig as PermissionConfig).functionalModules,
  );
  const projectPermission = memberConfig?.projectPermissions?.find(
    (permission) => Number(permission.projectId) === Number(input.projectId),
  );
  const projectModules = normalizeFunctionalModules(
    projectPermission?.functionalModules,
  );

  let modules = roleModules;
  if (globalModules.length) {
    modules = intersectModules(modules, globalModules);
  }
  if (projectModules.length) {
    modules = intersectModules(modules, projectModules);
  }

  return {
    modules,
    source: projectModules.length
      ? 'project_permission'
      : globalModules.length
        ? 'global_permission'
        : 'role_default',
  };
}

export async function canAccessFunctionalModule(input: {
  projectId?: number;
  email?: string;
  roles?: string[];
  module: FunctionalModule;
}) {
  if (canManageSystemSettings(input.roles || [])) return true;
  const access = await getFunctionalModuleAccess(input);
  return access.modules.includes(input.module);
}

export async function assertFunctionalModuleAccess(input: {
  projectId?: number;
  email?: string;
  roles?: string[];
  module: FunctionalModule;
  message?: string;
}) {
  const access = await canAccessFunctionalModule(input);
  if (!access) {
    const error = new Error(
      input.message || '当前角色无权访问该功能模块',
    ) as Error & { statusCode?: number };
    error.statusCode = 403;
    throw error;
  }
}

export async function assertCurrentFunctionalModuleAccess(
  module: FunctionalModule,
) {
  const context = getRequestContext();
  await assertFunctionalModuleAccess({
    projectId: context.currentProjectId,
    email: context.email,
    roles: context.roles,
    module,
    message: '当前角色无权访问该功能模块',
  });
}

export async function getProjectConfig(projectId: number) {
  return getPlatformConfigValue('project', String(projectId));
}

export async function getMemberConfig(
  email?: string,
): Promise<MemberConfig | null> {
  const username = String(email || '').trim();
  if (!username) return null;
  const userConfig: any = await getPlatformConfigValue('user', 'default', {
    cache: false,
  }).catch(() => ({}));
  const members = Array.isArray(userConfig.members) ? userConfig.members : [];
  return (
    members.find(
      (member: MemberConfig) =>
        String(member.username || '').trim() === username ||
        String(member.email || '').trim() === username,
    ) || null
  );
}

export async function getAuthorizedModelKeys(input: {
  projectId: number;
  email?: string;
  roles?: string[];
}) {
  const [projectConfig, permissionConfig, memberConfig] = await Promise.all([
    getProjectConfig(input.projectId).catch(() => ({}) as any),
    getPlatformConfigValue('permission', 'default').catch(() => ({})),
    getMemberConfig(input.email).catch(() => null),
  ]);

  const projectPermission = memberConfig?.projectPermissions?.find(
    (permission) => Number(permission.projectId) === input.projectId,
  );
  const projectScopedKeys = collectKeys(projectPermission?.modelIds);
  if (
    !canManageSystemSettings(input.roles || []) &&
    projectScopedKeys.size > 0
  ) {
    return projectScopedKeys;
  }

  const memberScopedKeys = collectKeys(memberConfig?.modelIds);
  if (!canManageSystemSettings(input.roles || []) && memberScopedKeys.size) {
    return memberScopedKeys;
  }

  if (canManageModels(input.roles)) return null;

  const keys = new Set<string>();
  addKeys(keys, (projectConfig as any).allowedModelIds);
  addKeys(keys, (permissionConfig as PermissionConfig).defaultModelIds);
  addKeys(keys, projectPermission?.modelIds);

  return keys;
}

export async function getCurrentAuthorizedModelKeys(projectId: number) {
  const context = getRequestContext();
  return getAuthorizedModelKeys({
    projectId,
    email: context.email,
    roles: context.roles,
  });
}

export function isModelVisible(
  model: { id?: number; referenceName?: string; displayName?: string },
  authorizedKeys: Set<string> | null,
) {
  if (!authorizedKeys) return true;
  if (authorizedKeys.size === 0) return false;
  return [model.id, model.referenceName, model.displayName]
    .filter((value) => value !== undefined && value !== null)
    .some((value) => authorizedKeys.has(String(value)));
}

export async function assertCurrentProjectAccess(projectId: number) {
  const context = getRequestContext();
  if (
    context.currentProjectId !== undefined &&
    Number(context.currentProjectId) !== Number(projectId)
  ) {
    throw new Error('该会话属于其他项目，请切换回对应项目或新建问数。');
  }
  const user = {
    userId: context.userId || '',
    username: context.email || '',
    email: context.email || '',
    displayName: context.email || '',
    roles: context.roles || [],
    workspaceId: 'default',
    currentProjectId: projectId,
  } as SessionUser;
  const { canAccessProject } = await import('@/lib/projects');
  if (!(await canAccessProject(user, projectId))) {
    throw new Error('无权访问当前项目');
  }
}

export async function assertCurrentThreadAccess(thread: {
  projectId: number;
  ownerUserEmail?: string | null;
}) {
  await assertCurrentProjectAccess(thread.projectId);
  const context = getRequestContext();
  const ownerEmail = String(thread.ownerUserEmail || '').trim();
  if (!ownerEmail || canManageSystemSettings(context.roles || [])) return;
  if (String(context.email || '').trim() === ownerEmail) return;

  const error = new Error('无权访问该问数会话') as Error & {
    statusCode?: number;
  };
  error.statusCode = 403;
  throw error;
}

export async function getProjectDatasourceBindings() {
  const response = await components.projectRepository.findAll({ order: 'id' });
  return response.map((project) => ({
    projectId: project.id,
    projectName: project.displayName,
    datasourceType: project.type,
    catalog: project.catalog,
    schema: project.schema,
  }));
}

function addKeys(target: Set<string>, values?: Array<string | number>) {
  if (!Array.isArray(values)) return;
  values.forEach((value) => {
    if (value !== undefined && value !== null && String(value).trim()) {
      target.add(String(value));
    }
  });
}

function collectKeys(values?: Array<string | number>) {
  const keys = new Set<string>();
  addKeys(keys, values);
  return keys;
}

function intersectModules(left: FunctionalModule[], right: FunctionalModule[]) {
  const allowed = new Set(right);
  return left.filter((module) => allowed.has(module));
}
