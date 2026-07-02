import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { validateSql } from '@/apollo/server/utils/apiUtils';
import { DashboardItemType } from '@/apollo/server/repositories';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { canAccessProject } from '@/lib/projects';
import { withRequestContext } from '@/lib/requestContext';
import { recordAuditEvent } from '@/lib/audit';
import { appendAskExecutionAction } from '@/server/askExecution';
import {
  buildPinnedDashboardItemArtifact,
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
  if (!['GET', 'POST'].includes(req.method || '')) {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const sessionId = String(req.query.id || '');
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
      module: 'dashboard',
    }))
  ) {
    res.status(403).json({ error: '当前角色无权访问运营看板' });
    return;
  }

  if (req.method === 'GET') {
    try {
      const dashboards = await withRequestContext(
        {
          currentProjectId: projectId,
          userId: user.userId,
          email: user.email,
          roles: user.roles,
        },
        () => components.dashboardService.getDashboards(),
      );
      res.status(200).json({ dashboards });
    } catch (error: any) {
      res.status(error.statusCode || 500).json({ error: formatError(error) });
    }
    return;
  }

  const messageId = String(req.body?.messageId || '');
  if (!messageId) {
    res.status(400).json({ error: 'messageId is required' });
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
  const chartSchema =
    normalizeChartSchema(req.body?.chartSchema) ||
    normalizeChartSchema(artifacts.chartSchema);
  const itemType = normalizeDashboardItemType(
    req.body?.chartType || artifacts.chartType,
    chartSchema,
  );
  const displayName = String(
    req.body?.displayName ||
      artifacts.question ||
      session.title ||
      'Ask+ 查询结果',
  )
    .trim()
    .slice(0, 120);
  const dashboardId = req.body?.dashboardId
    ? Number(req.body.dashboardId)
    : undefined;

  if (!sql) {
    res.status(400).json({ error: '当前分析结果没有可固定到看板的 SQL' });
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
        await validateSql(
          sql,
          project,
          components.deployService,
          components.queryService,
        );
        const dashboard =
          await components.dashboardService.getCurrentDashboard(dashboardId);
        const created = await components.dashboardService.createDashboardItem({
          dashboardId: dashboard.id,
          type: itemType,
          sql,
          chartSchema: chartSchema || undefined,
        });
        if (!displayName) return created;
        return components.dashboardService.updateDashboardItem(created.id, {
          displayName,
        });
      },
    );
    await appendAskExecutionAction(components.knex, {
      executionId: artifacts.executionId,
      projectId,
      action: 'pin_to_dashboard',
      status: 'success',
      actorId: user.userId,
      actorEmail: user.email,
      resourceType: 'dashboard_item',
      resourceId: item.id,
      metadata: {
        sessionId,
        messageId,
        displayName,
        dashboardId: item.dashboardId,
        itemType,
      },
    });
    await recordAuditEvent({
      eventType: 'ask_action',
      actorId: user.email,
      workspaceId: user.workspaceId,
      projectId,
      status: 'success',
      action: 'pin_to_dashboard',
      resourceType: 'dashboard_item',
      resourceId: item.id,
      metadata: {
        executionId: artifacts.executionId,
        sessionId,
        messageId,
        displayName,
        dashboardId: item.dashboardId,
        itemType,
        roles: user.roles,
      },
    });
    const nextArtifacts = mergeAskPlusResultArtifactPatch(
      artifacts,
      buildPinnedDashboardItemArtifact({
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
      action: 'pin_to_dashboard',
      status: 'failed',
      actorId: user.userId,
      actorEmail: user.email,
      resourceType: 'dashboard_item',
      metadata: {
        sessionId,
        messageId,
        displayName,
        itemType,
        error: formatError(error),
      },
    });
    await recordAuditEvent({
      eventType: 'ask_action',
      actorId: user.email,
      workspaceId: user.workspaceId,
      projectId,
      status: 'failed',
      action: 'pin_to_dashboard',
      resourceType: 'ask_plus_message',
      resourceId: messageId,
      metadata: {
        executionId: artifacts.executionId,
        sessionId,
        displayName,
        error: formatError(error),
        roles: user.roles,
      },
    });
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
}

const normalizeChartSchema = (value: any) => {
  if (!value || typeof value !== 'object') return null;
  if (!value.mark && !value.encoding) return null;
  return value;
};

const normalizeDashboardItemType = (value: any, chartSchema: any) => {
  const requested = String(value || '').toUpperCase();
  if (
    requested &&
    Object.values(DashboardItemType).includes(requested as any)
  ) {
    return requested as DashboardItemType;
  }
  if (!chartSchema) return DashboardItemType.TABLE;
  const mark =
    typeof chartSchema.mark === 'string'
      ? chartSchema.mark
      : chartSchema.mark?.type;
  const normalized = String(mark || '').toLowerCase();
  if (normalized === 'bar') {
    return chartSchema.encoding?.color || chartSchema.encoding?.xOffset
      ? DashboardItemType.GROUPED_BAR
      : DashboardItemType.BAR;
  }
  if (normalized === 'line') return DashboardItemType.LINE;
  if (normalized === 'area') return DashboardItemType.AREA;
  if (normalized === 'arc') return DashboardItemType.PIE;
  return DashboardItemType.TABLE;
};
