import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest, setSessionCookie } from '@/lib/auth';
import { clearAccessSnapshotCache } from '@/lib/accessSnapshot';
import { getFunctionalModuleAccess } from '@/lib/authorization';
import { canAccessProject } from '@/lib/projects';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const projectId = Number(req.body?.projectId);
  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'projectId is required' });
    return;
  }
  if (!(await canAccessProject(user, projectId))) {
    res.status(403).json({ error: 'No permission to access this project' });
    return;
  }

  const nextUser = { ...user, currentProjectId: projectId };
  const permissions = await getFunctionalModuleAccess({
    projectId,
    email: user.email,
    roles: user.roles || [],
  });
  setSessionCookie(res, nextUser);
  clearAccessSnapshotCache();
  res.status(200).json({
    user: nextUser,
    permissions,
    runtimeRecycle: {
      attempted: false,
      skipped: true,
      reason:
        '项目级 runtime 为共享资源，切换项目不主动回收，交由 idle timeout 自动释放',
    },
  });
}
