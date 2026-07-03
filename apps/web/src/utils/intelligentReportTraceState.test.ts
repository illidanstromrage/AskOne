import type { IntelligentReportTraceStep } from './intelligentReportGooseTrace';
import {
  completeTraceStage,
  failTraceStage,
  markFailedStepByKey,
  markFailedSteps,
  markPendingSteps,
  startTraceStage,
} from './intelligentReportTraceState';

const generateSteps = markPendingSteps([
  {
    key: 'generate:metadata',
    title: 'askdata.metadata',
    status: 'pending',
  },
  {
    key: 'generate:llmGenerate',
    title: 'llm.generate',
    status: 'pending',
  },
] as IntelligentReportTraceStep[]);

describe('intelligent report trace state', () => {
  test('keeps earlier completed steps when later stage starts', () => {
    const started = startTraceStage({
      question: '按地区统计订单金额',
      currentActivity: '正在生成 SQL',
      startedAt: 100,
      pendingSteps: generateSteps,
      textPreview: 'prompt',
    });

    const generated = completeTraceStage({
      current: started,
      question: '按地区统计订单金额',
      currentActivity: 'SQL 已生成',
      startedAt: 100,
      completedSteps: [
        {
          key: 'generate:metadata',
          title: 'askdata.metadata',
          status: 'completed',
          durationMs: 12,
        },
        {
          key: 'generate:llmGenerate',
          title: 'llm.generate',
          status: 'completed',
          durationMs: 25,
        },
      ],
      textPreview: 'select * from sales_orders',
      totalMs: 1000,
    });

    const previewing = startTraceStage({
      current: generated,
      question: '按地区统计订单金额',
      currentActivity: '正在预览数据',
      startedAt: 200,
      pendingSteps: markPendingSteps([
        {
          key: 'preview:query',
          title: 'askdata.query',
          status: 'pending',
        },
      ] as IntelligentReportTraceStep[]),
      textPreview: 'select * from sales_orders',
    });

    expect(previewing.steps).toHaveLength(3);
    expect(previewing.steps[0]).toMatchObject({
      key: 'generate:metadata',
      status: 'completed',
    });
    expect(previewing.steps[2]).toMatchObject({
      key: 'preview:query',
      status: 'in_progress',
    });
  });

  test('keeps prior completed steps when later stage fails', () => {
    const completed = completeTraceStage({
      current: undefined,
      question: '按地区统计订单金额',
      currentActivity: '预览数据已返回',
      startedAt: 100,
      completedSteps: [
        {
          key: 'generate:metadata',
          title: 'askdata.metadata',
          status: 'completed',
          durationMs: 12,
        },
        {
          key: 'preview:query',
          title: 'askdata.query',
          status: 'completed',
          durationMs: 30,
        },
      ],
      textPreview: 'preview rows',
      totalMs: 1030,
    });

    const failed = failTraceStage({
      current: completed,
      question: '按地区统计订单金额',
      currentActivity: 'Superset 创建失败',
      startedAt: 300,
      failedSteps: markFailedSteps(
        markPendingSteps([
          {
            key: 'create:auth',
            title: 'superset.auth.exchange',
            status: 'pending',
          },
          {
            key: 'create:chart',
            title: 'superset.chart.create',
            status: 'pending',
          },
        ] as IntelligentReportTraceStep[]),
        'Superset 创建失败',
      ),
      textPreview: 'select * from sales_orders',
    });

    expect(failed.status).toBe('failed');
    expect(failed.steps).toHaveLength(4);
    expect(failed.steps[0]).toMatchObject({
      key: 'generate:metadata',
      status: 'completed',
    });
    expect(failed.steps[1]).toMatchObject({
      key: 'preview:query',
      status: 'completed',
    });
    expect(failed.steps[2]).toMatchObject({
      key: 'create:auth',
      status: 'failed',
    });
  });

  test('marks the requested failed key instead of always failing the first step', () => {
    const failed = markFailedStepByKey(
      markPendingSteps([
        {
          key: 'create:auth',
          title: 'superset.auth.exchange',
          status: 'pending',
        },
        {
          key: 'create:chart',
          title: 'superset.chart.create',
          status: 'pending',
        },
      ] as IntelligentReportTraceStep[]),
      'create:chart',
      'chart failed',
    );

    expect(failed[0].status).toBe('pending');
    expect(failed[1]).toMatchObject({
      key: 'create:chart',
      status: 'failed',
      detail: 'chart failed',
    });
  });
});
