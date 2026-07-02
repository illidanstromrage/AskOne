import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest, setSessionCookie } from '@/lib/auth';
import { getFunctionalModuleAccess } from '@/lib/authorization';
import { getDefaultProjectId, listAccessibleProjects } from '@/lib/projects';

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

  const projects = await listAccessibleProjects(user);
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
    currentProjectId,
    permissions,
    items: projects.map((project) => ({
      id: project.id,
      displayName: project.displayName,
      type: project.type,
      catalog: project.catalog,
      schema: project.schema,
      datasourceId: (project as any).datasourceId,
      llmProfile: (project as any).llmProfile,
      allowedModelIds: (project as any).allowedModelIds,
    })),
  });
}
