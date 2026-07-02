import {
  buildAskBusinessFallbackQuestion,
  buildAskBusinessFallbackQuestions,
  buildAskRecommendationContext,
  buildAskRecommendationAutoTriggerKey,
  shouldAutoTriggerAskRecommendation,
} from './askRecommendationContext';

describe('ask recommendation context', () => {
  test('prioritizes quick ask tagged models and summarizes semantic assets', () => {
    const context = buildAskRecommendationContext({
      manifest: {
        models: [
          {
            name: 'orders',
            properties: {
              displayName: '订单',
              description: '订单主表，包含成交金额和下单时间',
              quickAsk: true,
            } as any,
            columns: [
              {
                name: 'order_amount',
                type: 'number',
                isCalculated: false,
                properties: { displayName: '成交金额' },
              },
              {
                name: 'order_date',
                type: 'date',
                isCalculated: false,
                properties: { displayName: '下单日期' },
              },
            ],
          },
          {
            name: 'customers',
            properties: {
              displayName: '客户',
              description: '客户档案',
            },
            columns: [
              { name: 'customer_id', type: 'varchar', isCalculated: false },
            ],
          },
        ],
        relationships: [
          {
            name: 'orders_customer',
            models: ['orders', 'customers'],
            joinType: 'MANY_TO_ONE',
          },
        ],
        views: [
          {
            name: 'order_success_rate',
            properties: {
              question: '最近 30 天订单成功率是多少？',
              summary: '成功率分析',
            },
          },
        ],
      },
      recentQuestions: [
        '按天看订单金额趋势',
        '按天看订单金额趋势',
        '客户数量是多少',
      ],
      userId: 'u-1',
    });

    expect(context.manifest.models?.map((model) => model.name)).toEqual([
      'orders',
    ]);
    expect(context.previousQuestions).toEqual([
      '[AskOne推荐上下文] 当前用户: u-1',
      '[AskOne推荐上下文] 通用问数模型: 订单(orders)',
      '[AskOne推荐上下文] 语义资产: 订单(orders): 订单主表，包含成交金额和下单时间; 可问指标: 成交金额(order_amount); 时间口径: 下单日期(order_date) | 视图/知识: 最近 30 天订单成功率是多少？ - 成功率分析',
      '[AskOne推荐要求] 只生成中文业务问题或指标问题，问题要像业务用户会直接追问的口径。',
      '[AskOne推荐要求] 禁止生成“查看某表前10条/样例数据/所有字段/明细列表/select *”这类表预览问题。',
      '[AskOne推荐要求] 优先覆盖核心指标、趋势、同比环比、排名、分布、异常、贡献、覆盖率或转化率；只使用通用问数标签模型中的指标、维度和时间口径。',
      '[AskOne用户习惯] 按天看订单金额趋势',
      '[AskOne用户习惯] 客户数量是多少',
    ]);
  });

  test('keeps recommendation scope empty when no quick ask tags exist', () => {
    const manifest = {
      models: [
        {
          name: 'orders',
          properties: { displayName: '订单' },
          columns: [],
        },
      ],
    };

    const context = buildAskRecommendationContext({
      manifest,
      recentQuestions: [],
    });

    expect(context.manifest.models).toEqual([]);
    expect(context.previousQuestions).toEqual([
      '[AskOne推荐上下文] 当前项目没有标记为“通用问数”的模型；不要基于未标记模型生成 Ask 推荐问题。',
      '[AskOne推荐要求] 只生成中文业务问题或指标问题，问题要像业务用户会直接追问的口径。',
      '[AskOne推荐要求] 禁止生成“查看某表前10条/样例数据/所有字段/明细列表/select *”这类表预览问题。',
      '[AskOne推荐要求] 优先覆盖核心指标、趋势、同比环比、排名、分布、异常、贡献、覆盖率或转化率；只使用通用问数标签模型中的指标、维度和时间口径。',
    ]);
    expect(context.quickAskScoped).toBe(true);
  });

  test('builds business fallback questions around period, dimensions and metrics', () => {
    const questions = buildAskBusinessFallbackQuestions({
      name: 'branch_sales',
      properties: { displayName: '营业部成交' } as any,
      columns: [
        {
          name: 'trade_date',
          type: 'date',
          isCalculated: false,
          properties: { displayName: '交易日期' },
        },
        {
          name: 'branch_name',
          type: 'varchar',
          isCalculated: false,
          properties: { displayName: '营业部' },
        },
        {
          name: 'trade_amount',
          type: 'number',
          isCalculated: false,
          properties: { displayName: '成交额' },
        },
      ],
    });

    expect(questions.map((item) => item.category)).toEqual(
      expect.arrayContaining(['统计周期', '维度排名', '核心指标']),
    );
    expect(questions.map((item) => item.question).join('\n')).toContain(
      '交易日期',
    );
    expect(questions.map((item) => item.question).join('\n')).toContain(
      '营业部',
    );
    expect(questions.map((item) => item.question).join('\n')).toContain(
      '成交额',
    );
    questions.forEach((question) => {
      expect(question.question).not.toContain('前 10 条');
      expect(question.sql).not.toMatch(/select\s+\*/i);
    });
  });

  test('keeps the single fallback helper compatible with old callers', () => {
    const question = buildAskBusinessFallbackQuestion({
      name: 'branch_sales',
      properties: { displayName: '营业部成交' } as any,
      columns: [
        {
          name: 'trade_amount',
          type: 'number',
          isCalculated: false,
          properties: { displayName: '成交额' },
        },
      ],
    });

    expect(question.category).toBe('核心指标');
    expect(question.question).toBe('营业部成交的成交额整体水平是多少？');
  });

  test('gates the first-visit auto trigger with a stable project and user key', () => {
    const storage = new Map<string, string>();
    const storageLike = {
      getItem: (key: string) => storage.get(key) || null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    };
    const key = buildAskRecommendationAutoTriggerKey({
      projectId: 23,
      userId: 'local-admin',
    });

    expect(
      shouldAutoTriggerAskRecommendation({
        projectId: 23,
        userId: 'local-admin',
        status: 'NOT_STARTED',
        hasQuestions: false,
        generating: false,
        storage: storageLike,
      }),
    ).toBe(true);
    expect(storage.get(key)).toBe('1');
    expect(
      shouldAutoTriggerAskRecommendation({
        projectId: 23,
        userId: 'local-admin',
        status: 'NOT_STARTED',
        hasQuestions: false,
        generating: false,
        storage: storageLike,
      }),
    ).toBe(false);
  });
});
