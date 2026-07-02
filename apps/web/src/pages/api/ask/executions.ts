import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { reconcileStaleFastAskExecutions } from '@/server/askExecution';

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const fromDb = (row: any) => ({
  id: row.id,
  projectId: row.project_id,
  executorType: row.executor_type,
  status: row.status,
  traceId: row.trace_id,
  threadId: row.thread_id,
  threadResponseId: row.thread_response_id,
  inputContext: parseJson(row.input_context),
  outputArtifacts: parseJson(row.output_artifacts),
  error: parseJson(row.error),
  latencyMs: row.latency_ms,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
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

  const projectId =
    Number(req.query.projectId) || (await getDefaultProjectId(user));
  if (!(await canAccessProject(user, projectId))) {
    res.status(403).json({ error: '无权访问当前项目' });
    return;
  }

  const threadId = Number(req.query.threadId || 0);
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
  await reconcileStaleFastAskExecutions({
    knex: components.knex,
    projectId,
    threadId: threadId || undefined,
    limit: 100,
  });

  let query = components
    .knex('ask_execution')
    .where({ project_id: projectId, executor_type: 'FAST_ASK' })
    .orderBy('created_at', 'desc')
    .limit(limit);
  if (threadId) query = query.where({ thread_id: threadId });

  const rows = await query;
  res.status(200).json({
    items: rows.map(fromDb),
    latest: rows[0] ? fromDb(rows[0]) : null,
  });
}
