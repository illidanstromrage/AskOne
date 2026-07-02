import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { canAccessProject } from '@/lib/projects';
import { recordAuditEvent } from '@/lib/audit';
import { callAskDataTool } from '@/pages/api/internal/mcp/tools/call';
import { assertProjectToolAllowed } from '@/server/runtimeTools/projectToolAccess';
import {
  appendAskExecutionAction,
  normalizeAskExecutionError,
  upsertAskExecution,
} from '@/server/askExecution';
import { clearAskPlusDashboardPinArtifact } from '@/utils/askPlusResultArtifacts';
import { buildAskPlusSqlResultArtifacts } from '@/server/askPlus/messageResultArtifacts';
import { serializePostgresJson } from '@/server/postgresSafe';

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const normalizeResultActionError = (error: any): Record<string, any> => {
  const normalized = normalizeAskExecutionError(error) || {};
  const statusCode = Number(
    normalized.httpStatus ||
      error?.statusCode ||
      error?.response?.status ||
      500,
  );
  return {
    ...normalized,
    code: normalized.code || `HTTP_${statusCode}`,
    message: normalized.message || String(error || '更新失败'),
    httpStatus: normalized.httpStatus || statusCode,
    statusCode,
    governance:
      error?.governance ||
      error?.response?.data?.governance ||
      error?.extensions?.governance,
  };
};

const formatError = (error: any) =>
  normalizeResultActionError(error).message || String(error || '更新失败');

const normalizeChartSchema = (value: any) => {
  if (!value || typeof value !== 'object') return null;
  if (!value.mark && !value.encoding) return null;
  return value;
};

const inferChartType = (chartSchema: any) => {
  const mark =
    typeof chartSchema?.mark === 'string'
      ? chartSchema.mark
      : chartSchema?.mark?.type;
  const normalized = String(mark || '').toLowerCase();
  if (normalized === 'bar') return 'BAR';
  if (normalized === 'line') return 'LINE';
  if (normalized === 'area') return 'AREA';
  if (normalized === 'arc') return 'PIE';
  return null;
};

const buildSqlResultError = ({
  action,
  error,
  sql,
}: {
  action: string;
  error: any;
  sql: string;
}) => {
  const normalized = normalizeResultActionError(error);
  return {
    action,
    ...normalized,
    sql: sql.slice(0, 10000),
    occurredAt: new Date().toISOString(),
  };
};

const buildErrorAuditMetadata = (error: any) => {
  const normalized = normalizeResultActionError(error);
  return {
    error: normalized.message || formatError(error),
    errorCode: normalized.code,
    errorService: normalized.service,
    httpStatus: normalized.httpStatus,
    correlationId: normalized.correlationId,
  };
};

