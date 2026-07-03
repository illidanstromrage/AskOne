import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { callAskDataTool } from '@/pages/api/internal/mcp/tools/call';
import { assertProjectToolAllowed } from '@/server/runtimeTools/projectToolAccess';
import { ensureIntelligentReportsDemoProject } from '@/server/intelligentReports/demoProject';
import {
  buildTimings,
  measureStep,
  withTimingFailure,
} from '@/server/intelligentReports/timing';
import { updateIntelligentReportAction } from '@/server/intelligentReports/sessionFlow';

const resolveProjectId = async (req: NextApiRequest, user: any) => {
  const requestedProjectId = Number(req.body?.projectId);
  const ensuredDemoProject = requestedProjectId
    ? null
    : await ensureIntelligentReportsDemoProject();
  const projectId =
    requestedProjectId ||
    ensuredDemoProject?.id ||
    (await getDefaultProjectId(user));
  if (!Number.isFinite(projectId)) {
    throw Object.assign(new Error('无权访问当前项目'), { statusCode: 403 });
  }
  if (!ensuredDemoProject && !(await canAccessProject(user, projectId))) {
    throw Object.assign(new Error('无权访问当前项目'), { statusCode: 403 });
  }
  return {
    projectId,
    projectName: ensuredDemoProject?.name,
  };
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const startedAt = Date.now();
  const timingSteps: Record<string, number> = {};
  let currentUser: any = null;
  let currentProjectId = 0;
  let currentSql = '';
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    const user = getSessionFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const sql = String(req.body?.sql || '').trim();
    currentUser = user;
    currentSql = sql;
    if (!sql) {
      res.status(400).json({ error: 'sql is required' });
      return;
    }
    const { projectId, projectName } = await resolveProjectId(req, user);
    currentProjectId = projectId;
    const userContext = {
      userId: user.userId,
      email: user.email,
      roles: user.roles || [],
    };
    await measureStep(timingSteps, 'permissionCheckMs', () =>
      assertProjectToolAllowed({
        projectId,
        tool: 'askdata.query',
        userContext,
      }),
    );
    const previewData = await measureStep(timingSteps, 'queryMs', () =>
      callAskDataTool({
        tool: 'askdata.query',
        projectId,
        args: {
          sql,
          limit: Math.min(Math.max(Number(req.body?.limit) || 50, 1), 500),
        },
        userContext,
      }),
    );
    const previewPayload: any = previewData;
    const timings = buildTimings(startedAt, timingSteps);
    const sessionId = String(req.body?.sessionId || '');
    const messageId = String(req.body?.messageId || '');
    const executionId = String(req.body?.executionId || '');
    if (sessionId && messageId) {
      await updateIntelligentReportAction({
        knex: components.knex,
        sessionId,
        messageId,
        executionId,
        projectId,
        user,
        action: 'preview_sql',
        content: '已返回预览数据，可继续创建图表或报表。',
        metadata: {
          rowCount: Array.isArray(previewPayload?.records)
            ? previewPayload.records.length
            : Array.isArray(previewPayload?.data)
              ? previewPayload.data.length
              : undefined,
        },
        patch: {
          sql,
          previewData,
          stage: 'previewed',
          status: 'FINISHED',
          runtimeMetrics: {
            preview: timings,
          },
        },
      });
    }
    res.setHeader('x-intelligent-report-total-ms', timings.totalMs);
    res.setHeader(
      'Server-Timing',
      Object.entries(timings.steps)
        .map(([key, value]) => `${key};dur=${value}`)
        .concat(`app;dur=${timings.totalMs}`)
        .join(', '),
    );
    res.status(200).json({
      previewData,
      timings,
      metadata: {
        projectId,
        projectName: projectName || undefined,
      },
      session:
        sessionId && messageId
          ? { sessionId, messageId, executionId: executionId || undefined }
          : undefined,
    });
  } catch (error: any) {
    const failure = error?.intelligentReport
      ? error
      : withTimingFailure({
          error,
          startedAt,
          steps: timingSteps,
          failedStep: 'preview:query',
        });
    const sessionId = String(req.body?.sessionId || '');
    const messageId = String(req.body?.messageId || '');
    const executionId = String(req.body?.executionId || '');
    if (sessionId && messageId && currentUser && currentProjectId) {
      await updateIntelligentReportAction({
        knex: components.knex,
        sessionId,
        messageId,
        executionId,
        projectId: currentProjectId,
        user: currentUser,
        action: 'preview_sql',
        actionStatus: 'failed',
        content: `预览数据失败：${failure.message || String(failure)}`,
        metadata: {
          failedStep: failure.intelligentReport?.failedStep,
          error: failure.message || String(failure),
        },
        patch: {
          sql: currentSql,
          status: 'FAILED',
          error: failure.message || String(failure),
          runtimeMetrics: {
            preview: failure.intelligentReport?.timings || null,
          },
        },
      }).catch(() => undefined);
    }
    res.status(failure.statusCode || 500).json({
      error: failure.message || String(failure),
      failedStep: failure.intelligentReport?.failedStep,
      timings: failure.intelligentReport?.timings,
    });
  }
}
