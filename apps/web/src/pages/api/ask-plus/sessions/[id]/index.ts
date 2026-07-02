import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { withApiRequestContext } from '@/lib/apiRequestContext';
import { assertCurrentProjectAccess } from '@/lib/authorization';
import { getSessionFromRequest } from '@/lib/auth';
import {
  cancelAskPlusGoosePrompt,
  stopAskPlusRuntime,
} from '@/server/askPlus/runtime';
import { summarizeUpgradeOriginFromArtifacts } from '@/server/askPlus/upgradeContext';
import { upsertAskExecution } from '@/server/askExecution';
import { recoverStaleAskPlusWork } from '@/server/askPlus/staleWork';

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const isSessionScopedRuntime = (runtimeKey?: string | null) =>
  String(runtimeKey || '').includes('-session-');

async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const id = String(req.query.id || '');
  const session = await components
    .knex('ask_plus_session')
    .where({ id, user_email: user.email })
    .first();
  if (!session) {
    res.status(404).json({ error: '分析助手会话不存在' });
    return;
  }
  try {
    await assertCurrentProjectAccess(Number(session.project_id));
  } catch (error: any) {
    res.status(403).json({ error: error.message || '无权访问当前项目' });
    return;
  }

  if (req.method === 'GET') {
    await recoverStaleAskPlusWork({
      knex: components.knex,
      sessionId: id,
      userEmail: user.email,
      projectId: Number(session.project_id),
    });
    const messages = await components
      .knex('ask_plus_message')
      .where({ session_id: id })
      .orderBy('created_at', 'asc');
    const messageIds = messages.map((item: any) => item.id);
    const executions = messageIds.length
      ? await components
          .knex('ask_execution')
          .whereIn('ask_plus_message_id', messageIds)
          .orderBy('created_at', 'desc')
      : [];
    const executionIds = executions.map((item: any) => item.id);
    const toolLogs = executionIds.length
      ? await components
          .knex('tool_execution_log')
          .whereIn('execution_id', executionIds)
          .orderBy('created_at', 'asc')
      : [];
    const artifacts = messageIds.length
      ? await components
          .knex('artifact')
          .whereIn('message_id', messageIds)
          .orderBy('created_at', 'asc')
      : [];

    const executionsByMessage = new Map<string, any>(
      executions.map((item: any) => [item.ask_plus_message_id, item]),
    );
    const toolLogsByExecution = toolLogs.reduce((record: any, item: any) => {
      record[item.execution_id] = record[item.execution_id] || [];
      record[item.execution_id].push({
        id: item.id,
        toolId: item.tool_id,
        toolName: item.tool_name,
        providerId: item.provider_id,
        providerVersion: item.provider_version,
        status: item.status,
        latencyMs: item.latency_ms,
        argumentsSummary: parseJson(item.arguments_summary),
        outputArtifactIds: parseJson(item.output_artifact_ids) || [],
        error: parseJson(item.error),
        createdAt: item.created_at,
      });
      return record;
    }, {});
    const artifactsByMessage = artifacts.reduce((record: any, item: any) => {
      record[item.message_id] = record[item.message_id] || [];
      record[item.message_id].push({
        id: item.id,
        kind: item.kind,
        filename: item.filename,
        mimeType: item.mime_type,
        size: item.size,
        status: item.status,
        downloadUrl: `/api/artifacts/${item.id}`,
      });
      return record;
    }, {});
    const enrichedMessages = messages.map((item: any) => {
      const execution = executionsByMessage.get(item.id);
      return {
        ...item,
        artifacts: parseJson(item.artifacts) || {},
        execution: execution
          ? {
              id: execution.id,
              status: execution.status,
              executorType: execution.executor_type,
              traceId: execution.trace_id,
              latencyMs: execution.latency_ms,
              inputContext: parseJson(execution.input_context),
              outputArtifacts: parseJson(execution.output_artifacts),
              error: parseJson(execution.error),
              startedAt: execution.started_at,
              finishedAt: execution.finished_at,
            }
          : null,
        toolLogs: execution ? toolLogsByExecution[execution.id] || [] : [],
        storedArtifacts: artifactsByMessage[item.id] || [],
      };
    });
    const upgradeMessage = messages.find((item: any) =>
      summarizeUpgradeOriginFromArtifacts(item.artifacts),
    );
    res.status(200).json({
      item: {
        ...session,
        upgradeOrigin: upgradeMessage
          ? summarizeUpgradeOriginFromArtifacts(upgradeMessage.artifacts)
          : null,
      },
      messages: enrichedMessages,
    });
    return;
  }

  if (req.method === 'PATCH') {
    const patch: any = {
      updated_at: components.knex.fn.now(),
      last_active_at: components.knex.fn.now(),
    };
    if (req.body?.title) patch.title = String(req.body.title).slice(0, 120);
    if (req.body?.status) patch.status = String(req.body.status);
    const [updated] = await components
      .knex('ask_plus_session')
      .where({ id, user_email: user.email })
      .update(patch)
      .returning('*');
    res.status(200).json({ item: updated });
    return;
  }

  if (req.method === 'DELETE') {
    const stopOnly = String(req.query.mode || '').toLowerCase() === 'stop';
    const cancelledSessions =
      ((globalThis as any).__askPlusCancelledSessions as Set<string>) ||
      new Set<string>();
    (globalThis as any).__askPlusCancelledSessions = cancelledSessions;
    cancelledSessions.add(id);

    const runningMessages = (
      await components
        .knex('ask_plus_message')
        .where({ session_id: id, role: 'assistant' })
        .select('id', 'artifacts')
    ).filter((item: any) => {
      const artifacts =
        typeof item.artifacts === 'string'
          ? JSON.parse(item.artifacts || '{}')
          : item.artifacts || {};
      return artifacts.status === 'RUNNING' || artifacts.processing;
    });

    await cancelAskPlusGoosePrompt(session).catch(() => undefined);
    if (isSessionScopedRuntime(session.goose_runtime_key)) {
      try {
        await stopAskPlusRuntime(id, {
          projectId: Number(session.project_id),
          runtimeKey: session.goose_runtime_key,
        });
      } catch (error: any) {
        res.status(502).json({
          error:
            error?.response?.data?.error ||
            error?.message ||
            '停止运行失败，Runtime 仍可能在执行，请稍后重试',
        });
        return;
      }
    }
    const runningMessageIds = runningMessages.map((item: any) => item.id);
    if (runningMessageIds.length) {
      await Promise.all(
        runningMessages.map((item: any) => {
          const artifacts =
            typeof item.artifacts === 'string'
              ? JSON.parse(item.artifacts || '{}')
              : item.artifacts || {};
          return components
            .knex('ask_plus_message')
            .where({ id: item.id, session_id: id, role: 'assistant' })
            .update({
              content: '会话已终止',
              artifacts: {
                ...artifacts,
                processing: false,
                status: 'CANCELLED',
              },
              updated_at: components.knex.fn.now(),
            });
        }),
      );
    }
    await Promise.all(
      runningMessages.map((item: any) =>
        upsertAskExecution(components.knex, {
          projectId: Number(session.project_id),
          userId: user.userId,
          userEmail: user.email,
          executorType: 'ANALYST',
          status: 'CANCELLED',
          sourceType: 'ask_plus_message',
          sourceId: item.id,
          askPlusSessionId: id,
          askPlusMessageId: item.id,
          error: { message: '用户终止会话' },
          finishedAt: new Date(),
        }),
      ),
    );
    await components
      .knex('ask_plus_session')
      .where({ id, user_email: user.email })
      .update({
        status: stopOnly ? 'ACTIVE' : 'CLOSED',
        runtime_status: stopOnly ? 'USER_STOPPED' : 'USER_CLOSED',
        container_name: null,
        updated_at: components.knex.fn.now(),
        last_active_at: components.knex.fn.now(),
      });
    res.status(200).json({ ok: true, stopped: true, closed: !stopOnly });
    return;
  }

  res.setHeader('Allow', 'GET, PATCH, DELETE');
  res.status(405).json({ error: 'Method not allowed' });
}

export default withApiRequestContext(handler);
