import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { withApiRequestContext } from '@/lib/apiRequestContext';
import { getSessionFromRequest } from '@/lib/auth';
import {
  assertCurrentProjectAccess,
  canAccessFunctionalModule,
} from '@/lib/authorization';
import {
  buildAskPlusPayload,
  buildRegisteredArtifactRuntimePath,
  callNativeGoose,
  formatGooseLiveActivityForStorage,
  resolveEffectiveAskPlusLlmProfile,
  startAskPlusRuntime,
  touchAskPlusRuntime,
} from '@/server/askPlus/runtime';
import { upsertAskExecution } from '@/server/askExecution';
import {
  registerAttachmentArtifacts,
  registerToolArtifacts,
} from '@/server/artifacts';
import {
  createToolExecutionLogs,
  summarizeToolCallsForLog,
} from '@/server/toolExecutionLog';
import { recordAskPlusRuntimeEvent } from '@/server/askPlus/runtimeEvents';
import { inspectAskPlusRuntime } from '@/server/askPlus/runtimeInspection';
import { stripThinking } from '@/server/llmContent';
import {
  formatAskPlusExecutionError,
  formatError,
} from '@/server/askPlus/executionError';
import {
  hasActiveAskPlusWork,
  recoverStaleAskPlusWork,
} from '@/server/askPlus/staleWork';
import { mergeAskPlusLiveProgressArtifacts } from '@/server/askPlus/liveProgress';
import {
  sanitizePostgresText,
  serializePostgresJson,
} from '@/server/postgresSafe';
import { normalizePptEngine } from '@/server/runtimeTools/pptEngineRouter';

const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const askPlusJobs =
  ((globalThis as any).__askPlusJobs as Map<string, Promise<void>>) ||
  new Map<string, Promise<void>>();
(globalThis as any).__askPlusJobs = askPlusJobs;

const askPlusStartingSessions =
  ((globalThis as any).__askPlusStartingSessions as Set<string>) ||
  new Set<string>();
(globalThis as any).__askPlusStartingSessions = askPlusStartingSessions;

const askPlusCancelledSessions =
  ((globalThis as any).__askPlusCancelledSessions as Set<string>) ||
  new Set<string>();
(globalThis as any).__askPlusCancelledSessions = askPlusCancelledSessions;

const runtimeHeartbeatMs = Number(
  process.env.ASK_PLUS_RUNTIME_HEARTBEAT_MS || 30000,
);

const readArtifactsObject = (value: any) => {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && !Array.isArray(value) ? value : {};
};

const toStoredArtifactRef = (artifact: any) => ({
  id: artifact.id,
  artifactId: artifact.id,
  kind: artifact.kind,
  filename: artifact.filename,
  mimeType: artifact.mimeType,
  size: artifact.size,
  downloadUrl: `/api/artifacts/${artifact.id}`,
  localPath: buildRegisteredArtifactRuntimePath(artifact),
});

const serializeArtifacts = (value: any) =>
  serializePostgresJson(readArtifactsObject(value));

const isPptRequest = (value: any) =>
  /\b(ppt|pptx|powerpoint)\b|演示文稿|幻灯片/i.test(String(value || ''));

const runningContent = (question: string, _pptEngine: string) => {
  if (!isPptRequest(question)) return '正在分析问题、查找证据并整理结论...';
  return '正在生成 PPT：梳理结构、准备素材并排版...';
};

const liveToolProgressMinIntervalMs = Number(
  process.env.ASK_PLUS_LIVE_TOOL_PROGRESS_MS || 1000,
);

const resolveOwnedGooseSessionId = async (
  sessionId: string,
  gooseSessionId?: string | null,
) => {
  if (!gooseSessionId) return null;
  const owner = await components
    .knex('ask_plus_session')
    .where({ goose_session_id: gooseSessionId })
    .whereNot({ id: sessionId })
    .first('id');
  return owner ? null : gooseSessionId;
};

const updateSessionGooseSessionId = async (
  sessionId: string,
  gooseSessionId?: string | null,
) => {
  const ownedGooseSessionId = await resolveOwnedGooseSessionId(
    sessionId,
    gooseSessionId,
  );
  if (!ownedGooseSessionId) return null;
  await components.knex('ask_plus_session').where({ id: sessionId }).update({
    goose_session_id: ownedGooseSessionId,
    updated_at: components.knex.fn.now(),
  });
  return ownedGooseSessionId;
};

