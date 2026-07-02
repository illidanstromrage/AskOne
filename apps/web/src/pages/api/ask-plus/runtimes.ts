import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { recordAuditEvent } from '@/lib/audit';
import {
  canAccessFunctionalModule,
  canManageSystemSettings,
} from '@/lib/authorization';
import { getDefaultProjectId, listAccessibleProjects } from '@/lib/projects';
import {
  canAccessAskPlusRuntime,
  canAccessContainerInventoryItem,
  filterAskOneRuntimeContainerInventoryItems,
  filterVisibleContainerInventoryItems,
  isAskOneRuntimeContainerInventoryItem,
} from '@/server/askPlus/runtimeAuthorization';
import { readAskPlusRuntimeCorrelation } from '@/server/askPlus/runtimeCorrelation';
import {
  summarizeAskOnePlatformContainerReadiness,
  summarizeAskPlusRuntimeFleet,
  summarizeAskPlusRuntimeReadiness,
} from '@/server/askPlus/runtimeReadiness';
import { runtimeManagerSnapshotLoader } from '@/server/askPlus/runtimeManagerSnapshot';
import {
  findRuntimeManagerNode,
  getRuntimeManagerNodes,
  resolveProjectRuntimePlacement,
} from '@/server/askPlus/runtimePlacement';
import {
  findRuntimeInspectionAcrossNodes,
  managerBaseForNode,
  resolveRuntimeManagerNodeForProject,
  withRuntimeManagerNode,
} from '@/server/askPlus/runtimeManagerRouting';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (!['GET', 'DELETE'].includes(req.method || '')) {
    res.setHeader('Allow', 'GET, DELETE');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const permissionProjectId =
    Number(req.query.projectId) || (await getDefaultProjectId(user));
  if (
    !(await canAccessFunctionalModule({
      projectId: permissionProjectId,
      email: user.email,
      roles: user.roles || [],
      module: 'runtime',
    }))
  ) {
    res.status(403).json({ error: '当前角色无权访问容器管理' });
    return;
  }

  const runtimeManagerNodes = getRuntimeManagerNodes().filter(
    (node) => node.enabled && node.endpoint,
  );
  if (!runtimeManagerNodes.length) {
    res.status(200).json({ items: [], warning: 'Goose Manager 未配置' });
    return;
  }
  const requestedNodeKey = String(
    req.query.nodeKey ||
      req.body?.nodeKey ||
      req.query.runtimeManagerNodeKey ||
      req.body?.runtimeManagerNodeKey ||
      '',
  ).trim();
  const requestedNode = requestedNodeKey
    ? findRuntimeManagerNode(requestedNodeKey, runtimeManagerNodes)
    : null;
  if (requestedNodeKey && !requestedNode) {
    res.status(404).json({ error: '运行节点不存在或已停用' });
    return;
  }

  try {
    const detailSessionId = String(req.query.sessionId || '');
    const detailRuntimeKey = String(req.query.runtimeKey || '');
    const detailContainerId = String(req.query.containerId || '');
    if (
      req.method === 'GET' &&
      (detailSessionId || detailRuntimeKey || detailContainerId)
    ) {
      const inspection = await findRuntimeInspectionAcrossNodes({
        nodes: requestedNode ? [requestedNode] : runtimeManagerNodes,
        input: {
          sessionId: detailSessionId,
          runtimeKey: detailRuntimeKey,
          containerId: detailContainerId,
          tail: req.query.tail || 240,
        },
      });
      if (!inspection) {
        res.status(404).json({ error: '容器不存在' });
        return;
      }
      const responseData = inspection.response.data || {};
      const summary = withRuntimeManagerNode(
        responseData.summary || {},
        inspection.node,
      );
      if (!isAskOneRuntimeContainerInventoryItem(summary)) {
        res.status(404).json({ error: '容器不存在' });
        return;
      }
      const detailData = {
        ...responseData,
        summary,
      };
      let session: any = summary.sessionId
        ? await components
            .knex('ask_plus_session')
            .where({ id: summary.sessionId })
            .first(
              'id',
              'title',
              'status',
              'runtime_status',
              'container_name',
              'user_email',
              'project_id',
              'goose_runtime_key',
              'created_at',
              'updated_at',
            )
        : null;
      if (!session && (summary.runtimeKey || detailRuntimeKey)) {
        session = await components
          .knex('ask_plus_session')
          .where({ goose_runtime_key: summary.runtimeKey || detailRuntimeKey })
          .first(
            'id',
            'title',
            'status',
            'runtime_status',
            'container_name',
            'user_email',
            'project_id',
            'goose_runtime_key',
            'created_at',
            'updated_at',
          );
      }
      const managedProjectIds = await getManagedRuntimeProjectIds(user);
      if (
        !canAccessContainerInventoryItem({
          user,
          container: summary,
          session,
          managedProjectIds,
        })
      ) {
        res.status(403).json({ error: '无权查看该容器' });
        return;
      }
      const correlation = summary.isDynamic
        ? await readAskPlusRuntimeCorrelation({
            knex: components.knex,
            sessionId: summary.sessionId || detailSessionId || undefined,
            runtimeKey: summary.runtimeKey || detailRuntimeKey || undefined,
            projectId: summary.projectId
              ? Number(summary.projectId)
              : undefined,
          }).catch(() => null)
        : null;
      const readiness = summary.isDynamic
        ? summarizeAskPlusRuntimeReadiness({
            runtime: summary,
            session,
            detail: detailData,
            correlation,
          })
        : summarizeAskOnePlatformContainerReadiness(summary);
      res.status(200).json({
        ...detailData,
        session: session || null,
        correlation,
        readiness,
      });
      return;
    }

    if (req.method === 'DELETE') {
      const sessionId = String(
        req.query.sessionId || req.body?.sessionId || '',
      );
      const runtimeKey = String(
        req.query.runtimeKey || req.body?.runtimeKey || '',
      );
      const containerId = String(
        req.query.containerId || req.body?.containerId || '',
      );
      if (!sessionId && !runtimeKey && !containerId) {
        res
          .status(400)
          .json({ error: 'sessionId, runtimeKey or containerId is required' });
        return;
      }
      let auditResourceId = sessionId;
      let auditProjectId: number | undefined;
      let auditNodeKey = requestedNode?.key || '';
      const managedProjectIds = await getManagedRuntimeProjectIds(user);
      if (containerId) {
        const inspection = await findRuntimeInspectionAcrossNodes({
          nodes: requestedNode ? [requestedNode] : runtimeManagerNodes,
          input: { containerId, tail: 40 },
        });
        if (!inspection) {
          res.status(404).json({ error: '容器不存在' });
          return;
        }
        const summary = withRuntimeManagerNode(
          inspection.response.data?.summary || {},
          inspection.node,
        );
        let runtimeSession: any = null;
        if (summary.sessionId) {
          runtimeSession = await components
            .knex('ask_plus_session')
            .where({ id: summary.sessionId })
            .first('id', 'project_id', 'user_email', 'goose_runtime_key');
        }
        if (
          !summary.canManualStop ||
          !canAccessContainerInventoryItem({
            user,
            container: summary,
            session: runtimeSession,
            managedProjectIds,
          })
        ) {
          res.status(403).json({ error: '只有动态分析容器可以手工停止' });
          return;
        }
        await axios.post(
          `${managerBaseForNode(inspection.node)}/containers/${encodeURIComponent(
            containerId,
          )}/stop`,
          undefined,
          { timeout: 10000 },
        );
        if (runtimeSession?.id) {
          await components
            .knex('ask_plus_session')
            .where({ id: runtimeSession.id })
            .update({
              status: 'RECYCLED',
              runtime_status: 'USER_STOPPED',
              container_name: null,
              updated_at: components.knex.fn.now(),
            });
        }
        auditResourceId = summary.runtimeKey || summary.id || containerId;
        auditProjectId = runtimeSession?.project_id
          ? Number(runtimeSession.project_id)
          : summary.projectId
            ? Number(summary.projectId)
            : undefined;
        auditNodeKey = inspection.node.key;
      } else if (runtimeKey) {
        const runtimeSession = await components
          .knex('ask_plus_session')
          .where({ goose_runtime_key: runtimeKey })
          .first('id', 'project_id', 'user_email', 'goose_runtime_key');
        if (
          !runtimeSession ||
          !canAccessAskPlusRuntime({
            user,
            runtime: { runtimeKey },
            session: runtimeSession,
            managedProjectIds,
          })
        ) {
          res.status(403).json({ error: '无权停止该 Runtime' });
          return;
        }
        const inspection = await findRuntimeInspectionAcrossNodes({
          nodes: requestedNode ? [requestedNode] : runtimeManagerNodes,
          input: { runtimeKey, tail: 40 },
        });
        const targetNode =
          inspection?.node ||
          (await resolveRuntimeManagerNodeForProject({
            projectId: Number(runtimeSession.project_id),
            nodes: runtimeManagerNodes,
            requestedNode,
            resolvePlacement: resolveProjectRuntimePlacement,
          }));
        await axios.post(
          `${managerBaseForNode(targetNode)}/runtimes/stop`,
          { runtimeKey },
          { timeout: 10000 },
        );
        await components
          .knex('ask_plus_session')
          .where({ goose_runtime_key: runtimeKey })
          .update({
            status: 'RECYCLED',
            runtime_status: 'USER_STOPPED',
            container_name: null,
            updated_at: components.knex.fn.now(),
          });
        auditResourceId = runtimeKey;
        auditProjectId = Number(runtimeSession.project_id);
        auditNodeKey = targetNode.key;
      } else {
        const runtimeSession = await components
          .knex('ask_plus_session')
          .where({ id: sessionId })
          .first('id', 'project_id', 'user_email', 'goose_runtime_key');
        if (
          !runtimeSession ||
          !canAccessAskPlusRuntime({
            user,
            session: runtimeSession,
            managedProjectIds,
          })
        ) {
          res.status(403).json({ error: '无权停止该 Runtime' });
          return;
        }
        const inspection = await findRuntimeInspectionAcrossNodes({
          nodes: requestedNode ? [requestedNode] : runtimeManagerNodes,
          input: {
            sessionId,
            runtimeKey: runtimeSession.goose_runtime_key || '',
            tail: 40,
          },
        });
        const targetNode =
          inspection?.node ||
          (await resolveRuntimeManagerNodeForProject({
            projectId: Number(runtimeSession.project_id),
            nodes: runtimeManagerNodes,
            requestedNode,
            resolvePlacement: resolveProjectRuntimePlacement,
          }));
        if (runtimeSession.goose_runtime_key) {
          await axios.post(
            `${managerBaseForNode(targetNode)}/runtimes/stop`,
            { runtimeKey: runtimeSession.goose_runtime_key },
            { timeout: 10000 },
          );
          auditResourceId = runtimeSession.goose_runtime_key;
        } else {
          await axios.post(
            `${managerBaseForNode(targetNode)}/sessions/${encodeURIComponent(
              sessionId,
            )}/stop`,
            undefined,
            { timeout: 10000 },
          );
        }
        await components
          .knex('ask_plus_session')
          .where({ id: sessionId })
          .update({
            status: 'RECYCLED',
            runtime_status: 'USER_STOPPED',
            container_name: null,
            updated_at: components.knex.fn.now(),
          });
        auditProjectId = Number(runtimeSession.project_id);
        auditNodeKey = targetNode.key;
      }
      await recordAuditEvent({
        eventType: 'runtime',
        actorId: user.email,
        workspaceId: user.workspaceId,
        projectId: auditProjectId,
        status: 'success',
        action: 'stop',
        resourceType: 'ask_plus_runtime',
        resourceId: auditResourceId,
        metadata: {
          sessionId,
          runtimeKey,
          containerId,
          runtimeManagerNodeKey: auditNodeKey,
          roles: user.roles,
        },
      });
      res.status(200).json({ ok: true });
      return;
    }

    const managerSnapshot =
      await runtimeManagerSnapshotLoader.loadMany(runtimeManagerNodes);
    const managerContainers =
      managerSnapshot.containers || (managerSnapshot as any).sessions || {};
    const managerHealth = managerSnapshot.health || {};
    const items = filterAskOneRuntimeContainerInventoryItems(
      managerContainers.items || [],
    );
    const sessionIds = items.map((item: any) => item.sessionId).filter(Boolean);
    const runtimeKeys = items
      .map((item: any) => item.runtimeKey)
      .filter(Boolean);
    const sessions =
      sessionIds.length || runtimeKeys.length
        ? await components
            .knex('ask_plus_session')
            .where((builder) => {
              let hasCondition = false;
              if (sessionIds.length) {
                builder.whereIn('id', sessionIds);
                hasCondition = true;
              }
              if (runtimeKeys.length) {
                if (hasCondition) {
                  builder.orWhereIn('goose_runtime_key', runtimeKeys);
                } else {
                  builder.whereIn('goose_runtime_key', runtimeKeys);
                }
              }
            })
            .select(
              'id',
              'title',
              'status',
              'runtime_status',
              'container_name',
              'user_email',
              'project_id',
              'goose_runtime_key',
            )
        : [];
    const sessionById = new Map(sessions.map((item: any) => [item.id, item]));
    const sessionByRuntimeKey = new Map(
      sessions
        .filter((item: any) => item.goose_runtime_key)
        .map((item: any) => [item.goose_runtime_key, item]),
    );
    const getSessionForRuntime = (item: any) =>
      (sessionById.get(item.sessionId) ||
        sessionByRuntimeKey.get(item.runtimeKey)) as any;
    const managedProjectIds = await getManagedRuntimeProjectIds(user);
    const visibilityItems = items.map((item: any) => {
      const session = getSessionForRuntime(item);
      return session
        ? {
            ...item,
            projectId: item.projectId || session.project_id,
            userEmail: item.userEmail || session.user_email,
          }
        : item;
    });
    const visibleItems = filterVisibleContainerInventoryItems(visibilityItems, {
      user,
      sessionsById: sessionById as Map<string, any>,
      managedProjectIds,
    });
    const correlationByRuntimeKey = new Map<string, any>();
    await Promise.all(
      visibleItems.map(async (item: any) => {
        if (!item.isDynamic) return;
        const session = getSessionForRuntime(item);
        const runtimeKey = item.runtimeKey || session?.goose_runtime_key || '';
        if (!runtimeKey && !item.sessionId) return;
        const correlation = await readAskPlusRuntimeCorrelation({
          knex: components.knex,
          sessionId: item.sessionId || undefined,
          runtimeKey: runtimeKey || undefined,
          projectId: item.projectId ? Number(item.projectId) : undefined,
        }).catch(() => null);
        if (!correlation) return;
        correlationByRuntimeKey.set(runtimeKey || item.sessionId, {
          totals: correlation.totals || {},
          latestStep: correlation.latestStep || null,
        });
      }),
    );
    const enrichedItems = visibleItems.map((item: any) => {
      const session = getSessionForRuntime(item);
      const executionSummary =
        correlationByRuntimeKey.get(
          item.runtimeKey || session?.goose_runtime_key || item.sessionId,
        ) || null;
      const enriched = {
        ...item,
        sessionTitle: session?.title || '',
        sessionStatus: session?.status || '',
        sessionRuntimeStatus: session?.runtime_status || '',
        executionSummary,
      };
      return {
        ...enriched,
        readiness: item.isDynamic
          ? summarizeAskPlusRuntimeReadiness({
              runtime: enriched,
              session,
              correlation: executionSummary,
            })
          : summarizeAskOnePlatformContainerReadiness(enriched),
      };
    });

    res.status(200).json({
      ...managerContainers,
      manager: {
        status: managerHealth.status || 'unknown',
        runtimeImage: managerHealth.runtimeImage || '',
        dockerNetwork: managerHealth.dockerNetwork || '',
        runtimeMode: managerHealth.runtimeMode || '',
        nativeModeEnabled: Boolean(managerHealth.nativeModeEnabled),
        nativeGooseInstalled: Boolean(managerHealth.nativeGooseInstalled),
        gooseVersion: managerHealth.gooseVersion || '',
        sessionStoragePath: managerHealth.sessionStoragePath || '',
        configStoragePath: managerHealth.configStoragePath || '',
        runtimeImageError: managerHealth.runtimeImageError || '',
        nodes: managerHealth.nodes || [],
        nodeCount: managerHealth.nodeCount || runtimeManagerNodes.length,
        policy: managerHealth.policy || {},
        securityPosture: managerHealth.securityPosture || {},
        readinessSummary: summarizeAskPlusRuntimeFleet(
          enrichedItems.filter((item: any) => item.isDynamic),
        ),
      },
      items: enrichedItems,
    });
  } catch (error: any) {
    res.status(502).json({ error: error.message });
  }
}

async function getManagedRuntimeProjectIds(
  user: NonNullable<ReturnType<typeof getSessionFromRequest>>,
) {
  if (canManageSystemSettings(user.roles || [])) return [];
  if (!(user.roles || []).includes('project_admin')) return [];
  const projects = await listAccessibleProjects(user).catch(() => []);
  return projects.map((project: any) => project.id);
}
