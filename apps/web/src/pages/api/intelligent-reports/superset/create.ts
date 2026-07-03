import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { ensureIntelligentReportsDemoProject } from '@/server/intelligentReports/demoProject';
import { updateIntelligentReportAction } from '@/server/intelligentReports/sessionFlow';
import { createSupersetReport } from '@/server/intelligentReports/supersetTools';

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
    currentUser = user;
    const { projectId, projectName } = await resolveProjectId(req, user);
    currentProjectId = projectId;
    currentSql = String(req.body?.sql || '');
    const result = await createSupersetReport({
      sql: currentSql,
      chartType: String(req.body?.chartType || 'table'),
      chartTitle: String(req.body?.chartTitle || '智能报表图表'),
      dashboardTitle: String(req.body?.dashboardTitle || '智能报表'),
      projectId,
    });
    if (result.timings) {
      res.setHeader('x-intelligent-report-total-ms', result.timings.totalMs);
      res.setHeader(
        'Server-Timing',
        Object.entries(result.timings.steps || {})
          .map(([key, value]) => `${key};dur=${value}`)
          .concat(`app;dur=${result.timings.totalMs}`)
          .join(', '),
      );
    }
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
        action: 'create_superset_report',
        content: '已创建图表和报表，结果可在 AskOne 与 Ask+ 中继续查看。',
        metadata: {
          datasetId: result.datasetId,
          databaseId: result.databaseId,
          chartId: result.chartId,
          dashboardId: result.dashboardId,
          datasource: result.datasource,
        },
        patch: {
          sql: currentSql,
          chartConfig: {
            chartType: String(req.body?.chartType || 'table'),
            chartTitle: String(req.body?.chartTitle || '智能报表图表'),
            dashboardTitle: String(req.body?.dashboardTitle || '智能报表'),
          },
          supersetDraft: {
            datasetId: result.datasetId,
            databaseId: result.databaseId,
            chartId: result.chartId,
            dashboardId: result.dashboardId,
            urls: result.urls || {},
            datasource: result.datasource || {},
          },
          stage: 'created',
          status: 'FINISHED',
          runtimeMetrics: {
            create: result.timings || null,
          },
        },
      });
    }
    res.status(200).json({
      ...result,
      metadata: {
        projectId,
        projectName: projectName || undefined,
        datasource: result.datasource || undefined,
      },
      session:
        sessionId && messageId
          ? { sessionId, messageId, executionId: executionId || undefined }
          : undefined,
    });
  } catch (error: any) {
    const failure = error?.intelligentReport
      ? error
      : {
          ...error,
          intelligentReport: undefined,
        };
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
        action: 'create_superset_report',
        actionStatus: 'failed',
        content: `创建报表失败：${failure.message || String(failure)}`,
        metadata: {
          failedStep: failure.intelligentReport?.failedStep,
          error: failure.message || String(failure),
        },
        patch: {
          sql: currentSql,
          status: 'FAILED',
          error: failure.message || String(failure),
          runtimeMetrics: {
            create: failure.intelligentReport?.timings || null,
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
