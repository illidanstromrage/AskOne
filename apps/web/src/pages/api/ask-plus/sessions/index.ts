import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import {
  buildAskPlusRuntimeKey,
  prewarmAskPlusRuntime,
  readProjectLlmProfile,
} from '@/server/askPlus/runtime';
import { recordAskPlusRuntimeEvent } from '@/server/askPlus/runtimeEvents';
import { summarizeUpgradeOriginFromArtifacts } from '@/server/askPlus/upgradeContext';
import { mergeAskPlusSessionWorkState } from '@/utils/askPlusSessionListState';
import { recoverStaleAskPlusWork } from '@/server/askPlus/staleWork';
import { createAskPlusSessionListMaintenanceScheduler } from '@/server/askPlus/sessionListMaintenance';

const IDLE_TIMEOUT_MS = Number(
  process.env.ASK_PLUS_IDLE_TIMEOUT_MS ||
    process.env.GOOSE_IDLE_TIMEOUT_MS ||
    30 * 60 * 1000,
);
const SESSION_LIST_MAINTENANCE_THROTTLE_MS = Number(
  process.env.ASK_PLUS_SESSION_LIST_MAINTENANCE_THROTTLE_MS || 30_000,
);
const sessionListMaintenanceScheduler =
  createAskPlusSessionListMaintenanceScheduler({
    throttleMs: SESSION_LIST_MAINTENANCE_THROTTLE_MS,
  });

const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const recycleIdleSessions = async (userEmail: string) => {
  const expiredAt = new Date(Date.now() - IDLE_TIMEOUT_MS);
  const runningSessionIds = await getRunningAskPlusSessionIds(userEmail);
  const query = components
    .knex('ask_plus_session')
    .where({ user_email: userEmail, status: 'ACTIVE' })
    .whereNotNull('container_name')
    .where('last_active_at', '<', expiredAt);
  if (runningSessionIds.length) query.whereNotIn('id', runningSessionIds);
  await query.update({
    status: 'RECYCLED',
    runtime_status: 'IDLE_RECYCLED',
    container_name: null,
    updated_at: components.knex.fn.now(),
  });
};

const getRunningAskPlusSessionIds = async (userEmail: string) => {
  const executionRows = await components
    .knex('ask_execution')
    .where({
      user_email: userEmail,
      executor_type: 'ANALYST',
      status: 'RUNNING',
    })
    .whereNotNull('ask_plus_session_id')
    .select('ask_plus_session_id');
  const messageRows = await components
    .knex('ask_plus_message as message')
    .leftJoin('ask_plus_session as session', 'session.id', 'message.session_id')
    .where('session.user_email', userEmail)
    .where('message.role', 'assistant')
    .whereRaw(
      "(message.artifacts->>'status' = ? OR message.artifacts->>'processing' = ?)",
      ['RUNNING', 'true'],
    )
    .select('message.session_id');
  return [
    ...new Set([
      ...executionRows.map((item: any) => item.ask_plus_session_id),
      ...messageRows.map((item: any) => item.session_id),
    ]),
  ].filter(Boolean);
};

const syncManagerRuntimeState = async (userEmail: string) => {
  const endpoint = process.env.GOOSE_MANAGER_ENDPOINT;
  if (!endpoint) return;
  let items: any[] = [];
  try {
    const response = await axios.get(
      `${endpoint.replace(/\/$/, '')}/sessions`,
      {
        timeout: 3000,
      },
    );
    items = response.data?.items || [];
  } catch {
    return;
  }
  if (!items.length) return;

  const liveRuntimeKeys = new Set(
    items
      .filter(
        (item: any) => String(item.state || '').toLowerCase() === 'running',
      )
      .map((item: any) => item.runtimeKey)
      .filter(Boolean),
  );
  const runningSessionIds = await getRunningAskPlusSessionIds(userEmail);
  const activeSessions = await components
    .knex('ask_plus_session')
    .where({ user_email: userEmail, status: 'ACTIVE' })
    .whereNotNull('container_name')
    .select('id', 'goose_runtime_key');

  const missingRuntimeSessionIds = activeSessions
    .filter(
      (session: any) =>
        !runningSessionIds.includes(session.id) &&
        session.goose_runtime_key &&
        !liveRuntimeKeys.has(session.goose_runtime_key),
    )
    .map((session: any) => session.id);

  if (!missingRuntimeSessionIds.length) return;
  await components
    .knex('ask_plus_session')
    .whereIn('id', missingRuntimeSessionIds)
    .update({
      status: 'RECYCLED',
      runtime_status: 'IDLE_RECYCLED',
      container_name: null,
      updated_at: components.knex.fn.now(),
    });
};

