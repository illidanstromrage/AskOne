import {
  serializeToolExecutionLogJson,
  summarizeToolCallsForLog,
} from './toolExecutionLog';

describe('tool execution log summarizer', () => {
  test('keeps runtime governance snapshot with the tool log summary', () => {
    const governance = {
      riskLevel: 'L2',
      toolStatus: 'ACTIVE',
      requireConfirmation: false,
      timeoutMs: 90000,
      maxArtifactSizeMb: 24,
      providerId: 'askdata.query:askone-mcp-server:0.1.0',
      providerName: 'askone-mcp-server',
      providerStatus: 'ACTIVE',
    };

    expect(
      summarizeToolCallsForLog({
        executionId: 'exe_1',
        projectId: 23,
        userId: 'u1',
        userEmail: 'analyst@example.com',
        toolCalls: [
          {
            name: 'askdata.query',
            arguments: { sql: 'select 1' },
            result: {
              ok: true,
              governance,
              data: {
                artifacts: [{ artifactId: 'art_1' }],
              },
            },
          },
        ],
      }),
    ).toEqual([
      expect.objectContaining({
        executionId: 'exe_1',
        projectId: 23,
        toolId: 'askdata.query',
        providerId: 'askdata.query:askone-mcp-server:0.1.0',
        status: 'SUCCEEDED',
        outputArtifactIds: ['art_1'],
        argumentsSummary: {
          sql: 'select 1',
          _governance: governance,
          _execution: {
            order: 1,
            timingSource: 'goose-notification-order',
          },
        },
      }),
    ]);
  });

  test('extracts output artifact ids from id and artifactId fields', () => {
    const rows = summarizeToolCallsForLog({
      executionId: 'e1',
      projectId: 23,
      userId: 'u1',
      userEmail: 'u@example.com',
      toolCalls: [
        {
          name: 'askdata.python',
          status: 'SUCCEEDED',
          result: {
            data: {
              artifacts: [
                { id: 'art_from_id' },
                { artifactId: 'art_from_key' },
              ],
            },
          },
        },
      ],
    } as any);

    expect(rows[0].outputArtifactIds).toEqual(['art_from_id', 'art_from_key']);
  });

  test('keeps tool timing metadata for ordered execution timelines', () => {
    const rows = summarizeToolCallsForLog({
      executionId: 'e1',
      projectId: 23,
      userId: 'u1',
      userEmail: 'u@example.com',
      toolCalls: [
        {
          name: 'askdata.query',
          arguments: { sql: 'select 1' },
          startedAt: '2026-06-12T00:00:01.000Z',
          finishedAt: '2026-06-12T00:00:03.500Z',
          latencyMs: 2500,
          result: { ok: true, data: {} },
        },
      ],
    } as any);

    expect(rows[0]).toMatchObject({
      startedAt: '2026-06-12T00:00:01.000Z',
      finishedAt: '2026-06-12T00:00:03.500Z',
      latencyMs: 2500,
      argumentsSummary: {
        sql: 'select 1',
        _execution: {
          order: 1,
          timingSource: 'tool-call-started-at',
          startedAt: '2026-06-12T00:00:01.000Z',
          finishedAt: '2026-06-12T00:00:03.500Z',
        },
      },
    });
  });

  test('serializes tool log JSON without Postgres jsonb-unsafe unicode', () => {
    const json = serializeToolExecutionLogJson({
      'bad\u0000field': 'value\u0000with-null',
      loneHighSurrogate: 'bad\uD800text',
      loneLowSurrogate: 'bad\uDC00text',
      validPair: 'ok\uD83D\uDCC8',
    });

    expect(json).toContain('badfield');
    expect(json).toContain('valuewith-null');
    expect(json).toContain('ok');
    expect(json).not.toContain('\\u0000');
    expect(json.toLowerCase()).not.toContain('\\ud800');
    expect(json.toLowerCase()).not.toContain('\\udc00');
  });

  test('does not split unicode surrogate pairs while truncating long strings', () => {
    const json = serializeToolExecutionLogJson({
      code: `${'a'.repeat(1999)}\uD83D\uDCC8tail`,
    });

    expect(json).toContain('[truncated]');
    expect(json.toLowerCase()).not.toContain('\\ud83d');
    expect(json.toLowerCase()).not.toContain('\\udcc8');
  });
});
