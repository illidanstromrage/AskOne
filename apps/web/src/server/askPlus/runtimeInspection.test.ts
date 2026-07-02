import { summarizeRuntimeInspectionSnapshot } from './runtimeInspection';

describe('ask plus runtime inspection snapshot', () => {
  test('keeps a compact durable runtime snapshot', () => {
    expect(
      summarizeRuntimeInspectionSnapshot(
        {
          summary: {
            name: 'askdata-goose-rk1',
            sessionId: 's1',
            runtimeKey: 'rk1',
            projectId: '23',
            state: 'running',
            status: 'Up 2 minutes',
            idleRemainingMs: 120000,
          },
          stats: {
            cpuPercent: 12.3,
            memoryUsage: 1024,
            memoryLimit: 2048,
            memoryPercent: 50,
            pidsCurrent: 7,
          },
          activity: {
            status: 'warning',
            latestMessage: 'tool retry timeout',
            logLevelCounts: { warning: 1, error: 0 },
            processActivity: {
              count: 2,
              active: [
                { pid: '1', kind: 'goose', command: 'goose serve' },
                { pid: '2', kind: 'python', command: 'python job.py' },
              ],
            },
            logEvents: Array.from({ length: 25 }, (_, index) => ({
              id: String(index),
              message: `line ${index}`,
            })),
          },
          diagnostics: {
            status: 'warning',
            warnings: [{ message: '日志包含异常信号' }],
            processCount: 2,
            logSignalCount: 1,
          },
          securityPosture: {
            status: 'hardened',
            score: 100,
            passed: 6,
            total: 6,
          },
        },
        '2026-05-28T00:00:00.000Z',
      ),
    ).toMatchObject({
      capturedAt: '2026-05-28T00:00:00.000Z',
      status: 'warning',
      summary: {
        sessionId: 's1',
        runtimeKey: 'rk1',
        projectId: '23',
      },
      stats: {
        cpuPercent: 12.3,
        memoryPercent: 50,
      },
      activity: {
        latestMessage: 'tool retry timeout',
        logEvents: expect.any(Array),
        processActivity: {
          count: 2,
          active: expect.any(Array),
        },
      },
      diagnostics: {
        status: 'warning',
        logSignalCount: 1,
      },
      securityPosture: {
        score: 100,
      },
    });
  });

  test('returns null for empty detail', () => {
    expect(summarizeRuntimeInspectionSnapshot(null)).toBeNull();
  });
});