const scheduleSessionListMaintenance = (userEmail: string) => {
  sessionListMaintenanceScheduler.schedule(userEmail, async () => {
    await recoverStaleAskPlusWork({
      knex: components.knex,
      userEmail,
    });
    await recycleIdleSessions(userEmail);
    await syncManagerRuntimeState(userEmail);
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

  scheduleSessionListMaintenance(user.email);

  if (req.method === 'GET') {
    const projectId =
      Number(req.query.projectId) || (await getDefaultProjectId(user));
    if (!projectId || !(await canAccessProject(user, projectId))) {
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
    const items = await components
      .knex('ask_plus_session')
      .where({ user_email: user.email, project_id: projectId })
      .whereIn('status', ['ACTIVE', 'RECYCLED'])
      .andWhere(function () {
        this.where('status', 'ACTIVE').orWhereExists(function () {
          this.select(components.knex.raw('1'))
            .from('ask_plus_message')
            .whereRaw('ask_plus_message.session_id = ask_plus_session.id');
        });
      })
      .orderBy('updated_at', 'desc');
    res.status(200).json({ items: await attachSessionMetadata(items) });
    return;
  }

  if (req.method === 'POST') {
    const projectId =
      Number(req.body?.projectId) || (await getDefaultProjectId(user));
    if (!projectId || !(await canAccessProject(user, projectId))) {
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

    const llmProfile = await readProjectLlmProfile(projectId);
    const sessionId = newId('apx');
    const session = {
      id: sessionId,
      goose_session_id: null,
      goose_runtime_key: buildAskPlusRuntimeKey({
        userId: user.userId,
        projectId,
        sessionId,
      }),
      user_id: user.userId,
      user_email: user.email,
      project_id: projectId,
      title: req.body?.title || '新的深度分析会话',
      status: 'ACTIVE',
      runtime_status: 'NOT_STARTED',
      container_name: null,
      llm_profile: llmProfile,
      last_active_at: components.knex.fn.now(),
      created_at: components.knex.fn.now(),
      updated_at: components.knex.fn.now(),
    };
    const [created] = await components
      .knex('ask_plus_session')
      .insert(session)
      .returning('*');

    prewarmAskPlusRuntime({
      sessionId: created.id,
      userId: user.userId,
      userEmail: user.email,
      projectId,
      llmProfile,
    })
      .then((runtime) => {
        if (!runtime?.startupMetrics) return null;
        return recordAskPlusRuntimeEvent(components.knex, {
          projectId,
          userId: user.userId,
          userEmail: user.email,
          sessionId: created.id,
          runtimeKey: created.goose_runtime_key,
          containerName: runtime.containerName,
          eventType: 'prewarm',
          metrics: runtime.startupMetrics,
        });
      })
      .catch((error: any) => {
        console.warn('Ask+ runtime prewarm skipped:', error?.message || error);
      });

    res.status(201).json({ item: { ...created, upgradeOrigin: null } });
    return;
  }

  res.setHeader('Allow', 'GET, POST');
  res.status(405).json({ error: 'Method not allowed' });
}

async function attachSessionMetadata(items: any[]) {
  if (!items.length) return items;
  const sessionIds = items.map((item) => item.id).filter(Boolean);
  const itemsWithWorkState = await attachWorkState(items, sessionIds);
  const [userMessages, assistantMessages] = await Promise.all([
    sessionIds.length
      ? components
          .knex('ask_plus_message')
          .whereIn('session_id', sessionIds)
          .where({ role: 'user' })
          .orderBy('created_at', 'asc')
          .select('session_id', 'artifacts')
      : [],
    sessionIds.length
      ? components
          .knex('ask_plus_message')
          .whereIn('session_id', sessionIds)
          .where({ role: 'assistant' })
          .orderBy('created_at', 'asc')
          .select('session_id', 'artifacts')
      : [],
  ]);
  const originBySessionId = new Map<string, any>();
  userMessages.forEach((message: any) => {
    if (originBySessionId.has(message.session_id)) return;
    const origin = summarizeUpgradeOriginFromArtifacts(message.artifacts);
    if (origin) originBySessionId.set(message.session_id, origin);
  });
  const sessionKindBySessionId = new Map<string, string>();
  assistantMessages.forEach((message: any) => {
    if (sessionKindBySessionId.has(message.session_id)) return;
    const artifacts = parseJson(message.artifacts);
    if (String(artifacts.kind || '') === 'intelligent_report') {
      sessionKindBySessionId.set(message.session_id, 'intelligent_report');
    }
  });
  return itemsWithWorkState.map((item) => ({
    ...item,
    upgradeOrigin: originBySessionId.get(item.id) || null,
    sessionKind: sessionKindBySessionId.get(item.id) || null,
  }));
}

async function attachWorkState(items: any[], sessionIds: string[]) {
  if (!sessionIds.length) return items;
  const [executions, processingMessages] = await Promise.all([
    components
      .knex('ask_execution')
      .whereIn('ask_plus_session_id', sessionIds)
      .where({ executor_type: 'ANALYST' })
      .whereNotNull('ask_plus_session_id')
      .orderBy('updated_at', 'desc')
      .select('ask_plus_session_id', 'status', 'updated_at'),
    components
      .knex('ask_plus_message')
      .whereIn('session_id', sessionIds)
      .where({ role: 'assistant' })
      .whereRaw(
        "(artifacts->>'status' IN (?, ?) OR artifacts->>'processing' = ?)",
        ['RUNNING', 'QUEUED', 'true'],
      )
      .select('session_id'),
  ]);
  return mergeAskPlusSessionWorkState(items, executions, processingMessages);
}
