import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest, setSessionCookie } from '@/lib/auth';
import { getFunctionalModuleAccess } from '@/lib/authorization';
import { getDefaultProjectId } from '@/lib/projects';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const currentProjectId = await getDefaultProjectId(user);
  if (currentProjectId && currentProjectId !== user.currentProjectId) {
    setSessionCookie(res, { ...user, currentProjectId });
  }
  const permissions = await getFunctionalModuleAccess({
    projectId: currentProjectId,
    email: user.email,
    roles: user.roles || [],
  });
  res.status(200).json({
    user: { ...user, currentProjectId },
    permissions,
  });
}
