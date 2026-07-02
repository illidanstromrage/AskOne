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
  buildSavedSqlPairArtifact,
  mergeAskPlusResultArtifactPatch,
  normalizeAskPlusMessageItem,
} from '@/utils/askPlusResultArtifacts';

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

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

  const sessionId = String(req.query.id || '');
  const messageId = String(req.body?.messageId || '');
  if (!messageId) {
    res.status(400).json({ error: 'messageId is required' });
    return;
  }

  const session = await components
    .knex('ask_plus_session')
    .where({ id: sessionId, user_email: user.email })
    .first();
  if (!session) {
    res.status(404).json({ error: '分析助手会话不存在' });
    return;
  }

  const projectId = Number(session.project_id);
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

  const message = await components
    .knex('ask_plus_message')
    .where({ id: messageId, session_id: sessionId, role: 'assistant' })
    .first();
  if (!message) {
    res.status(404).json({ error: '分析助手消息不存在' });
    return;
  }

  const artifacts = parseJson(message.artifacts);
  const sql = String(req.body?.sql || artifacts.sql || '').trim();
  const question = String(
    req.body?.question || artifacts.question || message.content || '',
  )
    .trim()
    .slice(0, 1000);

  if (!sql) {
    res.status(400).json({ error: '当前分析结果没有可保存的 SQL' });
    return;
  }
  if (!question) {
    res.status(400).json({ error: 'question is required' });
    return;
  }
  if (sql.length > 10000) {
    res.status(400).json({ error: 'SQL is too long' });
    return;
  }

  try {
    const project = await components.projectService.getProjectById(projectId);
    await withRequestContext(
      {
        currentProjectId: projectId,
        userId: user.userId,
        email: user.email,
        roles: user.roles,
      },
      async () => {
        await validateSql(
          sql,
          project,
          components.deployService,
          components.queryService,
        );
      },
    );
    const item = await components.sqlPairService.createSqlPair(projectId, {
      sql,
      question,
    });
    await appendAskExecutionAction(components.knex, {
      executionId: artifacts.executionId,
      projectId,
      action: 'save_to_knowledge',
      status: 'success',
      actorId: user.userId,
      actorEmail: user.email,
      resourceType: 'sql_pair',
      resourceId: item.id,
      metadata: {
        sessionId,
        messageId,
        question,
      },
    });
    await recordAuditEvent({
      eventType: 'ask_action',
      actorId: user.email,
      workspaceId: user.workspaceId,
      projectId,
      status: 'success',
      action: 'save_to_knowledge',
      resourceType: 'sql_pair',
      resourceId: item.id,
      metadata: {
        executionId: artifacts.executionId,
        sessionId,
        messageId,
        roles: user.roles,
      },
    });
    const nextArtifacts = mergeAskPlusResultArtifactPatch(
      artifacts,
      buildSavedSqlPairArtifact({
        item,
        question,
        savedAt: new Date().toISOString(),
        savedBy: user.email,
      }),
    );
    const [updatedMessage] = await components
      .knex('ask_plus_message')
      .where({ id: messageId, session_id: sessionId })
      .update({
        artifacts: nextArtifacts,
        updated_at: components.knex.fn.now(),
      })
      .returning('*');
    res.status(201).json({
      item,
      message: normalizeAskPlusMessageItem({
        ...(updatedMessage || message),
        artifacts: nextArtifacts,
      }),
    });
  } catch (error: any) {
    await appendAskExecutionAction(components.knex, {
      executionId: artifacts.executionId,
      projectId,
      action: 'save_to_knowledge',
      status: 'failed',
      actorId: user.userId,
      actorEmail: user.email,
      resourceType: 'sql_pair',
      metadata: {
        sessionId,
        messageId,
        error: formatError(error),
      },
    });
    await recordAuditEvent({
      eventType: 'ask_action',
      actorId: user.email,
      workspaceId: user.workspaceId,
      projectId,
      status: 'failed',
      action: 'save_to_knowledge',
      resourceType: 'ask_plus_message',
      resourceId: messageId,
      metadata: {
        executionId: artifacts.executionId,
        sessionId,
        error: formatError(error),
        roles: user.roles,
      },
    });
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
}
