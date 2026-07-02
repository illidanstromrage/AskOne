import {
  buildAskPlusExecutionProgress,
  buildAskPlusProcessingDisplaySteps,
  buildAskPlusExecutionTimeline,
  buildAskPlusProcessingNotice,
  getAskPlusProcessingActiveIndex,
  formatAskPlusTimelineTime,
} from './askPlusExecutionProgress';

describe('ask plus execution progress', () => {
  test('formats UTC timeline timestamps as local time', () => {
    const value = '2026-06-15T11:00:00.000Z';
    const expected = new Date(value).toLocaleTimeString('zh-CN', {
      hour12: false,
    });

    expect(formatAskPlusTimelineTime(value)).toBe(expected);
  });

  test('summarizes a routine data question without artifact steps', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        execution: {
          status: 'SUCCEEDED',
          inputContext: {
            question: '查询最近 30 天成交额最高的股票',
            attachmentCount: 0,
          },
        },
        toolLogs: [
          { toolName: 'askdata.metadata', status: 'SUCCEEDED' },
          { toolName: 'askdata.query', status: 'SUCCEEDED' },
        ],
      },
    });

    expect(steps.map((step) => step.label)).toEqual([
      '理解问题',
      '查找数据',
      '查询数据',
      '整理结果',
    ]);
    expect(steps.every((step) => step.status === 'done')).toBe(true);
  });

  test('shows attachment parsing when the execution has uploaded files', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        execution: {
          status: 'RUNNING',
          inputContext: {
            question: '请解析附件',
            attachmentCount: 1,
          },
        },
        toolLogs: [{ toolName: 'attachment.parse', status: 'SUCCEEDED' }],
      },
    });

    expect(steps.map((step) => step.label)).toContain('解析附件');
    expect(steps.find((step) => step.label === '整理结果')?.status).toBe(
      'active',
    );
  });

  test('shows artifact production only when a tool produced output artifacts', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        execution: {
          status: 'SUCCEEDED',
          inputContext: {
            question: '按行业生成成交额柱状图',
          },
        },
        toolLogs: [
          { toolName: 'askdata.query', status: 'SUCCEEDED' },
          {
            toolName: 'python',
            status: 'SUCCEEDED',
            outputArtifactIds: ['art_1'],
          },
        ],
      },
    });

    expect(steps.map((step) => step.label)).toContain('分析计算');
  });

  test('keeps tool call order and softens failed attempts recovered by success', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        execution: {
          status: 'SUCCEEDED',
          inputContext: {
            question: '查询股票行情日期范围',
          },
        },
        toolLogs: [
          {
            toolName: 'askdata.query',
            status: 'FAILED',
            error: { message: 'table not found' },
          },
          {
            toolName: 'askdata.query',
            status: 'SUCCEEDED',
          },
        ],
      },
    });

    expect(steps.map((step) => step.label)).toEqual([
      '理解问题',
      '查询数据 1',
      '查询数据 2',
      '整理结果',
    ]);
    expect(steps.find((step) => step.label === '查询数据 1')).toMatchObject({
      status: 'done',
      description: '',
    });
    expect(steps.find((step) => step.label === '查询数据 2')?.status).toBe(
      'done',
    );
    expect(steps.find((step) => step.label === '整理结果')?.status).toBe(
      'done',
    );
  });

  test('marks failed tool categories without exposing detailed reasoning', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        execution: {
          status: 'FAILED',
          error: { message: 'Document parsing failed' },
          inputContext: {
            question: '总结附件内容',
            attachmentCount: 1,
          },
        },
        toolLogs: [{ toolName: 'attachment.parse', status: 'FAILED' }],
      },
    });

    expect(steps.find((step) => step.label === '解析附件')?.status).toBe(
      'failed',
    );
    expect(steps.find((step) => step.label === '整理结果')?.status).toBe(
      'failed',
    );
    expect(steps.map((step) => step.description).join('\n')).not.toMatch(
      /思维链|chain/i,
    );
  });

  test('keeps running progress grounded in real activity blocks without hidden reasoning text', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        artifacts: {
          executionId: 'exec_123',
          status: 'RUNNING',
          startedAt: '2026-06-11T10:00:00.000Z',
        },
        execution: {
          status: 'RUNNING',
          inputContext: {
            question: '分析最近 30 天成交额并生成图表',
            attachmentCount: 2,
            enabledTools: ['askdata.metadata', 'askdata.query'],
            runtimeKey: 'project-23',
            payloadBuildStatus: 'FINISHED',
          },
          startedAt: '2026-06-11T10:00:00.000Z',
        },
      },
    });

    expect(steps.map((step) => step.label)).not.toContain('观察执行链路');
    expect(steps.map((step) => step.label)).toEqual([
      '理解问题',
      '已接收任务',
      '整理结果',
    ]);
    expect(steps.flatMap((step) => step.details || []).join('\n')).toContain(
      '附件 2 个',
    );
    expect(steps.flatMap((step) => step.details || []).join('\n')).toContain(
      '可用工具 2 个',
    );
    expect(steps.flatMap((step) => step.details || []).join('\n')).not.toMatch(
      /隐藏推理|内部推理|chain-of-thought/i,
    );
  });

  test('shows a simple thinking notice before real activity arrives', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        artifacts: { status: 'RUNNING' },
        execution: {
          status: 'RUNNING',
          inputContext: {
            question: '生成经营分析 PPT',
            enabledTools: ['askdata.metadata', 'presentation.deck'],
          },
        },
      },
    });
    const notice = buildAskPlusProcessingNotice(steps);
    const text = Object.values(notice).join('\n');

    expect(notice.visible).toBe(true);
    expect(notice.title).toBe('正在思考');
    expect(text).toContain('正在梳理问题');
    expect(text).not.toContain('等待 Goose 返回');
    expect(text).not.toContain('当前活动');
    expect(text).not.toContain('需要长耗时生成或敏感操作时会先请你确认');
    expect(text).not.toMatch(/隐藏推理|内部推理|chain-of-thought/i);
  });

  test('shows latest running tool as current activity with timing details', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        execution: { status: 'RUNNING' },
        toolLogs: [
          {
            toolName: 'askone__metadata',
            status: 'SUCCEEDED',
            latencyMs: 431,
          },
          {
            toolName: 'askone__query',
            status: 'RUNNING',
            argumentsSummary: {
              sql: 'select department, sum(amount) from t group by 1',
            },
            startedAt: '2026-06-11T10:00:00.000Z',
          },
        ],
      },
    });

    expect(steps.map((step) => step.label)).toEqual([
      '理解问题',
      '查找数据',
      '查询数据',
      '整理结果',
    ]);
    expect(steps.find((step) => step.label === '查询数据')?.status).toBe(
      'active',
    );
    expect(
      steps.find((step) => step.label === '查询数据')?.details?.join('\n'),
    ).toContain('SQL');

    const notice = buildAskPlusProcessingNotice(steps);
    expect(notice.title).toBe('正在思考');
    expect(notice.summary).toContain('正在梳理问题');
  });

  test('keeps the processing headline stable while intent is active', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        execution: {
          status: 'RUNNING',
          inputContext: {
            question: '分析订单收入变化',
          },
        },
      },
    });

    const notice = buildAskPlusProcessingNotice(steps);

    expect(notice.visible).toBe(true);
    expect(notice.title).toBe('正在思考');
    expect(notice.summary).toContain('正在梳理问题');
    expect(notice.summary).not.toContain('正在理解问题');
  });

  test('keeps the running notice calm and effortful', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        execution: { status: 'RUNNING' },
        toolLogs: [
          {
            toolName: 'askone__query',
            status: 'RUNNING',
            startedAt: '2026-06-11T10:00:00.000Z',
          },
        ],
      },
    });

    const notice = buildAskPlusProcessingNotice(steps);

    expect(notice.visible).toBe(true);
    expect(notice.summary).toContain('正在梳理问题');
    expect(notice.reassurance).toContain('不用守着');
    expect(notice.nextStep).toContain('结论');
    expect(notice.nextStep).toContain('证据');
  });

  test('does not duplicate a running prefix when live activity already has one', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        artifacts: {
          status: 'RUNNING',
          liveActivity: {
            currentActivity: '正在识别问题口径',
            eventCount: 3,
            lastEventAt: '2026-06-11T10:00:00.000Z',
          },
        },
        execution: { status: 'RUNNING' },
      },
    });

    const notice = buildAskPlusProcessingNotice(steps);

    expect(notice.title).toBe('正在思考');
    expect(notice.summary).toContain('正在梳理问题');
    expect(notice.summary).not.toContain('正在正在');
  });

  test('only shows reached thinking stages', () => {
    const steps = buildAskPlusProcessingDisplaySteps([
      {
        key: 'intent',
        label: '理解问题',
        description: '确认目标、上下文和可用能力。',
        status: 'done',
      },
      {
        key: 'waiting-goose',
        label: '已接收任务',
        description: '已收到 3 个运行事件',
        status: 'active',
      },
      {
        key: 'answer',
        label: '整理结果',
        description: '汇总结论、证据和下一步建议。',
        status: 'pending',
      },
    ]);

    expect(steps.map((step) => step.label)).toEqual([
      '收到问题，先确认目标',
      '梳理上下文和可用工具',
    ]);
    expect(steps.map((step) => step.displayDelayMs)).toEqual([0, 160]);
    expect(steps.map((step) => step.displayTimeLabel)).toEqual(['', '现在']);
    expect(
      steps.find((step) => step.label === '梳理上下文和可用工具'),
    ).toMatchObject({
      description: '确认可用数据、工具和执行路径。',
      status: 'active',
    });
  });

  test('keeps future thinking stages hidden before Goose activity arrives', () => {
    const steps = buildAskPlusProcessingDisplaySteps([
      {
        key: 'intent',
        label: '理解问题',
        description: '确认目标、上下文和可用能力。',
        status: 'done',
      },
      {
        key: 'waiting-goose',
        label: '已接收任务',
        description: '任务已接收，等待运行事件返回。',
        status: 'active',
      },
      {
        key: 'answer',
        label: '整理结果',
        description: '汇总结论、证据和下一步建议。',
        status: 'pending',
      },
    ]);

    expect(steps.map((step) => step.label)).toEqual(['收到问题，先确认目标']);
    expect(steps[0]).toMatchObject({
      status: 'active',
      displayTimeLabel: '现在',
    });
  });

  test('keeps tool activity collapsed into the context stage', () => {
    const progress = buildAskPlusExecutionProgress({
      message: {
        artifacts: { status: 'RUNNING' },
        execution: {
          status: 'RUNNING',
          startedAt: '2026-06-12T05:10:00.000Z',
        },
        toolLogs: [
          {
            id: 'query-1',
            toolName: 'askone__query',
            status: 'RUNNING',
            startedAt: '2026-06-12T05:10:04.000Z',
          },
        ],
      },
    });
    const steps = buildAskPlusProcessingDisplaySteps(progress);

    expect(steps.map((step) => step.label)).toEqual([
      '收到问题，先确认目标',
      '梳理上下文和可用工具',
    ]);
    expect(steps[1].displayTimeLabel).toBe(
      new Date('2026-06-12T05:10:04.000Z').toLocaleTimeString('zh-CN', {
        hour12: false,
      }),
    );
    expect(steps[1]).toMatchObject({
      description: '确认可用数据、工具和执行路径。',
      status: 'active',
    });
  });

  test('reveals answer stage after Goose starts streaming text', () => {
    const progress = buildAskPlusExecutionProgress({
      message: {
        artifacts: {
          status: 'RUNNING',
          liveActivity: {
            currentActivity: '模型正在组织回答',
            eventCount: 5,
            textChunkCount: 2,
            toolEventCount: 0,
            lastEventAt: '2026-06-12T05:10:00.000Z',
          },
        },
        execution: { status: 'RUNNING' },
      },
    });
    const steps = buildAskPlusProcessingDisplaySteps(progress);

    expect(steps.map((step) => step.label)).toEqual([
      '收到问题，先确认目标',
      '梳理上下文和可用工具',
      '组织回答，准备给出结论',
    ]);
    expect(steps.map((step) => step.status)).toEqual([
      'done',
      'done',
      'active',
    ]);
    expect(steps[2].displayTimeLabel).toBe(
      new Date('2026-06-12T05:10:00.000Z').toLocaleTimeString('zh-CN', {
        hour12: false,
      }),
    );
  });

  test('does not force the first processing stage active after all stages finish', () => {
    const steps = buildAskPlusProcessingDisplaySteps([
      {
        key: 'intent',
        label: '理解问题',
        description: '确认目标、上下文和可用能力。',
        status: 'done',
      },
      {
        key: 'accepted',
        label: '梳理上下文和可用工具',
        description: '确认可用数据、工具和执行路径。',
        status: 'done',
      },
      {
        key: 'answer',
        label: '整理结果',
        description: '汇总结论、证据和下一步建议。',
        status: 'done',
      },
    ]);

    expect(steps.map((step) => step.status)).toEqual(['done', 'done', 'done']);
    expect(getAskPlusProcessingActiveIndex(steps)).toBe(-1);
  });

  test('keeps Goose artifact tool calls running until a terminal status arrives', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        artifacts: {
          status: 'RUNNING',
          toolCalls: [
            {
              id: 'tc_1',
              name: 'askone__query',
              status: 'running',
              arguments: {
                sql: 'select department, sum(amount) from t group by 1',
              },
            },
          ],
        },
        execution: { status: 'RUNNING' },
      },
    });

    expect(steps.find((step) => step.label === '查询数据')).toMatchObject({
      status: 'active',
    });
  });

  test('shows live Goose activity when a running response has no tool calls yet', () => {
    const steps = buildAskPlusExecutionProgress({
      message: {
        artifacts: {
          status: 'RUNNING',
          liveActivity: {
            currentActivity: '模型正在组织回答',
            eventCount: 4,
            textChunkCount: 3,
            toolEventCount: 0,
            lastEventAt: '2026-06-12T05:10:00.000Z',
          },
        },
        execution: { status: 'RUNNING' },
      },
    });

    expect(steps.find((step) => step.key === 'activity:goose')).toMatchObject({
      label: '模型正在组织回答',
      status: 'active',
    });
    expect(
      steps.find((step) => step.key === 'activity:goose')?.details?.join('\n'),
    ).toContain('文本生成片段 3 个');
  });

  test('builds an auditable timeline ordered by real tool time without hidden reasoning', () => {
    const timeline = buildAskPlusExecutionTimeline({
      message: {
        execution: {
          status: 'RUNNING',
          startedAt: '2026-06-12T10:00:00.000Z',
          inputContext: {
            question: '资管哪个产品的净值最高',
          },
        },
        artifacts: {
          liveActivity: {
            currentActivity: '模型正在组织回答',
            lastEventAt: '2026-06-12T10:00:05.000Z',
            textChunkCount: 2,
          },
        },
        toolLogs: [
          {
            id: 'query-1',
            toolName: 'askone__query',
            status: 'RUNNING',
            startedAt: '2026-06-12T10:00:03.000Z',
            argumentsSummary: {
              sql: 'select product_name, nav from asset_product order by nav desc limit 1',
            },
          },
          {
            id: 'metadata-1',
            toolName: 'askone__metadata',
            status: 'SUCCEEDED',
            startedAt: '2026-06-12T10:00:01.000Z',
            finishedAt: '2026-06-12T10:00:02.200Z',
            latencyMs: 1200,
          },
        ],
      },
    });

    expect(timeline.map((item) => item.label)).toEqual([
      '理解问题',
      '查找数据',
      '查询数据',
      '整理结果',
    ]);
    expect(timeline[1]).toMatchObject({
      status: 'done',
      timeText: new Date('2026-06-12T10:00:01.000Z').toLocaleTimeString(
        'zh-CN',
        { hour12: false },
      ),
      durationText: '1.2s',
    });
    expect(timeline[2]).toMatchObject({
      status: 'active',
      timeText: new Date('2026-06-12T10:00:03.000Z').toLocaleTimeString(
        'zh-CN',
        { hour12: false },
      ),
      durationText: '',
      sql: 'select product_name, nav from asset_product order by nav desc limit 1',
    });
    const renderedText = timeline
      .flatMap((item) => [
        item.label,
        item.summary,
        item.durationText,
        item.details.join('\n'),
      ])
      .join('\n');
    expect(renderedText).not.toMatch(/隐藏推理|内部推理|chain-of-thought/i);
  });

  test('does not render placeholder timeline before real execution activity arrives', () => {
    const timeline = buildAskPlusExecutionTimeline({
      message: {
        processing: true,
        artifacts: {
          pptEngine: 'presentation.deck',
          progressMode: 'initial',
        },
      },
    });

    expect(timeline).toEqual([]);
  });

  test('compacts repeated consecutive tool attempts in the timeline', () => {
    const timeline = buildAskPlusExecutionTimeline({
      message: {
        execution: {
          status: 'SUCCEEDED',
          startedAt: '2026-06-12T10:00:00.000Z',
          finishedAt: '2026-06-12T10:00:10.000Z',
        },
        toolLogs: [
          {
            id: 'query-1',
            toolName: 'askone__query',
            status: 'FAILED',
            startedAt: '2026-06-12T10:00:01.000Z',
            latencyMs: 1000,
            argumentsSummary: { sql: 'select * from missing_table' },
            error: { message: 'table not found' },
          },
          {
            id: 'query-2',
            toolName: 'askone__query',
            status: 'SUCCEEDED',
            startedAt: '2026-06-12T10:00:03.000Z',
            latencyMs: 2000,
            argumentsSummary: { sql: 'select count(*) from valid_table' },
          },
        ],
      },
    });

    const queryItems = timeline.filter((item) => item.label === '查询数据');

    expect(queryItems).toHaveLength(1);
    expect(queryItems[0]).toMatchObject({
      status: 'done',
      durationText: '3.0s',
      sql: 'select count(*) from valid_table',
    });
    expect(queryItems[0].details.join('\n')).toContain('尝试：2 次');
    expect(queryItems[0].details.join('\n')).toContain('失败：1 次');
  });
});