const runtimeStatusAfterExecutionError = (runtimeInspection: any) => {
  if (!runtimeInspection) return undefined;
  const state = String(runtimeInspection.summary?.state || '').toLowerCase();
  const status = String(runtimeInspection.status || '').toLowerCase();
  if (state === 'running') return 'NATIVE_GOOSE_RUNNING';
  if (['exited', 'error'].includes(status)) return 'FAILED';
  return undefined;
};

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '32mb',
    },
  },
};

const normalizeAttachments = (value: any) => {
  const items = Array.isArray(value) ? value.slice(0, 5) : [];
  return items
    .map((item) => ({
      id: String(item.id || newId('apf')),
      filename: String(item.filename || 'attachment'),
      mimeType: String(item.mimeType || 'application/octet-stream'),
      size: Number(item.size || 0),
      contentBase64: String(item.contentBase64 || ''),
      processingMode:
        String(item.processingMode || '').toLowerCase() === 'docling' &&
        String(process.env.ATTACHMENT_DOCLING_ENABLED || '').toLowerCase() ===
          'true'
          ? 'docling'
          : 'goose',
    }))
    .filter(
      (item) =>
        item.contentBase64 &&
        item.size <= 8 * 1024 * 1024 &&
        item.contentBase64.length <= 12 * 1024 * 1024,
    );
};

