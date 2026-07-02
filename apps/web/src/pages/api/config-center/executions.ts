import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import {
  listAskExecutions,
  summarizeAskExecutions,
} from '@/server/askExecution';

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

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
  const limit = Number(req.query.limit) || 20;
  const defaultProjectId = await getDefaultProjectId(user);
  const projectId =
    scope === 'system'
      ? undefined
      : Number(req.query.projectId) || defaultProjectId;

  if (projectId && !(await canAccessProject(user, projectId))) {
    res.status(403).json({ error: '无权访问当前项目' });
    return;
  }
  if (
    !(await canAccessFunctionalModule({
      projectId: projectId || defaultProjectId,
      email: user.email,
      roles: user.roles || [],
      module: 'settings',
    }))
  ) {
    res.status(403).json({ error: '无权查看执行追踪' });
    return;
  }

  const items = await listAskExecutions({
    knex: components.knex,
    projectId,
    limit,
  });
  const executionIds = items.map((item) => item.id);
  const toolLogs = executionIds.length
    ? await components
        .knex('tool_execution_log')
        .whereIn('execution_id', executionIds)
        .orderBy('created_at', 'desc')
    : [];
  const artifactCount = await components
    .knex('artifact')
    .modify((query) => {
      if (projectId) query.where({ project_id: projectId });
    })
    .count('id as count')
    .first();
  res.status(200).json({
    items,
    toolLogs: toolLogs.map((item: any) => ({
      id: item.id,
      executionId: item.execution_id,
      projectId: item.project_id,
      userId: item.user_id,
      userEmail: item.user_email,
      toolId: item.tool_id,
      toolName: item.tool_name,
      providerId: item.provider_id,
      providerVersion: item.provider_version,
      status: item.status,
      latencyMs: item.latency_ms,
      argumentsSummary: parseJson(item.arguments_summary),
      governance: parseJson(item.arguments_summary)?._governance || null,
      outputArtifactIds: parseJson(item.output_artifact_ids) || [],
      error: parseJson(item.error),
      createdAt: item.created_at,
    })),
    summary: {
      ...summarizeAskExecutions(items),
      toolLogCount: toolLogs.length,
      artifactCount: Number(artifactCount?.count || 0),
    },
  });
}
