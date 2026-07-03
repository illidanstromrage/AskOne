import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { getPlatformConfigValue } from '@/lib/platformConfig';
import { callAskDataTool } from '@/pages/api/internal/mcp/tools/call';
import { assertProjectToolAllowed } from '@/server/runtimeTools/projectToolAccess';
import { ensureIntelligentReportsDemoProject } from '@/server/intelligentReports/demoProject';
import {
  completeIntelligentReportRun,
  failIntelligentReportRun,
  startIntelligentReportRun,
} from '@/server/intelligentReports/sessionFlow';
import { generateIntelligentReportSql } from '@/server/intelligentReports/sqlGeneration';
import { buildTimings, measureStep } from '@/server/intelligentReports/timing';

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
  let reportRun:
    | {
        session: any;
        messageId: string;
        executionId: string;
      }
    | undefined;
  let currentPrompt = '';
  let currentProjectId = 0;
  let currentUser: any = null;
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
    const prompt = String(req.body?.prompt || '').trim();
    currentPrompt = prompt;
    if (!prompt) {
      res.status(400).json({ error: 'prompt is required' });
      return;
    }
    const { projectId, projectName } = await resolveProjectId(req, user);
    currentProjectId = projectId;
    currentUser = user;
    const userContext = {
      userId: user.userId,
      email: user.email,
      roles: user.roles || [],
    };
    await measureStep(timingSteps, 'permissionCheckMs', () =>
      Promise.all(
        [
          'askdata.metadata',
          'askdata.business_terms',
          'askdata.sql_examples',
        ].map((tool) =>
          assertProjectToolAllowed({ projectId, tool, userContext }),
        ),
      ),
    );
    reportRun = await startIntelligentReportRun({
      knex: components.knex,
      sessionId: String(req.body?.sessionId || ''),
      projectId,
      projectName,
      user,
      prompt,
    });
    const [metadata, businessTerms, sqlExamples, projectConfig] =
      await Promise.all([
        measureStep(timingSteps, 'metadataMs', () =>
          callAskDataTool({
            tool: 'askdata.metadata',
            projectId,
            args: { compact: true, question: prompt, limit: 20 },
            userContext,
          }),
        ),
        measureStep(timingSteps, 'businessTermsMs', () =>
          callAskDataTool({
            tool: 'askdata.business_terms',
            projectId,
            args: {},
            userContext,
          }),
        ),
        measureStep(timingSteps, 'sqlExamplesMs', () =>
          callAskDataTool({
            tool: 'askdata.sql_examples',
            projectId,
            args: {},
            userContext,
          }),
        ),
        measureStep(timingSteps, 'projectConfigMs', () =>
          getPlatformConfigValue('project', String(projectId)).catch(
            () => ({}),
          ),
        ),
      ]);
    const result = await measureStep(timingSteps, 'llmGenerateMs', () =>
      generateIntelligentReportSql({
        prompt,
        metadata,
        businessTerms,
        sqlExamples,
        llmProfile: String(
          (projectConfig as any).llmProfile || 'default_generation',
        ),
      }),
    );
    const timings = buildTimings(startedAt, timingSteps);
    if (reportRun) {
      await completeIntelligentReportRun({
        knex: components.knex,
        sessionId: reportRun.session.id,
        messageId: reportRun.messageId,
        executionId: reportRun.executionId,
        projectId,
        user,
        prompt,
        sql: result.sql,
        notes: result.notes,
        timings,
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
      ...result,
      session: reportRun
        ? {
            sessionId: reportRun.session.id,
            messageId: reportRun.messageId,
            executionId: reportRun.executionId,
          }
        : undefined,
      timings,
      metadata: { projectId, projectName: projectName || undefined },
    });
  } catch (error: any) {
    if (reportRun && currentProjectId && currentUser) {
      const failureTimings = buildTimings(startedAt, timingSteps);
      await failIntelligentReportRun({
        knex: components.knex,
        sessionId: reportRun.session.id,
        messageId: reportRun.messageId,
        executionId: reportRun.executionId,
        projectId: currentProjectId,
        user: currentUser,
        prompt: currentPrompt,
        error: error.message || String(error),
        timings: failureTimings,
      }).catch(() => undefined);
    }
    res
      .status(error.statusCode || 500)
      .json({ error: error.message || String(error) });
  }
}
