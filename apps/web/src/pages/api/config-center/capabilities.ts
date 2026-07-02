import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { getDefaultProjectId } from '@/lib/projects';
import { buildProjectCapabilityView } from '@/server/capabilityCenter/registry';

const readQueryText = (value: string | string[] | undefined) =>
  Array.isArray(value) ? String(value[0] || '') : String(value || '');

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

  const defaultProjectId = await getDefaultProjectId(user);
  const projectIdText = readQueryText(req.query.projectId).trim();
  const queryProjectId = Number(projectIdText);
  const projectId =
    projectIdText && Number.isFinite(queryProjectId)
      ? queryProjectId
      : defaultProjectId;
  if (
    !(await canAccessFunctionalModule({
      projectId,
      email: user.email,
      roles: user.roles || [],
      module: 'settings',
    }))
  ) {
    res.status(403).json({ error: '无权访问能力中心' });
    return;
  }

  const mode = readQueryText(req.query.mode) || 'deep_analysis';

  try {
    const view = await buildProjectCapabilityView({ projectId, mode });
    res.status(200).json(view);
  } catch (error: any) {
    res.status(error.statusCode || 500).json({
      error: error.message || '能力中心加载失败',
    });
  }
}
