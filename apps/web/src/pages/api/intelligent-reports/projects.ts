import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest } from '@/lib/auth';
import { getDefaultProjectId, listAccessibleProjects } from '@/lib/projects';
import {
  ensureIntelligentReportsDemoProjects,
  INTELLIGENT_REPORTS_DEMO_PROJECT_NAMES,
} from '@/server/intelligentReports/demoProject';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  try {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    const user = getSessionFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    await ensureIntelligentReportsDemoProjects();
    const [items, currentProjectId] = await Promise.all([
      listAccessibleProjects(user),
      getDefaultProjectId(user),
    ]);

    res.status(200).json({
      currentProjectId,
      items: items.map((project) => ({
        id: project.id,
        displayName: project.displayName,
        type: project.type,
        datasourceId: project.datasourceId || null,
        isDemo: INTELLIGENT_REPORTS_DEMO_PROJECT_NAMES.has(project.displayName),
      })),
    });
  } catch (error: any) {
    res.status(error.statusCode || 500).json({
      error: error.message || String(error),
    });
  }
}
