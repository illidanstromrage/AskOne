import knex, { Knex } from 'knex';
import {
  SOURCE_ROW_LIMIT,
  buildAskOneUsageAnalytics,
  loadAskOneUsageAnalytics,
  resolveUsageAnalyticsRange,
} from './usageAnalytics';

const createAnalyticsDatabase = async () => {
  const db = knex({
    client: 'better-sqlite3',
    connection: { filename: ':memory:' },
    useNullAsDefault: true,
  });
  await db.schema.createTable('project', (table) => {
    table.integer('id').primary();
    table.string('display_name');
    table.string('type');
    table.string('created_at');
  });
  await db.schema.createTable('api_history', (table) => {
    table.string('id').primary();
    table.integer('project_id');
    table.string('api_type');
    table.string('thread_id');
    table.text('request_payload');
    table.text('response_payload');
    table.integer('status_code');
    table.integer('duration_ms');
    table.string('created_at');
    table.string('updated_at');
  });
  await db.schema.createTable('ask_execution', (table) => {
    table.string('id').primary();
    table.integer('project_id');
    table.string('user_id');
    table.string('user_email');
    table.string('executor_type');
    table.string('status');
    table.string('trace_id');
    table.integer('thread_id');
    table.integer('thread_response_id');
    table.string('ask_plus_session_id');
    table.string('ask_plus_message_id');
    table.text('input_context');
    table.text('output_artifacts');
    table.text('error');
    table.integer('latency_ms');
    table.string('started_at');
    table.string('finished_at');
    table.string('created_at');
    table.string('updated_at');
  });
  await db.schema.createTable('ask_plus_session', (table) => {
    table.string('id').primary();
    table.integer('project_id');
    table.string('user_id');
    table.string('user_email');
    table.string('status');
    table.string('runtime_status');
    table.string('llm_profile');
    table.string('last_active_at');
    table.string('created_at');
    table.string('updated_at');
  });
  await db.schema.createTable('ask_plus_message', (table) => {
    table.string('id').primary();
    table.string('session_id');
    table.string('role');
    table.text('content');
    table.text('artifacts');
    table.string('created_at');
    table.string('updated_at');
  });
  await db.schema.createTable('tool_execution_log', (table) => {
    table.string('id').primary();
    table.string('execution_id');
    table.integer('project_id');
    table.string('user_id');
    table.string('user_email');
    table.string('tool_id');
    table.string('tool_name');
    table.string('provider_id');
    table.string('provider_version');
    table.string('status');
    table.integer('latency_ms');
    table.text('output_artifact_ids');
    table.text('error');
    table.string('created_at');
    table.string('updated_at');
  });
  await db.schema.createTable('artifact', (table) => {
    table.string('id').primary();
    table.integer('project_id');
    table.string('user_id');
    table.string('user_email');
    table.string('session_id');
    table.string('execution_id');
    table.string('message_id');
    table.string('kind');
    table.string('filename');
    table.string('mime_type');
    table.integer('size');
    table.string('status');
    table.string('created_at');
    table.string('updated_at');
  });
  return db;
};

