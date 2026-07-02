import { buildExecutionDetailSteps } from './executionDetail';

describe('execution detail steps', () => {
  test('builds timed tool steps and redacts sensitive values', () => {
    const steps = buildExecutionDetailSteps({
      toolLogs: [
        {
          id: 'tl_1',
          toolName: 'askdata.python',
          status: 'SUCCEEDED',
          latencyMs: 1500,
          createdAt: '2026-06-11T01:00:00.000Z',
          providerId: 'askdata.python:askone-mcp-server:0.1.0',
          argumentsSummary: {
            code: 'print("ok")',
            internalToken: 'secret-token',
            file: { contentBase64: 'YmFzZTY0' },
          },
          outputArtifactIds: ['art_1'],
        },
      ],
    });

    expect(steps).toEqual([
      expect.objectContaining({
        key: 'tl_1',
        kind: 'tool',
        title: '分析计算',
        status: 'SUCCEEDED',
        latencyMs: 1500,
        startedAt: '2026-06-11T01:00:00.000Z',
        finishedAt: '2026-06-11T01:00:01.500Z',
        provider: 'askdata.python:askone-mcp-server:0.1.0',
        outputArtifactIds: ['art_1'],
      }),
    ]);
    expect(steps[0].input).toMatchObject({
      codeSummary: 'print("ok")',
    });
  });

  test('includes stage details without exposing raw internals', () => {
    const steps = buildExecutionDetailSteps({
      stages: [
        {
          key: 'sql',
          label: '生成 SQL',
          status: 'SUCCESS',
          detail: '已生成可执行 SQL',
          meta: {
            latencyMs: 320,
            rowCount: 12,
            token: 'hidden',
          },
        },
      ],
    });

    expect(steps[0]).toMatchObject({
      key: 'stage:sql',
      kind: 'stage',
      title: '生成 SQL',
      status: 'SUCCESS',
      latencyMs: 320,
      summary: '已生成可执行 SQL',
      output: {
        rowCount: 12,
        token: '[REDACTED]',
      },
    });
  });

  test('does not present repeated execution latency as per-stage latency', () => {
    const steps = buildExecutionDetailSteps({
      executionLatencyMs: 9000,
      stages: [
        {
          key: 'plan',
          label: '规划',
          status: 'SUCCEEDED',
          meta: { latencyMs: 9000 },
        },
        {
          key: 'answer',
          label: '回答',
          status: 'SUCCEEDED',
          meta: { latencyMs: 9000 },
        },
      ],
      toolLogs: [
        {
          id: 'tl_1',
          toolName: 'askdata.query',
          status: 'SUCCEEDED',
          latencyMs: 350,
        },
      ],
    });

    expect(steps[0]).toMatchObject({
      kind: 'stage',
      latencyMs: null,
      output: expect.objectContaining({
        latencyNote: '单步耗时未上报，已展示整次执行耗时',
      }),
    });
    expect(steps[1].latencyMs).toBeNull();
    expect(steps[2]).toMatchObject({
      kind: 'tool',
      latencyMs: 350,
    });
  });

  test('orders details by observed time and does not invent tool latency', () => {
    const steps = buildExecutionDetailSteps({
      toolLogs: [
        {
          id: 'late',
          toolName: 'askone__python',
          status: 'FAILED',
          createdAt: '2026-06-11T01:00:05.000Z',
          argumentsSummary: {
            _execution: { order: 2, timingSource: 'tool-log-created-at' },
            code: 'raise ValueError("bad data")',
          },
          error: { message: 'ValueError: bad data' },
        },
        {
          id: 'early',
          toolName: 'askdata.query',
          status: 'SUCCEEDED',
          createdAt: '2026-06-11T01:00:01.000Z',
          latencyMs: 320,
          argumentsSummary: {
            _execution: { order: 1 },
            sql: 'select 1',
          },
        },
      ],
      executionStatus: 'SUCCEEDED',
    });

    expect(steps.map((step) => step.key)).toEqual(['early', 'late']);
    expect(steps[1]).toMatchObject({
      title: '分析计算',
      sequence: 2,
      latencyMs: null,
      impact:
        '该工具尝试失败，但本轮最终已完成；不会影响后续对话，可继续追问。',
    });
    expect(steps[1].timingNote).toBeUndefined();
    expect(steps[1].input).toEqual({
      codeSummary: 'raise ValueError("bad data")',
    });
  });

  test('marks recovered internal setup failures as non-key and avoids fake timing notes', () => {
    const steps = buildExecutionDetailSteps({
      toolLogs: [
        {
          id: 'load_skill_failed',
          toolName: 'load_skill',
          providerId: 'goose-acp',
          status: 'FAILED',
          createdAt: '2026-06-12T02:40:36.000Z',
          argumentsSummary: {
            _execution: { order: 1 },
          },
          error: { message: 'skill not found' },
        },
        {
          id: 'query_ok',
          toolName: 'askdata.query',
          status: 'SUCCEEDED',
          createdAt: '2026-06-12T02:40:40.000Z',
          latencyMs: 480,
          argumentsSummary: {
            _execution: { order: 2 },
            sql: 'select 1',
          },
        },
      ],
      executionStatus: 'SUCCEEDED',
    });

    expect(steps[0]).toMatchObject({
      key: 'load_skill_failed',
      title: 'load_skill',
      status: 'FAILED',
      latencyMs: null,
      isKeyStep: false,
    });
    expect(steps[0].timingNote).toBeUndefined();
    expect(steps[1]).toMatchObject({
      key: 'query_ok',
      title: '查询数据',
      isKeyStep: true,
    });
  });
});
