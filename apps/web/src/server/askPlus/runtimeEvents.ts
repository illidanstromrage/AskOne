import { Knex } from 'knex';

type RuntimeEventInput = {
  projectId: number;
  userId?: string;
  userEmail?: string;
  sessionId?: string;
  runtimeKey?: string;
  containerName?: string;
  eventType: 'prewarm' | 'interactive_start' | 'touch' | 'recycle';
  metrics?: Record<string, any> | null;
};

const newId = () =>
  `apr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

export const recordAskPlusRuntimeEvent = async (
  knex: Knex,
  input: RuntimeEventInput,
) => {
  const metrics = input.metrics || {};
  if (!input.runtimeKey && !metrics.runtimeKey) return null;
  const [created] = await knex('ask_plus_runtime_event')
    .insert({
      id: newId(),
      project_id: input.projectId,
      user_id: input.userId || null,
      user_email: input.userEmail || null,
      session_id: input.sessionId || null,
      runtime_key: input.runtimeKey || metrics.runtimeKey,
      container_name: input.containerName || null,
      event_type: input.eventType,
      reason: metrics.reason || input.eventType,
      created: Boolean(metrics.created),
      reused: Boolean(metrics.reused),
      was_prewarmed: Boolean(metrics.wasPrewarmed),
      total_ms:
        metrics.totalMs === undefined || metrics.totalMs === null
          ? null
          : Number(metrics.totalMs),
      metrics,
      created_at: knex.fn.now(),
    })
    .returning('*');
  return created;
};

export const summarizeRuntimeEventRows = (rows: any[]) => {
  const total = rows.length;
  const prewarm = rows.filter((item: any) => item.event_type === 'prewarm');
  const interactive = rows.filter(
    (item: any) => item.event_type === 'interactive_start',
  );
  const avg = (items: any[]) => {
    const values = items
      .map((item) => Number(item.total_ms))
      .filter((value) => Number.isFinite(value));
    if (!values.length) return null;
    return Math.round(
      values.reduce((sum, value) => sum + value, 0) / values.length,
    );
  };
  const percentile = (items: any[], p: number) => {
    const values = items
      .map((item) => Number(item.total_ms))
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
    if (!values.length) return null;
    const index = Math.min(
      values.length - 1,
      Math.max(0, Math.ceil((p / 100) * values.length) - 1),
    );
    return values[index];
  };
  const prewarmedReuseCount = interactive.filter(
    (item: any) => item.was_prewarmed,
  ).length;
  const slowInteractiveStartCount = interactive.filter(
    (item: any) => Number(item.total_ms || 0) >= 10000,
  ).length;

  return {
    total,
    prewarmCount: prewarm.length,
    interactiveStartCount: interactive.length,
    prewarmedReuseCount,
    prewarmedReuseRate: interactive.length
      ? Math.round((prewarmedReuseCount / interactive.length) * 100)
      : null,
    slowInteractiveStartCount,
    avgPrewarmMs: avg(prewarm),
    avgInteractiveStartMs: avg(interactive),
    p95InteractiveStartMs: percentile(interactive, 95),
  };
};

export const summarizeAskPlusRuntimeEvents = async ({
  knex,
  projectId,
  limit = 20,
}: {
  knex: Knex;
  projectId?: number;
  limit?: number;
}) => {
  const rows = await knex('ask_plus_runtime_event')
    .modify((query) => {
      if (projectId) query.where({ project_id: projectId });
    })
    .orderBy('created_at', 'desc')
    .limit(Math.min(Math.max(Number(limit) || 20, 1), 100));

  return {
    items: rows,
    summary: summarizeRuntimeEventRows(rows),
  };
};
