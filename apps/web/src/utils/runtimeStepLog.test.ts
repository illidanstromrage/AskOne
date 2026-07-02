import { buildRuntimeDetailStepRows } from './runtimeStepLog';

describe('runtime detail step rows', () => {
  test('combines Ask+ timeline, container logs, and active processes chronologically', () => {
    const rows = buildRuntimeDetailStepRows({
      correlation: {
        timeline: [
          {
            type: 'tool_call',
            at: '2026-06-11T01:00:03.000Z',
            status: 'SUCCEEDED',
            label: 'askdata.query',
            message: 'query ok',
          },
        ],
      },
      activity: {
        logEvents: [
          {
            id: 'log_1',
            timestamp: '2026-06-11T01:00:01.000Z',
            level: 'info',
            source: 'goose',
            message: 'runtime ready',
          },
        ],
        processActivity: {
          active: [
            {
              pid: '42',
              kind: 'python',
              command: 'python script.py',
            },
          ],
        },
      },
    });

    expect(rows.map((row) => row.type)).toEqual([
      'container_log',
      'ask_plus_timeline',
      'process',
    ]);
    expect(rows[0]).toMatchObject({
      status: 'info',
      label: 'goose',
      message: 'runtime ready',
    });
    expect(rows[2]).toMatchObject({
      status: 'python',
      label: 'PID 42',
      message: 'python script.py',
    });
  });

  test('truncates long messages', () => {
    const rows = buildRuntimeDetailStepRows({
      activity: {
        logEvents: [
          {
            timestamp: '2026-06-11T01:00:01.000Z',
            level: 'error',
            source: 'runtime',
            message: 'x'.repeat(1200),
          },
        ],
      },
    });

    expect(rows[0].message.length).toBeLessThan(700);
    expect(rows[0].message).toContain('[truncated]');
  });
});
