import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import {
  canAccessFunctionalModule,
  canManageSystemSettings,
} from '@/lib/authorization';
import {
  canAccessProject,
  getDefaultProjectId,
  listAccessibleProjects,
} from '@/lib/projects';
import {
  loadAskOneUsageAnalytics,
  resolveUsageAnalyticsRange,
} from '@/server/apiManagement/usageAnalytics';

const toRangeResponse = (
  range: ReturnType<typeof resolveUsageAnalyticsRange>,
) => ({
  key: range.key,
  label: range.label,
  startDate: range.startDate?.toISOString(),
  endDate: range.endDate?.toISOString(),
});

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const range = resolveUsageAnalyticsRange(String(req.query.range || '30d'));
    const requestedScope = String(req.query.scope || 'system');
    const isAdmin = canManageSystemSettings(user.roles || []);
    const canViewApiManagement = (projectId?: number) =>
      canAccessFunctionalModule({
        projectId,
        email: user.email,
        roles: user.roles || [],
        module: 'api-management',
      });

    let scope = 'project';
    let projectIds: number[] | undefined;
    let projectId: number | undefined;
    if (requestedScope === 'system') {
      if (isAdmin) {
        scope = 'system';
        projectIds = undefined;
      } else {
        scope = 'accessible_projects';
        const projects = await listAccessibleProjects(user);
        projectIds = [];
        for (const project of projects) {
          const accessibleProjectId = Number(project.id);
          if (
            Number.isFinite(accessibleProjectId) &&
            (await canViewApiManagement(accessibleProjectId))
          ) {
            projectIds.push(accessibleProjectId);
          }
        }
        if (!projectIds.length) {
          res.status(403).json({ error: '无权查看 API 管理统计' });
          return;
        }
      }
    } else {
      const defaultProjectId = await getDefaultProjectId(user);
      projectId = Number(req.query.projectId) || defaultProjectId;
      if (!projectId || !(await canAccessProject(user, projectId))) {
        res.status(403).json({ error: '无权访问当前项目' });
        return;
      }
      if (!(await canViewApiManagement(projectId))) {
        res.status(403).json({ error: '无权查看当前项目 API 管理统计' });
        return;
      }
      projectIds = [projectId];
    }

    const analytics = await loadAskOneUsageAnalytics({
      knex: components.knex,
      projectIds,
      range,
    });

    res.status(200).json({
      ...analytics,
      meta: {
        scope,
        projectId,
        projectIds,
        range: toRangeResponse(range),
      },
    });
  } catch (error: any) {
    res.status(error?.statusCode || 500).json({
      error: error?.message || '读取 API 管理统计失败',
    });
  }
}
