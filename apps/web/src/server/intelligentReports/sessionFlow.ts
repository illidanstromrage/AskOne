import type { Knex } from 'knex';
import {
  appendAskExecutionAction,
  upsertAskExecution,
} from '@/server/askExecution';
import {
  buildAskPlusRuntimeKey,
  readProjectLlmProfile,
} from '@/server/askPlus/runtime';
import {
  sanitizePostgresText,
  serializePostgresJson,
} from '@/server/postgresSafe';
import { mergeIntelligentReportArtifacts } from '@/utils/intelligentReportSessionState';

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

type EnsureSessionInput = {
  knex: Knex;
  sessionId?: string;
  projectId: number;
  projectName?: string;
  user: {
    userId: string;
    email: string;
  };
};

type StartRunInput = EnsureSessionInput & {
  prompt: string;
};

type CompleteRunInput = {
  knex: Knex;
  sessionId: string;
  messageId: string;
  executionId: string;
  projectId: number;
  user: {
    userId: string;
    email: string;
  };
  prompt: string;
  sql: string;
  notes?: string;
  timings?: any;
};

type ActionUpdateInput = {
  knex: Knex;
  sessionId?: string;
  messageId?: string;
  executionId?: string;
  projectId: number;
  user: {
    userId: string;
    email: string;
  };
  action: string;
  actionStatus?: 'success' | 'failed';
  metadata?: Record<string, any>;
  patch: Record<string, any>;
  content?: string;
};

const updateAssistantArtifacts = async ({
  knex,
  sessionId,
  messageId,
  patch,
  content,
}: {
  knex: Knex;
  sessionId: string;
  messageId: string;
  patch: Record<string, any>;
  content?: string;
}) => {
  const message = await knex('ask_plus_message')
    .where({ id: messageId, session_id: sessionId, role: 'assistant' })
    .first('artifacts');
  if (!message) return null;
  const nextArtifacts = mergeIntelligentReportArtifacts(
    parseJson(message.artifacts),
    patch,
  );
  const [updated] = await knex('ask_plus_message')
    .where({ id: messageId, session_id: sessionId, role: 'assistant' })
    .update({
      ...(content !== undefined
        ? { content: sanitizePostgresText(content) }
        : {}),
      artifacts: serializePostgresJson(nextArtifacts),
      updated_at: knex.fn.now(),
    })
    .returning('*');
  return updated;
};

export const ensureIntelligentReportSession = async ({
  knex,
  sessionId,
  projectId,
  projectName,
  user,
}: EnsureSessionInput) => {
  if (sessionId) {
    const existing = await knex('ask_plus_session')
      .where({
        id: sessionId,
        user_email: user.email,
        project_id: projectId,
      })
      .first();
    if (existing) return existing;
  }

  const id = newId('apx');
  const llmProfile = await readProjectLlmProfile(projectId).catch(
    () => 'default_generation',
  );
  const title =
    [projectName, '智能报表'].filter(Boolean).join(' · ') || '智能报表';
  const [created] = await knex('ask_plus_session')
    .insert({
      id,
      goose_session_id: null,
      goose_runtime_key: buildAskPlusRuntimeKey({
        userId: user.userId,
        projectId,
        sessionId: id,
      }),
      user_id: user.userId,
      user_email: user.email,
      project_id: projectId,
      title: sanitizePostgresText(title).slice(0, 120),
      status: 'ACTIVE',
      runtime_status: 'NOT_STARTED',
      container_name: null,
      llm_profile: llmProfile,
      last_active_at: knex.fn.now(),
      created_at: knex.fn.now(),
      updated_at: knex.fn.now(),
    })
    .returning('*');
  return created;
};

export const startIntelligentReportRun = async ({
  knex,
  sessionId,
  projectId,
  projectName,
  user,
  prompt,
}: StartRunInput) => {
  const session = await ensureIntelligentReportSession({
    knex,
    sessionId,
    projectId,
    projectName,
    user,
  });
  const userMessageId = newId('apm');
  const assistantMessageId = newId('apm');

  await knex('ask_plus_message').insert([
    {
      id: userMessageId,
      session_id: session.id,
      role: 'user',
      content: sanitizePostgresText(prompt),
      artifacts: serializePostgresJson({
        source: 'intelligent_report',
        projectId,
      }),
      created_at: knex.fn.now(),
      updated_at: knex.fn.now(),
    },
    {
      id: assistantMessageId,
      session_id: session.id,
      role: 'assistant',
      content: '',
      artifacts: serializePostgresJson({
        kind: 'intelligent_report',
        prompt,
        projectId,
        status: 'RUNNING',
        stage: 'generating',
      }),
      created_at: knex.fn.now(),
      updated_at: knex.fn.now(),
    },
  ]);

  const execution = await upsertAskExecution(knex, {
    projectId,
    userId: user.userId,
    userEmail: user.email,
    executorType: 'ANALYST',
    status: 'RUNNING',
    sourceType: 'ask_plus_message',
    sourceId: assistantMessageId,
    askPlusSessionId: session.id,
    askPlusMessageId: assistantMessageId,
    inputContext: {
      feature: 'intelligent_report',
      phase: 'generate_sql',
      prompt,
      runtimeKey: session.goose_runtime_key,
    },
    startedAt: new Date(),
  });

  await updateAssistantArtifacts({
    knex,
    sessionId: session.id,
    messageId: assistantMessageId,
    patch: { executionId: execution.id },
  });

  return {
    session,
    messageId: assistantMessageId,
    executionId: execution.id,
  };
};

