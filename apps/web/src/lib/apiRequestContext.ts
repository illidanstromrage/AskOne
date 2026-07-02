import type { NextApiRequest, NextApiResponse } from 'next';
import {
  getCurrentProjectIdFromRequest,
  getSessionFromRequest,
  setSessionCookie,
} from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { getFunctionalModuleForApiPath } from '@/lib/functionalModules';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { withRequestContext } from '@/lib/requestContext';
import { buildRequestObservabilityContext } from '@/lib/observability';
import {
  createServerTimer,
  installServerTiming,
  normalizeApiPathForMetrics,
} from '@/lib/performance/serverTiming';

type ApiHandler = (
  req: NextApiRequest,
  res: NextApiResponse,
) => unknown | Promise<unknown>;

export function withApiRequestContext(handler: ApiHandler) {
  return async function apiRequestContextHandler(
    req: NextApiRequest,
    res: NextApiResponse,
  ) {
    const timer = createServerTimer();
    const observability = buildRequestObservabilityContext(req);
    installServerTiming(res, timer.elapsedMs);
    res.setHeader('x-correlation-id', observability.correlationId);
    res.setHeader('x-request-id', observability.requestId);

    try {
      const user = getSessionFromRequest(req);
      let currentProjectId = getCurrentProjectIdFromRequest(req);

      if (
        user &&
        currentProjectId !== undefined &&
        !(await canAccessProject(user, currentProjectId))
      ) {
        const fallbackProjectId = await getDefaultProjectId(user);
        if (!fallbackProjectId) {
          res.status(403).json({ error: '无权访问当前项目' });
          return;
        }
        currentProjectId = fallbackProjectId;
        setSessionCookie(res, { ...user, currentProjectId });
      }

      if (user && currentProjectId === undefined) {
        currentProjectId = await getDefaultProjectId(user);
      }

      const requiredModule = getFunctionalModuleForApiPath(req.url || '');
      if (
        user &&
        requiredModule &&
        !(await canAccessFunctionalModule({
          projectId: currentProjectId,
          email: user.email,
          roles: user.roles || [],
          module: requiredModule,
        }))
      ) {
        res.status(403).json({ error: '无权访问该 API 功能模块' });
        return;
      }

      return await withRequestContext(
        {
          currentProjectId,
          userId: user?.userId,
          email: user?.email,
          roles: user?.roles,
          ...observability,
        },
        () => handler(req, res),
      );
    } finally {
      const durationMs = timer.elapsedMs();
      if (durationMs >= Number(process.env.ASKONE_SLOW_API_LOG_MS || 500)) {
        console.warn('slow api request', {
          requestId: observability.requestId,
          correlationId: observability.correlationId,
          method: req.method,
          path: normalizeApiPathForMetrics(req.url || ''),
          durationMs,
          statusCode: res.statusCode,
        });
      }
    }
  };
}
