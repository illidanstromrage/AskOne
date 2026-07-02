import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import {
  canAccessFunctionalModule,
  canManageModels,
} from '@/lib/authorization';
import { canAccessProject } from '@/lib/projects';
import { withRequestContext } from '@/lib/requestContext';
import { safeFormatSQL } from '@server/utils/sqlFormat';
import {
  buildSavedViewArtifact,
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

const buildReferenceName = (displayName: string) => {
  const ascii = displayName
    .replace(/[!@#$%^&*()+{}[\]'",. -]/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const prefix = /^[A-Za-z]/.test(ascii) ? ascii : 'ask_plus_view';
  return `${prefix}_${Date.now().toString(36)}`;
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
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!canManageModels(user.roles || [])) {
    res.status(403).json({ error: '当前角色无权创建视图' });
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
      module: 'modeling',
    }))
  ) {
    res.status(403).json({ error: '当前角色无权访问数据模型' });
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
  const displayName = String(
    req.body?.name || artifacts.question || 'Ask+ 查询结果',
  )
    .trim()
    .slice(0, 120);
  const question = String(
    req.body?.question || artifacts.question || message.content || '',
  )
    .trim()
    .slice(0, 1000);

  if (!sql) {
    res.status(400).json({ error: '当前分析结果没有可保存为视图的 SQL' });
    return;
  }
  if (!displayName) {
    res.status(400).json({ error: 'name is required' });
    return;
  }
  if (sql.length > 10000) {
    res.status(400).json({ error: 'SQL is too long' });
    return;
  }

  try {
    const item = await withRequestContext(
      {
        currentProjectId: projectId,
        userId: user.userId,
        email: user.email,
        roles: user.roles,
      },
      async () => {
        const project =
          await components.projectService.getProjectById(projectId);
        const { manifest } =
          await components.deployService.getLastDeployment(projectId);
        const statement = safeFormatSQL(sql);
        const { columns } = await components.queryService.describeStatement(
          statement,
          {
            project,
            limit: 1,
            modelingOnly: true,
            manifest,
          },
        );
        if (!columns?.length) {
          throw new Error('无法解析该 SQL 的字段，暂不能保存为视图');
        }

        return components.viewRepository.createOne({
          projectId,
          name: buildReferenceName(displayName),
          statement,
          properties: JSON.stringify({
            displayName,
            columns,
            question,
            source: 'ask_plus',
            sessionId,
            messageId,
          }),
        });
      },
    );

    const nextArtifacts = mergeAskPlusResultArtifactPatch(
      artifacts,
      buildSavedViewArtifact({
        item,
        displayName,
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
      item: {
        ...item,
        displayName,
      },
      message: normalizeAskPlusMessageItem({
        ...(updatedMessage || message),
        artifacts: nextArtifacts,
      }),
    });
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
}
