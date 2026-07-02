import type { NextApiRequest, NextApiResponse } from 'next';
import { getConfig } from '@/apollo/server/config';
import {
  buildAppContextPayload,
  buildPublicConfigPayload,
} from '@/lib/appContext';
import { getSessionFromRequest, setSessionCookie } from '@/lib/auth';
import { getFunctionalModuleAccess } from '@/lib/authorization';
import { withApiRequestContext } from '@/lib/apiRequestContext';
import { getDefaultProjectId, listAccessibleProjects } from '@/lib/projects';

async function handler(req: NextApiRequest, res: NextApiResponse) {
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

  const [projects, currentProjectId] = await Promise.all([
    listAccessibleProjects(user),
    getDefaultProjectId(user),
  ]);
  const nextUser = { ...user, currentProjectId };
  if (currentProjectId && currentProjectId !== user.currentProjectId) {
    setSessionCookie(res, nextUser);
  }

  const permissions = await getFunctionalModuleAccess({
    projectId: currentProjectId,
    email: user.email,
    roles: user.roles || [],
  });

  res.status(200).json(
    buildAppContextPayload({
      user: nextUser,
      currentProjectId,
      permissions,
      projects,
      config: buildPublicConfigPayload(getConfig()),
    }),
  );
}

export default withApiRequestContext(handler);
