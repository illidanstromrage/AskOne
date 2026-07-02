import {
  buildAskPlusStaleError,
  collectStaleAskPlusMessageIds,
  DEFAULT_ASK_PLUS_RUNNING_STALE_MS,
  hasActiveAskPlusWorkRows,
} from './staleWork';

describe('Ask+ stale work recovery helpers', () => {
  test('uses 15 minutes as the default running stale threshold', () => {
    expect(DEFAULT_ASK_PLUS_RUNNING_STALE_MS).toBe(15 * 60 * 1000);
  });

  test('collects stale message ids from old executions and processing messages', () => {
    const cutoff = new Date('2026-06-12T10:30:00.000Z');
    const ids = collectStaleAskPlusMessageIds({
      cutoff,
      executions: [
        {
          id: 'e-old',
          ask_plus_message_id: 'm-from-execution',
        },
      ],
      runningMessages: [
        {
          id: 'm-old-artifact',
          artifacts: JSON.stringify({
            processing: true,
            status: 'RUNNING',
            startedAt: '2026-06-12T10:00:00.000Z',
          }),
          created_at: '2026-06-12T10:25:00.000Z',
        },
        {
          id: 'm-fresh',
          artifacts: JSON.stringify({
            processing: true,
            status: 'RUNNING',
            startedAt: '2026-06-12T10:40:00.000Z',
          }),
          created_at: '2026-06-12T10:40:00.000Z',
        },
      ],
    });

    expect([...ids].sort()).toEqual(['m-from-execution', 'm-old-artifact']);
  });

  test('uses an explicit stale recovery reason for audit logs', () => {
    expect(buildAskPlusStaleError()).toEqual({
      message: '运行中的 Ask+ 任务已超时或服务已重启，请重新提交。',
      reason: 'stale_running_recovered',
    });
  });

  test('detects active work from database rows after a web process restart', () => {
    expect(
      hasActiveAskPlusWorkRows({
        executions: [{ status: 'RUNNING' }],
        runningMessages: [],
      }),
    ).toBe(true);
    expect(
      hasActiveAskPlusWorkRows({
        executions: [],
        runningMessages: [
          {
            artifacts: JSON.stringify({
              processing: true,
              status: 'RUNNING',
            }),
          },
        ],
      }),
    ).toBe(true);
    expect(
      hasActiveAskPlusWorkRows({
        executions: [{ status: 'SUCCEEDED' }],
        runningMessages: [{ artifacts: { processing: false } }],
      }),
    ).toBe(false);
  });
});
