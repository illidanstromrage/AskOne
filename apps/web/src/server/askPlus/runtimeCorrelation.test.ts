import { buildRuntimeCorrelation } from './runtimeCorrelation';

describe('ask plus runtime correlation', () => {
  test('links messages, executions, tool logs, and artifacts', () => {
    const result = buildRuntimeCorrelation({
      sessions: [{ id: 's1' }],
      messages: [
        {
          id: 'm-user',
          session_id: 's1',
          role: 'user',
          content: '分析收入',
          created_at: '2026-05-28T01:00:00.000Z',
        },
        {
          id: 'm-ai',
          session_id: 's1',
          role: 'assistant',
          content: '收入上涨',
          artifacts: JSON.stringify({ status: 'FINISHED' }),
          created_at: '2026-05-28T01:00:01.000Z',
          updated_at: '2026-05-28T01:00:05.000Z',
        },
      ],
      executions: [
        {
          id: 'e1',
          ask_plus_message_id: 'm-ai',
          status: 'SUCCEEDED',
          latency_ms: 4000,
          input_context: JSON.stringify({
            question: '分析收入',
            runtimeKey: 'rk1',
          }),
          output_artifacts: JSON.stringify({ toolCallCount: 2 }),
          started_at: '2026-05-28T01:00:01.000Z',
          finished_at: '2026-05-28T01:00:05.000Z',
        },
      ],
      toolLogs: [
        {
          execution_id: 'e1',
          tool_id: 'askdata.query',
          tool_name: 'askdata.query',
          status: 'SUCCEEDED',
          created_at: '2026-05-28T01:00:02.000Z',
        },
      ],
      artifacts: [
        {
          message_id: 'm-ai',
          kind: 'chart',
          filename: 'chart.png',
          mime_type: 'image/png',
          status: 'READY',
          created_at: '2026-05-28T01:00:04.000Z',
        },
      ],
    });

    expect(result.totals).toMatchObject({
      sessionCount: 1,
      messageCount: 2,
      executionCount: 1,
      toolCallCount: 1,
      artifactCount: 1,
    });
    expect(result.latestStep).toMatchObject({
      messageId: 'm-ai',
      executionId: 'e1',
      status: 'SUCCEEDED',
      question: '分析收入',
      runtimeKey: 'rk1',
      toolCallCount: 1,
      artifactCount: 1,
    });
    expect(result.timeline.map((item) => item.type)).toEqual([
      'artifact',
      'tool_call',
      'assistant_message',
      'user_prompt',
    ]);
  });

  test('marks failed tool calls and execution errors', () => {
    const result = buildRuntimeCorrelation({
      messages: [
        {
          id: 'm-ai',
          session_id: 's1',
          role: 'assistant',
          content: '失败',
          artifacts: { status: 'FAILED' },
          created_at: '2026-05-28T01:00:01.000Z',
        },
      ],
      executions: [
        {
          id: 'e1',
          ask_plus_message_id: 'm-ai',
          status: 'FAILED',
          error: JSON.stringify({ message: '权限不足' }),
        },
      ],
      toolLogs: [
        {
          execution_id: 'e1',
          tool_id: 'askdata.query',
          tool_name: 'askdata.query',
          status: 'FAILED',
        },
      ],
    });

    expect(result.totals.failedExecutionCount).toBe(1);
    expect(result.totals.failedToolCallCount).toBe(1);
    expect(result.latestStep).toMatchObject({
      status: 'FAILED',
      failedToolCallCount: 1,
      error: '权限不足',
    });
  });

  test('summarizes enterprise artifact kinds and failed tool calls', () => {
    const result = buildRuntimeCorrelation({
      sessions: [{ id: 's1', runtime_status: 'READY' }],
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          artifacts: JSON.stringify({ status: 'FINISHED' }),
          created_at: '2026-05-30T00:00:00.000Z',
        },
      ],
      executions: [
        {
          id: 'e1',
          ask_plus_message_id: 'm1',
          status: 'SUCCEEDED',
          output_artifacts: JSON.stringify({ toolCallCount: 2 }),
        },
      ],
      toolLogs: [
        {
          id: 't1',
          execution_id: 'e1',
          tool_name: 'askdata.python',
          status: 'SUCCEEDED',
          created_at: '2026-05-30T00:00:01.000Z',
        },
        {
          id: 't2',
          execution_id: 'e1',
          tool_name: 'askdata.query',
          status: 'FAILED',
          created_at: '2026-05-30T00:00:02.000Z',
        },
      ],
      artifacts: [
        {
          id: 'art_xlsx',
          message_id: 'm1',
          kind: 'xlsx',
          filename: 'analysis.xlsx',
          mime_type:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          status: 'READY',
          created_at: '2026-05-30T00:00:03.000Z',
        },
        {
          id: 'art_pptx',
          message_id: 'm1',
          kind: 'pptx',
          filename: 'deck.pptx',
          mime_type:
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          status: 'READY',
          created_at: '2026-05-30T00:00:04.000Z',
        },
      ],
    } as any);

    expect(result.totals.artifactKinds).toEqual(['pptx', 'xlsx']);
    expect(result.totals.failedToolCallCount).toBe(1);
    expect(result.latestStep.artifactKinds).toEqual(['pptx', 'xlsx']);
  });
});