async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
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
  try {
    await assertCurrentProjectAccess(projectId);
  } catch (error: any) {
    res.status(403).json({ error: error.message || '无权访问当前项目' });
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

  if (req.method === 'GET') {
    await recoverStaleAskPlusWork({
      knex: components.knex,
      sessionId,
      userEmail: user.email,
      projectId,
    });
    const messages = await components
      .knex('ask_plus_message')
      .where({ session_id: sessionId })
      .orderBy('created_at', 'asc');
    res.status(200).json({ items: messages });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const content = sanitizePostgresText(String(req.body?.content || '')).trim();
  const attachments = normalizeAttachments(req.body?.attachments);
  const pptEngine = normalizePptEngine(req.body?.pptEngine);
  if (!content && !attachments.length) {
    res.status(400).json({ error: '请输入分析问题' });
    return;
  }
  if (askPlusJobs.has(sessionId) || askPlusStartingSessions.has(sessionId)) {
    res.status(409).json({ error: '当前分析助手会话仍在执行，请稍后再试' });
    return;
  }

  let handedOffToJob = false;
  askPlusStartingSessions.add(sessionId);

  try {
    await recoverStaleAskPlusWork({
      knex: components.knex,
      sessionId,
      userEmail: user.email,
      projectId,
    });
    if (
      await hasActiveAskPlusWork({
        knex: components.knex,
        sessionId,
        userEmail: user.email,
        projectId,
      })
    ) {
      res.status(409).json({
        error: '当前分析助手会话仍在执行，请等待完成或先停止当前任务',
      });
      return;
    }

    const userMessageId = newId('apm');
    const userMessage = {
      id: userMessageId,
      session_id: sessionId,
      role: 'user',
      content: sanitizePostgresText(content || '请分析我上传的附件'),
      artifacts: serializeArtifacts({ attachments: [] }),
      created_at: components.knex.fn.now(),
      updated_at: components.knex.fn.now(),
    };
    await components.knex('ask_plus_message').insert(userMessage);
    const registeredAttachments = await registerAttachmentArtifacts({
      knex: components.knex,
      projectId,
      userId: user.userId,
      userEmail: user.email,
      sessionId,
      messageId: userMessageId,
      attachments,
    });
    await components
      .knex('ask_plus_message')
      .where({ id: userMessageId, session_id: sessionId, role: 'user' })
      .update({
        artifacts: serializeArtifacts({ attachments: registeredAttachments }),
        updated_at: components.knex.fn.now(),
      });

    const llmProfile = await resolveEffectiveAskPlusLlmProfile({
      projectId,
      sessionLlmProfile: session.llm_profile,
    });

    const runtime = await startAskPlusRuntime({
      sessionId,
      gooseSessionId: session.goose_session_id,
      userId: user.userId,
      userEmail: user.email,
      projectId,
      llmProfile,
    });
    const ownedGooseSessionId = await resolveOwnedGooseSessionId(
      sessionId,
      runtime.gooseSessionId || session.goose_session_id,
    );
    const [activeSession] = await components
      .knex('ask_plus_session')
      .where({ id: sessionId })
      .update({
        status: 'ACTIVE',
        runtime_status: runtime.runtimeStatus,
        container_name: runtime.containerName,
        goose_session_id: ownedGooseSessionId,
        goose_runtime_key:
          runtime.runtimeKey || session.goose_runtime_key || null,
        llm_profile: llmProfile,
        last_active_at: components.knex.fn.now(),
        updated_at: components.knex.fn.now(),
      })
      .returning('*');

    await touchAskPlusRuntime({
      sessionId,
      runtimeKey: activeSession.goose_runtime_key,
      userId: user.userId,
      userEmail: user.email,
      projectId: Number(activeSession.project_id),
    });
    await recordAskPlusRuntimeEvent(components.knex, {
      projectId,
      userId: user.userId,
      userEmail: user.email,
      sessionId,
      runtimeKey: activeSession.goose_runtime_key,
      containerName: runtime.containerName,
      eventType: 'interactive_start',
      metrics: runtime.startupMetrics || null,
    }).catch(() => undefined);

    const history = await components
      .knex('ask_plus_message')
      .where({ session_id: sessionId })
      .orderBy('created_at', 'asc')
      .limit(20);
    const progressMode = history.length > 1 ? 'followup' : 'initial';
    const assistantMessage = {
      id: newId('apm'),
      session_id: sessionId,
      role: 'assistant',
      content: sanitizePostgresText(runningContent(content, pptEngine)),
      artifacts: serializeArtifacts({
        question: content || '请分析我上传的附件',
        processing: true,
        status: 'RUNNING',
        startedAt: new Date().toISOString(),
        pptEngine,
        progressMode,
        attachmentCount: attachments.length,
        runtimeKey: activeSession.goose_runtime_key,
      }),
      created_at: components.knex.fn.now(),
      updated_at: components.knex.fn.now(),
    };
    const [createdAssistantMessage] = await components
      .knex('ask_plus_message')
      .insert(assistantMessage)
      .returning('*');
    const executionStartedAt = new Date();
    const execution = await upsertAskExecution(components.knex, {
      projectId: Number(activeSession.project_id),
      userId: user.userId,
      userEmail: user.email,
      executorType: 'ANALYST',
      status: 'RUNNING',
      sourceType: 'ask_plus_message',
      sourceId: createdAssistantMessage.id,
      askPlusSessionId: sessionId,
      askPlusMessageId: createdAssistantMessage.id,
      inputContext: {
        question: content || '请分析我上传的附件',
        attachmentCount: attachments.length,
        llmProfile: activeSession.llm_profile || 'default_generation',
        runtimeStatus: activeSession.runtime_status,
        runtimeStartupMetrics: runtime.startupMetrics || null,
        pptEngine,
        gooseSessionId: activeSession.goose_session_id,
        runtimeKey: activeSession.goose_runtime_key,
        payloadBuildStatus: 'PENDING',
      },
      startedAt: executionStartedAt,
    });
    const runningArtifacts = {
      ...readArtifactsObject(createdAssistantMessage.artifacts),
      executionId: execution.id,
      runtimeStartupMetrics: runtime.startupMetrics || null,
    };
    await components
      .knex('ask_plus_message')
      .where({ id: createdAssistantMessage.id, session_id: sessionId })
      .update({
        artifacts: serializeArtifacts(runningArtifacts),
        updated_at: components.knex.fn.now(),
      });
    createdAssistantMessage.artifacts = runningArtifacts;

    if (!askPlusJobs.has(sessionId)) {
      const job = runAskPlusJob({
        sessionId,
        assistantMessageId: createdAssistantMessage.id,
        session: activeSession,
        history,
        userRoles: user.roles || [],
        pptEngine,
        content,
        attachments,
        originalTitle: session.title,
        projectId: Number(activeSession.project_id),
        userId: user.userId,
        userEmail: user.email,
        executionId: execution.id,
        startedAt: executionStartedAt,
        runtimeStartupMetrics: runtime.startupMetrics || null,
      }).finally(() => {
        askPlusJobs.delete(sessionId);
      });
      askPlusJobs.set(sessionId, job);
    }

    handedOffToJob = true;
    askPlusStartingSessions.delete(sessionId);
    res.status(202).json({ item: createdAssistantMessage });
  } catch (error: any) {
    askPlusStartingSessions.delete(sessionId);
    if (handedOffToJob || res.headersSent) throw error;
    res.status(500).json({ error: formatError(error) });
  }
}

export default withApiRequestContext(handler);

const runAskPlusJob = async ({
  sessionId,
  assistantMessageId,
  session,
  history,
  userRoles,
  pptEngine,
  content,
  attachments,
  originalTitle,
  projectId,
  userId,
  userEmail,
  executionId,
  startedAt,
  runtimeStartupMetrics,
}: {
  sessionId: string;
  assistantMessageId: string;
  session: any;
  history: any[];
  userRoles: string[];
  pptEngine: string;
  content: string;
  attachments: any[];
  originalTitle: string;
  projectId: number;
  userId: string;
  userEmail: string;
  executionId: string;
  startedAt: Date;
  runtimeStartupMetrics: any;
}) => {
  const runtimeKey = session.goose_runtime_key;
  let liveProgressClosed = false;
  const heartbeat =
    runtimeKey && runtimeHeartbeatMs > 0
      ? setInterval(() => {
          touchAskPlusRuntime({
            sessionId,
            runtimeKey,
            userId,
            userEmail,
            projectId,
          }).catch(() => undefined);
        }, runtimeHeartbeatMs)
      : null;

  try {
    const payload = await buildAskPlusPayload({
      session,
      question: content || '请分析我上传的附件',
      history,
      userRoles,
    });
    (payload as any).context = {
      ...(payload.context || {}),
      pptEngine,
    };
    await upsertAskExecution(components.knex, {
      id: executionId,
      projectId,
      userId,
      userEmail,
      executorType: 'ANALYST',
      status: 'RUNNING',
      sourceType: 'ask_plus_message',
      sourceId: assistantMessageId,
      askPlusSessionId: sessionId,
      askPlusMessageId: assistantMessageId,
      inputContext: {
        question: content || '请分析我上传的附件',
        attachmentCount: attachments.length,
        llmProfile: session.llm_profile || 'default_generation',
        runtimeStatus: session.runtime_status,
        runtimeStartupMetrics,
        upgradeContext: payload.context?.upgradeContext,
        enabledTools: payload.context?.enabledTools,
        pptEngine,
        gooseSessionId: payload.gooseSessionId,
        runtimeKey: payload.runtimeKey,
        payloadBuildStatus: 'FINISHED',
      },
      startedAt,
    });
    let lastLiveProgressWriteAt = 0;
    let lastLiveProgressSignature = '';
    let liveProgressWriteChain = Promise.resolve();
    const writeLiveProgress = async (activity: any, toolCalls: any[] = []) => {
      if (liveProgressClosed) return;
      const now = Date.now();
      const safeToolCalls =
        stripLargeArtifactPayloads({ toolCalls }).toolCalls || [];
      const safeActivity = formatGooseLiveActivityForStorage(activity);
      const signature = JSON.stringify({
        activity: safeActivity,
        toolCalls: safeToolCalls.map((toolCall: any) => ({
          id: toolCall.id,
          name: toolCall.name,
          status: toolCall.status,
          latencyMs: toolCall.latencyMs,
          hasResult: Boolean(toolCall.result),
        })),
      });
      if (
        signature === lastLiveProgressSignature &&
        now - lastLiveProgressWriteAt < liveToolProgressMinIntervalMs
      ) {
        return;
      }
      lastLiveProgressSignature = signature;
      lastLiveProgressWriteAt = now;
      liveProgressWriteChain = liveProgressWriteChain
        .catch(() => undefined)
        .then(async () => {
          if (liveProgressClosed) return;
          const current = await components
            .knex('ask_plus_message')
            .where({ id: assistantMessageId, session_id: sessionId })
            .first('artifacts');
          if (liveProgressClosed) return;
          const artifacts = readArtifactsObject(current?.artifacts);
          const nextArtifacts = mergeAskPlusLiveProgressArtifacts({
            artifacts,
            liveActivity: safeActivity,
            toolCalls: safeToolCalls,
          });
          if (!nextArtifacts) return;
          if (liveProgressClosed) return;
          await components
            .knex('ask_plus_message')
            .where({ id: assistantMessageId, session_id: sessionId })
            .update({
              artifacts: serializeArtifacts(nextArtifacts),
              updated_at: components.knex.fn.now(),
            });
        });
      await liveProgressWriteChain;
    };
    const answer = await callNativeGoose(payload, {
      onActivity: writeLiveProgress,
    });
    liveProgressClosed = true;
    const finishedAt = new Date();
    if (askPlusCancelledSessions.has(sessionId)) {
      askPlusCancelledSessions.delete(sessionId);
      return;
    }
    const registeredArtifacts = await registerToolArtifacts({
      knex: components.knex,
      projectId,
      userId,
      userEmail,
      sessionId,
      executionId,
      messageId: assistantMessageId,
      answer,
    });
    const answerForStorage = stripLargeArtifactPayloads(answer);
    const storedGooseSessionId = await updateSessionGooseSessionId(
      sessionId,
      answer.gooseSessionId,
    );
    await createToolExecutionLogs(
      components.knex,
      summarizeToolCallsForLog({
        executionId,
        projectId,
        userId,
        userEmail,
        toolCalls: answer.toolCalls || [],
      }),
    ).catch((error: any) => {
      console.warn(
        'Ask+ tool execution log write skipped:',
        error?.message || error,
      );
    });
    const runtimeInspection = await inspectAskPlusRuntime({
      sessionId,
      runtimeKey: payload.runtimeKey,
      tail: 100,
    }).catch(() => null);
    await components
      .knex('ask_plus_message')
      .where({ id: assistantMessageId, session_id: sessionId })
      .update({
        content: sanitizePostgresText(
          stripThinking(answer.answer) || '分析助手未返回回答',
        ),
        artifacts: serializeArtifacts({
          ...answerForStorage,
          artifacts: registeredArtifacts.map((artifact) => ({
            ...toStoredArtifactRef(artifact),
          })),
          executionId,
          runtimeStartupMetrics,
          runtimeInspection,
          processing: false,
          status: 'FINISHED',
        }),
        updated_at: components.knex.fn.now(),
      });
    await upsertAskExecution(components.knex, {
      projectId,
      userId,
      userEmail,
      executorType: 'ANALYST',
      status: 'SUCCEEDED',
      traceId: answer.traceId,
      sourceType: 'ask_plus_message',
      sourceId: assistantMessageId,
      askPlusSessionId: sessionId,
      askPlusMessageId: assistantMessageId,
      outputArtifacts: {
        answer: sanitizePostgresText(stripThinking(answer.answer)),
        gooseSessionId: storedGooseSessionId || undefined,
        skippedGooseSessionId:
          answer.gooseSessionId && !storedGooseSessionId
            ? answer.gooseSessionId
            : undefined,
        runtimeMode: answer.runtimeMode,
        runtimeKey: answer.trace?.runtimeKey,
        runtimeStartupMetrics,
        runtimeInspection,
        liveActivity: answer.liveActivity,
        createdSession: answer.trace?.createdSession,
        loadedSession: answer.trace?.loadedSession,
        sql: answer.sql,
        chartSchema: answer.chartSchema,
        chartType: answer.chartType,
        toolCallCount: answer.toolCalls?.length || 0,
        artifactCount: (answer.toolCalls || []).reduce(
          (count: number, toolCall: any) =>
            count + (toolCall?.result?.data?.artifacts?.length || 0),
          0,
        ),
        artifactIds: registeredArtifacts.map((artifact) => artifact.id),
        artifacts: registeredArtifacts.map(toStoredArtifactRef),
      },
      latencyMs: finishedAt.getTime() - startedAt.getTime(),
      finishedAt,
    });
    await components
      .knex('ask_plus_session')
      .where({ id: sessionId })
      .whereNot({ status: 'CLOSED' })
      .update({
        title: [
          '新的分析助手会话',
          ['新的 ', 'Ask', '+ 会话'].join(''),
        ].includes(originalTitle)
          ? (content || attachments[0]?.filename || '附件分析').slice(0, 40)
          : originalTitle,
        runtime_status: 'NATIVE_GOOSE_RUNNING',
        last_active_at: components.knex.fn.now(),
        updated_at: components.knex.fn.now(),
      });
  } catch (error: any) {
    liveProgressClosed = true;
    const finishedAt = new Date();
    const executionError = formatAskPlusExecutionError(error);
    if (askPlusCancelledSessions.has(sessionId)) {
      askPlusCancelledSessions.delete(sessionId);
      return;
    }
    const runtimeInspection = await inspectAskPlusRuntime({
      sessionId,
      runtimeKey,
      tail: 100,
    }).catch(() => null);
    await components
      .knex('ask_plus_message')
      .where({ id: assistantMessageId, session_id: sessionId })
      .update({
        content: sanitizePostgresText(`分析助手执行失败：${executionError}`),
        artifacts: serializeArtifacts({
          executionId,
          runtimeStartupMetrics,
          runtimeInspection,
          processing: false,
          status: 'FAILED',
          error: executionError,
        }),
        updated_at: components.knex.fn.now(),
      });
    await upsertAskExecution(components.knex, {
      projectId,
      userId,
      userEmail,
      executorType: 'ANALYST',
      status: 'FAILED',
      sourceType: 'ask_plus_message',
      sourceId: assistantMessageId,
      askPlusSessionId: sessionId,
      askPlusMessageId: assistantMessageId,
      error: { message: executionError, rawMessage: formatError(error) },
      outputArtifacts: { runtimeStartupMetrics, runtimeInspection },
      latencyMs: finishedAt.getTime() - startedAt.getTime(),
      finishedAt,
    });
    const nextRuntimeStatus =
      runtimeStatusAfterExecutionError(runtimeInspection);
    await components
      .knex('ask_plus_session')
      .where({ id: sessionId })
      .whereNot({ status: 'CLOSED' })
      .update({
        ...(nextRuntimeStatus ? { runtime_status: nextRuntimeStatus } : {}),
        last_active_at: components.knex.fn.now(),
        updated_at: components.knex.fn.now(),
      });
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
};

const compactStorageText = (value: any, limit = 1200) => {
  if (value === undefined || value === null) return value;
  const text =
    typeof value === 'string'
      ? value
      : (() => {
          try {
            return JSON.stringify(value);
          } catch {
            return String(value);
          }
        })();
  if (text.length <= limit) return value;
  return `${text.slice(0, limit)}... [已截断 ${text.length - limit} 字符]`;
};

const compactStorageObject = (value: any, limit = 1600) => {
  if (!value || typeof value !== 'object') return compactStorageText(value);
  const compacted: Record<string, any> = {};
  Object.entries(value).forEach(([key, item]) => {
    if (
      [
        'content',
        'contentBase64',
        'data',
        'html',
        'text',
        'raw',
        'rows',
        'records',
        'buffer',
        'base64',
      ].includes(key)
    ) {
      compacted[key] = compactStorageText(item, limit);
      return;
    }
    compacted[key] =
      item && typeof item === 'object'
        ? compactStorageText(item, limit)
        : compactStorageText(item, limit);
  });
  return compacted;
};

const compactToolArtifact = (artifact: any) => {
  if (!artifact || typeof artifact !== 'object') return artifact;
  const {
    id,
    artifactId,
    kind,
    filename,
    name,
    mimeType,
    size,
    downloadUrl,
    path,
    storageKey,
  } = artifact;
  return {
    id,
    artifactId,
    kind,
    filename,
    name,
    mimeType,
    size,
    downloadUrl,
    path,
    storageKey,
  };
};

const compactToolCallForStorage = (toolCall: any) => {
  if (!toolCall || typeof toolCall !== 'object') return toolCall;
  const resultData = toolCall.result?.data || {};
  return {
    id: toolCall.id,
    toolCallId: toolCall.toolCallId,
    name: toolCall.name,
    title: toolCall.title,
    kind: toolCall.kind,
    status: toolCall.status,
    providerId: toolCall.providerId,
    extensionName: toolCall.extensionName,
    startedAt: toolCall.startedAt,
    finishedAt: toolCall.finishedAt,
    latencyMs: toolCall.latencyMs,
    durationMs: toolCall.durationMs,
    arguments: compactStorageObject(
      toolCall.arguments || toolCall.rawInput || toolCall.input,
      1200,
    ),
    rawInput: undefined,
    result: toolCall.result
      ? {
          ok: toolCall.result.ok,
          error: compactStorageText(toolCall.result.error, 1200),
          data: {
            summary: compactStorageText(
              resultData.summary ||
                resultData.message ||
                resultData.description ||
                resultData.preview ||
                resultData.output,
              1600,
            ),
            sql: compactStorageText(resultData.sql, 2400),
            rowCount: resultData.rowCount,
            columns: Array.isArray(resultData.columns)
              ? resultData.columns.slice(0, 80)
              : resultData.columns,
            artifacts: Array.isArray(resultData.artifacts)
              ? resultData.artifacts.map(compactToolArtifact)
              : resultData.artifacts,
          },
        }
      : undefined,
  };
};

const stripLargeArtifactPayloads = (answer: any) => {
  if (!answer || typeof answer !== 'object') return answer;
  return {
    ...answer,
    toolCalls: Array.isArray(answer.toolCalls)
      ? answer.toolCalls.map(compactToolCallForStorage)
      : answer.toolCalls,
  };
};