export const completeIntelligentReportRun = async ({
  knex,
  sessionId,
  messageId,
  executionId,
  projectId,
  user,
  prompt,
  sql,
  notes,
  timings,
}: CompleteRunInput) => {
  const updated = await updateAssistantArtifacts({
    knex,
    sessionId,
    messageId,
    content: notes
      ? `已生成智能报表 SQL：${sanitizePostgresText(notes).slice(0, 200)}`
      : '已生成智能报表 SQL，可继续预览数据或创建图表。',
    patch: {
      prompt,
      sql,
      notes,
      timings,
      status: 'FINISHED',
      stage: 'generated',
      executionId,
      runtimeMetrics: {
        generate: timings || null,
      },
    },
  });
  await upsertAskExecution(knex, {
    projectId,
    userId: user.userId,
    userEmail: user.email,
    executorType: 'ANALYST',
    status: 'SUCCEEDED',
    traceId: `intelligent-report:${sessionId}:${Date.now().toString(36)}`,
    sourceType: 'ask_plus_message',
    sourceId: messageId,
    askPlusSessionId: sessionId,
    askPlusMessageId: messageId,
    outputArtifacts: {
      feature: 'intelligent_report',
      phase: 'generate_sql',
      prompt,
      sql,
      notes,
      timings,
    },
    latencyMs: Number(timings?.totalMs || 0) || undefined,
    finishedAt: new Date(),
  });
  await knex('ask_plus_session').where({ id: sessionId }).update({
    last_active_at: knex.fn.now(),
    updated_at: knex.fn.now(),
  });
  return updated;
};

export const failIntelligentReportRun = async ({
  knex,
  sessionId,
  messageId,
  executionId,
  projectId,
  user,
  prompt,
  error,
  timings,
}: {
  knex: Knex;
  sessionId: string;
  messageId: string;
  executionId: string;
  projectId: number;
  user: { userId: string; email: string };
  prompt: string;
  error: string;
  timings?: any;
}) => {
  await updateAssistantArtifacts({
    knex,
    sessionId,
    messageId,
    content: `智能报表 SQL 生成失败：${sanitizePostgresText(error).slice(0, 300)}`,
    patch: {
      prompt,
      status: 'FAILED',
      stage: 'generating',
      error,
      executionId,
      runtimeMetrics: {
        generate: timings || null,
      },
    },
  });
  await upsertAskExecution(knex, {
    projectId,
    userId: user.userId,
    userEmail: user.email,
    executorType: 'ANALYST',
    status: 'FAILED',
    sourceType: 'ask_plus_message',
    sourceId: messageId,
    askPlusSessionId: sessionId,
    askPlusMessageId: messageId,
    error: { message: error },
    outputArtifacts: {
      feature: 'intelligent_report',
      phase: 'generate_sql',
      prompt,
      error,
      timings,
    },
    latencyMs: Number(timings?.totalMs || 0) || undefined,
    finishedAt: new Date(),
  });
};

export const updateIntelligentReportAction = async ({
  knex,
  sessionId,
  messageId,
  executionId,
  projectId,
  user,
  action,
  actionStatus = 'success',
  metadata,
  patch,
  content,
}: ActionUpdateInput) => {
  if (!sessionId || !messageId) return null;
  const updated = await updateAssistantArtifacts({
    knex,
    sessionId,
    messageId,
    patch,
    content,
  });
  if (executionId) {
    await appendAskExecutionAction(knex, {
      executionId,
      projectId,
      action,
      status: actionStatus,
      actorId: user.userId,
      actorEmail: user.email,
      resourceType: 'ask_plus_message',
      resourceId: messageId,
      metadata,
    });
  }
  await knex('ask_plus_session').where({ id: sessionId }).update({
    last_active_at: knex.fn.now(),
    updated_at: knex.fn.now(),
  });
  return updated;
};
