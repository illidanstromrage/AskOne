import {
  extractIntelligentReportSessionState,
  mergeIntelligentReportArtifacts,
} from './intelligentReportSessionState';

describe('intelligentReportSessionState', () => {
  test('merges incremental intelligent report artifacts while preserving prior state', () => {
    const merged = mergeIntelligentReportArtifacts(
      {
        kind: 'intelligent_report',
        prompt: '按月份统计订单金额',
        sql: 'select * from orders',
        previewData: {
          columns: [{ name: 'month' }],
          data: [{ month: '2026-01' }],
        },
        runtimeMetrics: {
          generate: { totalMs: 1200 },
        },
      },
      {
        supersetDraft: {
          datasetId: 3,
          chartId: 51,
        },
        runtimeMetrics: {
          create: { totalMs: 900 },
        },
      },
    );

    expect(merged).toMatchObject({
      kind: 'intelligent_report',
      prompt: '按月份统计订单金额',
      sql: 'select * from orders',
      previewData: {
        columns: [{ name: 'month' }],
        data: [{ month: '2026-01' }],
      },
      supersetDraft: {
        datasetId: 3,
        chartId: 51,
      },
      runtimeMetrics: {
        generate: { totalMs: 1200 },
        create: { totalMs: 900 },
      },
    });
  });

  test('extracts latest intelligent report state from ask-plus session messages', () => {
    const state = extractIntelligentReportSessionState([
      {
        id: 'msg_old',
        session_id: 'apx_old',
        role: 'assistant',
        artifacts: {
          kind: 'intelligent_report',
          prompt: '旧需求',
          sql: 'select 1',
        },
        execution: { id: 'aex_old' },
      },
      {
        id: 'msg_latest',
        session_id: 'apx_latest',
        role: 'assistant',
        artifacts: {
          kind: 'intelligent_report',
          prompt: '按客户统计订单金额',
          sql: 'select customer, sum(amount) from orders group by customer',
          previewData: {
            columns: [{ name: 'customer' }, { name: 'amount' }],
            data: [{ customer: 'A', amount: 10 }],
          },
          chartConfig: {
            chartType: 'bar',
            chartTitle: '客户订单金额',
            dashboardTitle: '客户订单报表',
          },
          supersetDraft: {
            datasetId: 3,
            chartId: 51,
            dashboardId: 34,
          },
          runtimeMetrics: {
            generate: { totalMs: 1200 },
            preview: { totalMs: 340 },
            create: { totalMs: 910 },
          },
          status: 'FINISHED',
          stage: 'created',
        },
        execution: {
          id: 'aex_latest',
          status: 'SUCCEEDED',
        },
      },
    ]);

    expect(state).toMatchObject({
      sessionId: 'apx_latest',
      messageId: 'msg_latest',
      executionId: 'aex_latest',
      prompt: '按客户统计订单金额',
      askoneSql: 'select customer, sum(amount) from orders group by customer',
      editedSql: 'select customer, sum(amount) from orders group by customer',
      chartConfig: {
        chartType: 'bar',
        chartTitle: '客户订单金额',
        dashboardTitle: '客户订单报表',
      },
      supersetDraft: {
        datasetId: 3,
        chartId: 51,
        dashboardId: 34,
      },
      sqlStatus: 'created',
    });
    expect(state.previewData?.data).toHaveLength(1);
    expect(state.runtimeMetrics?.create?.totalMs).toBe(910);
  });
});
