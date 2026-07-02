import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { summarizeDataAccessPolicyReadiness } from '@/lib/dataAccessPolicy';
import { getPlatformConfigValue } from '@/lib/platformConfig';
import { canAccessFunctionalModule } from '@/lib/authorization';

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
    const projectId =
      Number(req.query.projectId) || (await getDefaultProjectId(user));
    if (!projectId || !(await canAccessProject(user, projectId))) {
      res.status(403).json({ error: '无权访问当前项目' });
      return;
    }
    if (
      !(await canAccessFunctionalModule({
        projectId,
        email: user.email,
        roles: user.roles || [],
        module: 'settings',
      }))
    ) {
      res.status(403).json({ error: '无权查看数据权限验收' });
      return;
    }

    const [permissionConfig, userConfig, models] = await Promise.all([
      getPlatformConfigValue('permission', 'default').catch(() => ({})),
      getPlatformConfigValue('user', 'default').catch(() => ({})),
      components.modelRepository
        .findAllBy({ projectId })
        .catch(() => [] as any[]),
    ]);
    const members = Array.isArray((userConfig as any).members)
      ? (userConfig as any).members
      : [];

    res.status(200).json(
      summarizeDataAccessPolicyReadiness(permissionConfig, {
        projectId,
        modelCount: models.length,
        memberCount: members.length,
        sampleUserContext: {
          userId: user.userId,
          email: user.email,
          roles: user.roles || [],
          workspaceId: user.workspaceId,
        },
      }),
    );
  } catch (error: any) {
    res.status(502).json({ error: error.message || '数据权限验收失败' });
  }
}
