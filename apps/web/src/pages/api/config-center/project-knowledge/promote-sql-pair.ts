import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { validateSql } from '@/apollo/server/utils/apiUtils';
import {
  canAccessFunctionalModule,
  canManageModels,
} from '@/lib/authorization';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject } from '@/lib/projects';
import { withRequestContext } from '@/lib/requestContext';
import { recordAuditEvent } from '@/lib/audit';
import { appendAskExecutionAction } from '@/server/askExecution';
import {
  buildSqlPairCandidatePromotionArtifacts,
  isPromotableSqlPairCandidate,
  parseJson,
  summarizeSqlPairCandidate,
} from '@/server/sqlPairCandidates';
import { serializePostgresJson } from '@/server/postgresSafe';

const formatError = (error: any) =>
  error?.response?.data?.error || error?.message || String(error || '保存失败');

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
  if (!canManageModels(user.roles || [])) {
    res.status(403).json({ error: '当前角色无权维护问数知识库' });
    return;
  }

  const executionId = String(req.body?.executionId || req.body?.id || '');
  if (!executionId) {
    res.status(400).json({ error: 'executionId is required' });
    return;
  }

  const execution = await components
    .knex('ask_execution')
    .where({ id: executionId })
    .first();
  if (!execution) {
    res.status(404).json({ error: '问数执行记录不存在' });
    return;
  }

  const projectId = Number(execution.project_id);
  if (!(await canAccessProject(user, projectId))) {
    res.status(403).json({ error: '无权访问当前项目' });
    return;
  }
  if (
    !(await canAccessFunctionalModule({
      projectId,
      email: user.email,
      roles: user.roles || [],
      module: 'knowledge',
    }))
  ) {
    res.status(403).json({ error: '当前角色无权访问知识管理' });
    return;
  }
  if (!isPromotableSqlPairCandidate(execution)) {
    res.status(409).json({ error: '当前问数执行不满足问题与 SQL 沉淀条件' });
    return;
  }

  const candidate = summarizeSqlPairCandidate(execution);
  if (candidate.sql.length > 10000) {
    res.status(400).json({ error: 'SQL is too long' });
    return;
  }
  if (candidate.question.length > 1000) {
    res.status(400).json({ error: 'Question is too long' });
    return;
  }

  try {
    const project = await components.projectService.getProjectById(projectId);
    if (!project) {
      res.status(404).json({ error: '项目不存在' });
      return;
    }
    const existing = await components.sqlPairRepository.findOneBy({
      projectId,
      question: candidate.question,
      sql: candidate.sql,
    });
    const item =
      existing ||
      (await withRequestContext(
        {
          currentProjectId: projectId,
          userId: user.userId,
          email: user.email,
          roles: user.roles,
        },
        async () => {
          await validateSql(
            candidate.sql,
            project,
            components.deployService,
            components.queryService,
          );
          return components.sqlPairService.createSqlPair(projectId, {
            sql: candidate.sql,
            question: candidate.question,
          });
        },
      ));

    const outputArtifacts = parseJson(execution.output_artifacts);
    await components
      .knex('ask_execution')
      .where({ id: executionId })
      .update({
        output_artifacts: serializePostgresJson(
          buildSqlPairCandidatePromotionArtifacts({
            outputArtifacts,
            sqlPairId: item.id,
            userEmail: user.email,
          }),
        ),
        updated_at: components.knex.fn.now(),
      });
    await appendAskExecutionAction(components.knex, {
      executionId,
      projectId,
      action: existing ? 'link_existing_sql_pair' : 'promote_sql_pair',
      status: 'success',
      actorId: user.userId,
      actorEmail: user.email,
      resourceType: 'sql_pair',
      resourceId: item.id,
      metadata: {
        threadResponseId: candidate.threadResponseId,
        source: 'config_center_project_knowledge',
      },
    });

    await recordAuditEvent({
      eventType: 'knowledge',
      actorId: user.email,
      workspaceId: user.workspaceId,
      projectId,
      status: 'success',
      action: existing ? 'link_existing_sql_pair' : 'promote_sql_pair',
      resourceType: 'ask_execution',
      resourceId: executionId,
      metadata: {
        sqlPairId: item.id,
        threadResponseId: candidate.threadResponseId,
        roles: user.roles,
      },
    });

    res.status(existing ? 200 : 201).json({
      item,
      candidate: {
        ...candidate,
        status: 'promoted',
        promotedSqlPairId: item.id,
      },
      duplicated: Boolean(existing),
    });
  } catch (error: any) {
    await appendAskExecutionAction(components.knex, {
      executionId,
      projectId,
      action: 'promote_sql_pair',
      status: 'failed',
      actorId: user.userId,
      actorEmail: user.email,
      resourceType: 'sql_pair',
      metadata: {
        error: formatError(error),
        source: 'config_center_project_knowledge',
      },
    });
    await recordAuditEvent({
      eventType: 'knowledge',
      actorId: user.email,
      workspaceId: user.workspaceId,
      projectId,
      status: 'failed',
      action: 'promote_sql_pair',
      resourceType: 'ask_execution',
      resourceId: executionId,
      metadata: {
        error: formatError(error),
        roles: user.roles,
      },
    });
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
}