describe('AskOne usage analytics', () => {
  test('aggregates question, token, project, user, API and tool usage across channels', () => {
    const analytics = buildAskOneUsageAnalytics({
      projects: [
        {
          id: 1,
          display_name: '销售经营',
          type: 'postgres',
          created_at: '2026-06-01T00:00:00.000Z',
        },
        {
          id: 2,
          display_name: '财务分析',
          type: 'mysql',
          created_at: '2026-06-02T00:00:00.000Z',
        },
      ],
      apiHistory: [
        {
          id: 'api_1',
          project_id: 1,
          api_type: 'GENERATE_SQL',
          status_code: 200,
          duration_ms: 1200,
          response_payload: {
            usage: {
              prompt_tokens: 100,
              completion_tokens: 50,
              total_tokens: 150,
            },
          },
          created_at: '2026-06-10T09:00:00.000Z',
        },
        {
          id: 'api_2',
          project_id: 2,
          api_type: 'RUN_SQL',
          status_code: 500,
          duration_ms: 300,
          created_at: '2026-06-10T10:00:00.000Z',
        },
      ],
      askExecutions: [
        {
          id: 'aex_fast',
          project_id: 1,
          user_id: 'u1',
          user_email: 'analyst@example.com',
          executor_type: 'FAST_ASK',
          status: 'SUCCEEDED',
          latency_ms: 2000,
          output_artifacts: {
            tokenUsage: { inputTokens: 80, outputTokens: 20 },
          },
          created_at: '2026-06-10T11:00:00.000Z',
        },
        {
          id: 'aex_deep',
          project_id: 1,
          user_id: 'u2',
          user_email: 'owner@example.com',
          executor_type: 'ANALYST',
          status: 'FAILED',
          latency_ms: 5000,
          ask_plus_message_id: 'msg_2',
          output_artifacts: {
            liveActivity: {
              contextUsage: {
                accumulatedInputTokens: 300,
                accumulatedOutputTokens: 50,
              },
            },
          },
          created_at: '2026-06-11T11:00:00.000Z',
        },
      ],
      askPlusMessages: [
        {
          id: 'msg_1',
          project_id: 1,
          user_id: 'u2',
          user_email: 'owner@example.com',
          role: 'user',
          content: '做一个季度经营分析',
          created_at: '2026-06-11T09:00:00.000Z',
        },
        {
          id: 'msg_2',
          project_id: 1,
          user_id: 'u2',
          user_email: 'owner@example.com',
          role: 'user',
          content: '继续拆一下异常门店',
          created_at: '2026-06-11T10:00:00.000Z',
        },
      ],
      toolLogs: [
        {
          id: 'tel_1',
          execution_id: 'aex_deep',
          project_id: 1,
          user_email: 'owner@example.com',
          tool_id: 'askdata.query',
          tool_name: 'askdata.query',
          provider_id: 'askone',
          status: 'SUCCEEDED',
          latency_ms: 600,
          output_artifact_ids: ['art_table'],
          created_at: '2026-06-11T11:10:00.000Z',
        },
        {
          id: 'tel_2',
          execution_id: 'aex_deep',
          project_id: 1,
          user_email: 'owner@example.com',
          tool_id: 'python',
          tool_name: 'python',
          provider_id: 'runtime',
          status: 'FAILED',
          latency_ms: 900,
          created_at: '2026-06-11T11:11:00.000Z',
        },
      ],
      artifacts: [
        {
          id: 'art_table',
          project_id: 1,
          user_email: 'owner@example.com',
          kind: 'table',
          size: 2048,
          status: 'READY',
          created_at: '2026-06-11T11:12:00.000Z',
        },
      ],
    });

    expect(analytics.totals).toMatchObject({
      questions: 3,
      askLiteQuestions: 1,
      deepAnalysisQuestions: 2,
      apiCalls: 2,
      successfulApiCalls: 1,
      failedApiCalls: 1,
      executions: 2,
      successfulExecutions: 1,
      failedExecutions: 1,
      activeProjects: 2,
      activeUsers: 2,
      toolCalls: 2,
      failedToolCalls: 1,
      artifacts: 1,
    });
    expect(analytics.totals.successRate).toBe(50);
    expect(analytics.totals.avgLatencyMs).toBe(3500);
    expect(analytics.totals.tokens).toMatchObject({
      input: 480,
      output: 120,
      total: 600,
      recordsWithUsage: 3,
      measuredRecords: 4,
      coverageRate: 75,
    });
    expect(analytics.modes.map((item) => item.key)).toEqual([
      'ask_lite',
      'deep_analysis',
      'api',
    ]);
    expect(analytics.byProject[0]).toMatchObject({
      projectId: 1,
      projectName: '销售经营',
      questions: 3,
      users: 2,
      tokens: 600,
      toolCalls: 2,
      artifacts: 1,
    });
    expect(analytics.byUser[0]).toMatchObject({
      userEmail: 'owner@example.com',
      questions: 2,
      projects: 1,
      executions: 1,
      toolCalls: 2,
    });
    expect(analytics.topTools[0]).toMatchObject({
      toolName: 'askdata.query',
      calls: 1,
      successfulCalls: 1,
      artifactCount: 1,
    });
    expect(analytics.apiTypes).toEqual([
      expect.objectContaining({
        apiType: 'GENERATE_SQL',
        calls: 1,
        successRate: 100,
      }),
      expect.objectContaining({
        apiType: 'RUN_SQL',
        calls: 1,
        successRate: 0,
      }),
    ]);
    expect(analytics.trends).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          date: '2026-06-10',
          apiCalls: 2,
          askLiteQuestions: 1,
          tokens: 250,
        }),
        expect.objectContaining({
          date: '2026-06-11',
          deepAnalysisQuestions: 2,
          failedExecutions: 1,
          toolCalls: 2,
          artifacts: 1,
        }),
      ]),
    );
  });

  test('keeps token coverage explicit when usage payloads are missing', () => {
    const analytics = buildAskOneUsageAnalytics({
      projects: [{ id: 9, display_name: '空项目', type: 'postgres' }],
      apiHistory: [
        {
          id: 'api_missing_usage',
          project_id: 9,
          api_type: 'ASK',
          status_code: 200,
          duration_ms: 100,
          created_at: '2026-06-12T09:00:00.000Z',
        },
      ],
      askExecutions: [
        {
          id: 'aex_missing_usage',
          project_id: 9,
          user_email: 'viewer@example.com',
          executor_type: 'FAST_ASK',
          status: 'SUCCEEDED',
          latency_ms: 100,
          created_at: '2026-06-12T09:01:00.000Z',
        },
      ],
      askPlusMessages: [],
      toolLogs: [],
      artifacts: [],
    });

    expect(analytics.totals.questions).toBe(1);
    expect(analytics.totals.tokens).toMatchObject({
      input: 0,
      output: 0,
      total: 0,
      recordsWithUsage: 0,
      measuredRecords: 2,
      coverageRate: 0,
    });
    expect(analytics.health.notes).toEqual(
      expect.arrayContaining([
        '部分调用缺少 Token usage，统计只展示已采集记录。',
      ]),
    );
  });

  test('exposes source truncation metadata for sampled analytics views', () => {
    const analytics = buildAskOneUsageAnalytics({
      projects: [],
      apiHistory: [],
      sourceMeta: {
        limit: SOURCE_ROW_LIMIT,
        truncatedSources: ['apiHistory', 'askExecutions'],
      },
    });

    expect(analytics.health).toMatchObject({
      sourceLimit: SOURCE_ROW_LIMIT,
      isTruncated: true,
      truncatedSources: ['apiHistory', 'askExecutions'],
    });
    expect(analytics.health.notes).toEqual(
      expect.arrayContaining([
        '部分统计来源超过 5,000 行，当前展示为最近记录抽样。',
      ]),
    );
  });

  test('uses terminal executions for success rate and ignores anonymous trend users', () => {
    const analytics = buildAskOneUsageAnalytics({
      projects: [{ id: 1, display_name: '销售经营' }],
      askExecutions: [
        {
          id: 'aex_success',
          project_id: 1,
          user_email: 'owner@example.com',
          executor_type: 'ANALYST',
          status: 'SUCCEEDED',
          created_at: '2026-06-13T09:00:00.000Z',
        },
        {
          id: 'aex_failed',
          project_id: 1,
          user_email: 'owner@example.com',
          executor_type: 'ANALYST',
          status: 'FAILED',
          created_at: '2026-06-13T10:00:00.000Z',
        },
        {
          id: 'aex_running_without_user',
          project_id: 1,
          executor_type: 'ANALYST',
          status: 'RUNNING',
          created_at: '2026-06-13T11:00:00.000Z',
        },
      ],
    });

    expect(analytics.totals).toMatchObject({
      executions: 3,
      successfulExecutions: 1,
      failedExecutions: 1,
      runningExecutions: 1,
      terminalExecutions: 2,
      successRate: 50,
      activeUsers: 1,
    });
    expect(analytics.trends).toEqual([
      expect.objectContaining({
        date: '2026-06-13',
        executions: 3,
        failedExecutions: 1,
        users: 1,
      }),
    ]);
    expect(analytics.byProject[0]).toMatchObject({
      executions: 3,
      terminalExecutions: 2,
      runningExecutions: 1,
      successRate: 50,
    });
    expect(analytics.byUser[0]).toMatchObject({
      executions: 2,
      terminalExecutions: 2,
      runningExecutions: 0,
      successRate: 50,
    });
  });

  test('separates generated result artifacts from uploaded and failed artifacts', () => {
    const analytics = buildAskOneUsageAnalytics({
      projects: [{ id: 1, display_name: '销售经营' }],
      artifacts: [
        {
          id: 'art_ready_table',
          project_id: 1,
          user_email: 'owner@example.com',
          kind: 'table',
          size: 2048,
          status: 'READY',
          created_at: '2026-06-14T09:00:00.000Z',
        },
        {
          id: 'art_upload',
          project_id: 1,
          user_email: 'owner@example.com',
          kind: 'upload',
          size: 1024,
          status: 'READY',
          created_at: '2026-06-14T09:01:00.000Z',
        },
        {
          id: 'art_failed_report',
          project_id: 1,
          user_email: 'owner@example.com',
          kind: 'report',
          size: 4096,
          status: 'FAILED',
          created_at: '2026-06-14T09:02:00.000Z',
        },
      ],
    });

    expect(analytics.totals).toMatchObject({
      artifacts: 1,
      generatedArtifacts: 1,
      uploadedArtifacts: 1,
      failedArtifacts: 1,
      artifactBytes: 2048,
      uploadedArtifactBytes: 1024,
    });
    expect(analytics.byProject[0]).toMatchObject({
      projectId: 1,
      artifacts: 1,
      generatedArtifacts: 1,
      uploadedArtifacts: 1,
      failedArtifacts: 1,
      artifactBytes: 2048,
    });
    expect(analytics.byUser[0]).toMatchObject({
      userEmail: 'owner@example.com',
      artifacts: 1,
      generatedArtifacts: 1,
      uploadedArtifacts: 1,
      failedArtifacts: 1,
    });
  });

  test('loads active Ask+ sessions by last active time rather than creation time', async () => {
    const db: Knex = await createAnalyticsDatabase();
    try {
      await db('project').insert({
        id: 1,
        display_name: '销售经营',
        type: 'postgres',
        created_at: '2026-01-01T00:00:00.000Z',
      });
      await db('ask_plus_session').insert({
        id: 'apx_old_created_recent_active',
        project_id: 1,
        user_id: 'u1',
        user_email: 'owner@example.com',
        status: 'ACTIVE',
        runtime_status: 'NATIVE_GOOSE_RUNNING',
        llm_profile: 'default_generation',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-06-14T10:00:00.000Z',
        last_active_at: '2026-06-14T10:00:00.000Z',
      });

      const analytics = await loadAskOneUsageAnalytics({
        knex: db,
        range: resolveUsageAnalyticsRange(
          '7d',
          new Date('2026-06-15T12:00:00.000Z'),
        ),
      });

      expect(analytics.totals).toMatchObject({
        sessions: 1,
        deepAnalysisSessions: 1,
        activeProjects: 1,
        activeUsers: 1,
      });
      expect(analytics.byProject[0]).toMatchObject({
        projectId: 1,
        sessions: 1,
        lastActiveAt: '2026-06-14T10:00:00.000Z',
      });
    } finally {
      await db.destroy();
    }
  });
});
