import type { SessionUser } from '@/lib/auth';
import { components } from '@/common';
import { getCachedAccessSnapshot } from '@/lib/accessSnapshot';
import { getMemberConfig, getProjectConfig } from '@/lib/authorization';

async function loadAccessSnapshot(user: SessionUser) {
  const projects = await components.projectRepository.findAll({ order: 'id' });
  const withConfig = async (items: typeof projects) =>
    Promise.all(
      items.map(async (project) => {
        const config: any = await getProjectConfig(project.id).catch(
          () => ({}),
        );
        return {
          ...project,
          datasourceId: config.datasourceId || config.datasourceKey || null,
          llmProfile: config.llmProfile || 'default_generation',
          allowedModelIds: config.allowedModelIds || [],
        };
      }),
    );

  if (user.roles.includes('admin')) {
    return { projects: await withConfig(projects), memberConfig: null };
  }

  const matchedMember = await getMemberConfig(user.email).catch(() => null);
  if (matchedMember) {
    const memberProjectIds = new Set<number>(
      (matchedMember.projectIds || []).map((id: string | number) => Number(id)),
    );
    (matchedMember.projectPermissions || []).forEach((permission: any) => {
      if (permission.projectId !== undefined && permission.projectId !== null) {
        memberProjectIds.add(Number(permission.projectId));
      }
    });
    return {
      projects: await withConfig(
        projects.filter((project) => memberProjectIds.has(project.id)),
      ),
      memberConfig: matchedMember,
    };
  }

  const userConfig = await components
    .knex('platform_config')
    .select('value')
    .where({ namespace: 'user', key: user.email })
    .first();
  const projectIds = new Set<number>(
    (userConfig?.value?.projectIds || []).map((id: string | number) =>
      Number(id),
    ),
  );
  return {
    projects: await withConfig(
      projects.filter((project) => projectIds.has(project.id)),
    ),
    memberConfig: null,
  };
}

export async function listAccessibleProjects(user: SessionUser) {
  const snapshot = await getCachedAccessSnapshot(user, () =>
    loadAccessSnapshot(user),
  );
  return snapshot.projects;
}

export async function canAccessProject(user: SessionUser, projectId: number) {
  const projects = await listAccessibleProjects(user);
  return projects.some((project) => project.id === projectId);
}

export async function getDefaultProjectId(user: SessionUser) {
  const projects = await listAccessibleProjects(user);
  if (
    user.currentProjectId &&
    projects.some((project) => project.id === user.currentProjectId)
  ) {
    return user.currentProjectId;
  }
  return projects[0]?.id;
}
