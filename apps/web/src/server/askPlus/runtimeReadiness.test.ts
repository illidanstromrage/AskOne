import {
  summarizeAskOnePlatformContainerReadiness,
  summarizeAskPlusRuntimeFleet,
  summarizeAskPlusRuntimeReadiness,
} from './runtimeReadiness';

describe('ask plus runtime readiness', () => {
  test('marks a healthy running runtime as keep', () => {
    expect(
      summarizeAskPlusRuntimeReadiness({
        runtime: {
          state: 'running',
          status: 'Up 2 minutes',
          idleRemainingMs: 120000,
        },
      }),
    ).toMatchObject({
      status: 'active',
      label: '运行中',
      recycleAction: 'keep',
      signals: {
        idleRemainingMs: 120000,
      },
    });
  });

  test('marks an expiring idle runtime as recycle soon', () => {
    expect(
      summarizeAskPlusRuntimeReadiness({
        runtime: {
          state: 'running',
          idleRemainingMs: 30000,
        },
      }),
    ).toMatchObject({
      status: 'expiring',
      label: '即将回收',
      recycleAction: 'recycle_soon',
      recycleLabel: '待回收',
    });
  });

  test('prioritizes runtime errors over stopped state', () => {
    expect(
      summarizeAskPlusRuntimeReadiness({
        detail: {
          summary: { state: 'exited', status: 'Exited (137)' },
          inspect: { status: 'exited', exitCode: 137, oomKilled: true },
          diagnostics: {
            status: 'error',
            warnings: [{ level: 'error', message: '容器发生 OOMKilled' }],
          },
        },
      }),
    ).toMatchObject({
      status: 'failed',
      label: '异常',
      recycleAction: 'investigate',
      issue: '容器发生 OOMKilled',
      signals: {
        exitCode: 137,
        oomKilled: true,
      },
    });
  });

  test('uses linked Ask+ failures as attention signal', () => {
    expect(
      summarizeAskPlusRuntimeReadiness({
        runtime: { state: 'running', idleRemainingMs: 240000 },
        correlation: {
          totals: {
            failedToolCallCount: 2,
          },
        },
      }),
    ).toMatchObject({
      status: 'attention',
      label: '需关注',
      recycleAction: 'monitor',
      signals: {
        failedToolCallCount: 2,
      },
    });
  });

  test('summarizes fleet readiness counts', () => {
    expect(
      summarizeAskPlusRuntimeFleet([
        { readiness: { status: 'active', recycleAction: 'keep' } },
        { readiness: { status: 'idle', recycleAction: 'keep' } },
        { readiness: { status: 'failed', recycleAction: 'investigate' } },
        { readiness: { status: 'expiring', recycleAction: 'recycle_soon' } },
      ]),
    ).toMatchObject({
      total: 4,
      healthy: 2,
      attention: 1,
      expiring: 1,
      actionCounts: {
        keep: 2,
        investigate: 1,
        recycle_soon: 1,
      },
    });
  });

  test('summarizes static AskOne platform containers for inventory pages', () => {
    expect(
      summarizeAskOnePlatformContainerReadiness({
        state: 'running',
        status: 'Up 2 hours (healthy)',
        composeService: 'ask',
      }),
    ).toMatchObject({
      status: 'active',
      label: '健康运行',
      recycleAction: 'monitor',
      recycleLabel: '查看日志',
    });

    expect(
      summarizeAskOnePlatformContainerReadiness({
        state: 'exited',
        status: 'Exited (1)',
        composeService: 'askone-mcp-server',
      }),
    ).toMatchObject({
      status: 'stopped',
      recycleAction: 'already_stopped',
    });
  });
});