const mergeOutputArtifacts = async ({
  executionId,
  patch,
}: {
  executionId?: string;
  patch: Record<string, any>;
}) => {
  if (!executionId) return;
  const execution = await components
    .knex('ask_execution')
    .where({ id: executionId })
    .first('output_artifacts');
  if (!execution) return;
  await components
    .knex('ask_execution')
    .where({ id: executionId })
    .update({
      output_artifacts: serializePostgresJson({
        ...parseJson(execution.output_artifacts),
        ...patch,
      }),
      updated_at: components.knex.fn.now(),
    });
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

  const sessionId = String(req.query.id || '');
  const messageId = String(req.body?.messageId || '');
  const action = String(req.body?.action || '');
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
      module: 'ask',
    }))
  ) {
    res.status(403).json({ error: '当前角色无权访问智能问数' });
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

  try {
    let nextArtifacts = artifacts;
    let actionExecutionId = artifacts.executionId;
    let resultAction: {
      action: string;
      resourceType: string;
      resourceId?: string | number;
      metadata?: Record<string, any>;
    } | null = null;
    if (
      action === 'adjust-sql' ||
      action === 'preview-sql' ||
      action === 'preview-draft-sql'
    ) {
      const sql = String(req.body?.sql || artifacts.sql || '').trim();
      if (!sql) {
        res.status(400).json({ error: 'sql is required' });
        return;
      }
      if (sql.length > 10000) {
        res.status(400).json({ error: 'SQL is too long' });
        return;
      }
      await assertProjectToolAllowed({ projectId, tool: 'askdata.query' });
      const startedAt = Date.now();
      const data = await callAskDataTool({
        tool: 'askdata.query',
        projectId,
        args: {
          sql,
          limit: Math.min(Math.max(Number(req.body?.limit) || 500, 1), 500),
        },
        userContext: {
          userId: user.userId,
          email: user.email,
          roles: user.roles || [],
        },
      });
      if (action === 'preview-draft-sql') {
        res.status(200).json({ previewData: data });
        return;
      }
      const resultArtifacts = buildAskPlusSqlResultArtifacts({
        artifacts,
        action,
        sql,
        data,
        userEmail: user.email,
      });
      nextArtifacts = resultArtifacts.nextArtifacts;
      const rowCount = resultArtifacts.rowCount;
      if (action === 'adjust-sql') {
        resultAction = {
          action: 'adjust_sql',
          resourceType: 'ask_plus_message',
          resourceId: messageId,
          metadata: {
            sessionId,
            messageId,
            sqlChanged: resultArtifacts.sqlChanged,
            rowCount,
          },
        };
      } else if (action === 'preview-sql') {
        resultAction = {
          action: 'preview_sql',
          resourceType: 'ask_plus_message',
          resourceId: messageId,
          metadata: {
            sessionId,
            messageId,
            rowCount,
          },
        };
      }
      await mergeOutputArtifacts({
        executionId: artifacts.executionId,
        patch: resultArtifacts.outputArtifactPatch,
      });
      if (!artifacts.executionId) {
        const execution = await upsertAskExecution(components.knex, {
          projectId,
          userId: user.userId,
          userEmail: user.email,
          executorType: 'ANALYST',
          status: 'SUCCEEDED',
          sourceType: 'ask_plus_message_result',
          sourceId: `${messageId}:sql:${Date.now()}`,
          askPlusSessionId: sessionId,
          askPlusMessageId: messageId,
          inputContext: { action, sql },
          outputArtifacts: resultArtifacts.outputArtifactPatch,
          latencyMs: Date.now() - startedAt,
          finishedAt: new Date(),
        });
        actionExecutionId = execution.id;
      }
    } else if (action === 'update-chart') {
      const chartSchema = normalizeChartSchema(req.body?.chartSchema);
      if (!chartSchema) {
        res.status(400).json({ error: 'chartSchema is invalid' });
        return;
      }
      const chartType = req.body?.chartType || inferChartType(chartSchema);
      nextArtifacts = {
        ...clearAskPlusDashboardPinArtifact(artifacts),
        chartSchema,
        chartType,
        chartAdjustedAt: new Date().toISOString(),
        chartAdjustedBy: user.email,
      };
      resultAction = {
        action: 'adjust_chart',
        resourceType: 'ask_plus_message',
        resourceId: messageId,
        metadata: {
          sessionId,
          messageId,
          chartType,
        },
      };
      await mergeOutputArtifacts({
        executionId: artifacts.executionId,
        patch: {
          chartSchema,
          chartType,
          chartAdjustedAt: nextArtifacts.chartAdjustedAt,
        },
      });
    } else {
      res.status(400).json({ error: 'Unsupported action' });
      return;
    }

    const [updated] = await components
      .knex('ask_plus_message')
      .where({ id: messageId, session_id: sessionId })
      .update({
        artifacts: serializePostgresJson(nextArtifacts),
        updated_at: components.knex.fn.now(),
      })
      .returning('*');
    if (resultAction) {
      await appendAskExecutionAction(components.knex, {
        executionId: actionExecutionId,
        projectId,
        action: resultAction.action,
        status: 'success',
        actorId: user.userId,
        actorEmail: user.email,
        resourceType: resultAction.resourceType,
        resourceId: resultAction.resourceId,
        metadata: resultAction.metadata,
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: user.email,
        workspaceId: user.workspaceId,
        projectId,
        status: 'success',
        action: resultAction.action,
        resourceType: resultAction.resourceType,
        resourceId: resultAction.resourceId,
        metadata: {
          executionId: actionExecutionId,
          roles: user.roles,
          ...resultAction.metadata,
        },
      });
    }
    res.status(200).json({ item: updated });
  } catch (error: any) {
    const failedSql = String(req.body?.sql || artifacts.sql || '').trim();
    let failedItem: any = null;
    if (['adjust-sql', 'preview-sql'].includes(action)) {
      const sqlResultError = buildSqlResultError({
        action,
        error,
        sql: failedSql,
      });
      const nextArtifacts = {
        ...artifacts,
        sqlResultStatus: 'FAILED',
        sqlResultError,
      };
      const [updated] = await components
        .knex('ask_plus_message')
        .where({ id: messageId, session_id: sessionId })
        .update({
          artifacts: serializePostgresJson(nextArtifacts),
          updated_at: components.knex.fn.now(),
        })
        .returning('*');
      failedItem = updated;
      await mergeOutputArtifacts({
        executionId: artifacts.executionId,
        patch: {
          sqlResultStatus: 'FAILED',
          sqlResultError,
        },
      });
    }
    const auditableAction =
      action === 'adjust-sql'
        ? 'adjust_sql'
        : action === 'preview-sql'
          ? 'preview_sql'
          : action === 'update-chart'
            ? 'adjust_chart'
            : '';
    if (auditableAction) {
      await appendAskExecutionAction(components.knex, {
        executionId: artifacts.executionId,
        projectId,
        action: auditableAction,
        status: 'failed',
        actorId: user.userId,
        actorEmail: user.email,
        resourceType: 'ask_plus_message',
        resourceId: messageId,
        metadata: {
          sessionId,
          messageId,
          ...buildErrorAuditMetadata(error),
        },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: user.email,
        workspaceId: user.workspaceId,
        projectId,
        status: 'failed',
        action: auditableAction,
        resourceType: 'ask_plus_message',
        resourceId: messageId,
        metadata: {
          executionId: artifacts.executionId,
          sessionId,
          ...buildErrorAuditMetadata(error),
          roles: user.roles,
        },
      });
    }
    const normalizedError = normalizeResultActionError(error);
    res.status(Number(normalizedError.statusCode || 500)).json({
      error: normalizedError.message || formatError(error),
      governance: normalizedError.governance || undefined,
      item: failedItem || undefined,
    });
  }
}
