import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { summarizeAskPlusRuntimeEvents } from '@/server/askPlus/runtimeEvents';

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

  const scope = String(req.query.scope || 'project');
  const projectId =
    scope === 'system'
      ? undefined
      : Number(req.query.projectId) || (await getDefaultProjectId(user));
  if (projectId && !(await canAccessProject(user, projectId))) {
    res.status(403).json({ error: '无权访问当前项目' });
    return;
  }
  const permissionProjectId = projectId || (await getDefaultProjectId(user));
  if (
    !(await canAccessFunctionalModule({
      projectId: permissionProjectId,
      email: user.email,
      roles: user.roles || [],
      module: 'runtime',
    }))
  ) {
    res.status(403).json({ error: '当前角色无权访问容器管理' });
    return;
  }

  const result = await summarizeAskPlusRuntimeEvents({
    knex: components.knex,
    projectId,
    limit: Number(req.query.limit) || 20,
  });
  res.status(200).json(result);
}
