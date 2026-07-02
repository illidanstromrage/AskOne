import {
  buildAskQuestionGrounding,
  attachModelColumnsForAskGrounding,
  buildQuickAskAuditMetadata,
  buildQuickAskAiModelContext,
  buildQuickAskQuestionGrounding,
  buildQuickAskModelScope,
} from './askQuestionGrounding';

describe('ask question grounding', () => {
  const buildWideTableQuickAsk = (question: string) => {
    const models = attachModelColumnsForAskGrounding(
      [
        {
          id: 1,
          referenceName: 'trade_stats',
          displayName: '证券交易统计',
          properties: JSON.stringify({ quickAsk: true }),
        },
        {
          id: 2,
          referenceName: 'customer_assets',
          displayName: '客户资产宽表',
          properties: JSON.stringify({ quickAsk: true }),
        },
      ],
      [
        {
          modelId: 1,
          referenceName: 'biz_date',
          type: 'varchar',
          properties: JSON.stringify({ description: '数据日期' }),
        },
        {
          modelId: 1,
          referenceName: 'mtch_qty',
          type: 'numeric',
          properties: JSON.stringify({ description: '成交数量' }),
        },
        {
          modelId: 2,
          referenceName: 'biz_date',
          type: 'varchar',
          properties: JSON.stringify({ description: '统计周期' }),
        },
        {
          modelId: 2,
          referenceName: 'tot_ast',
          type: 'numeric',
          properties: JSON.stringify({ description: '总资产' }),
        },
        {
          modelId: 2,
          referenceName: 'customer_type',
          type: 'varchar',
          properties: JSON.stringify({ description: '客户类型' }),
        },
      ],
    );

    return buildQuickAskQuestionGrounding({ question, models });
  };

  test('maps explicit physical table names to semantic models', () => {
    const result = buildAskQuestionGrounding({
      question: '请关联上askdata_pg.stock_demo.sectors，获取股票的代码和名字',
      models: [
        {
          referenceName: 'askdata_pg_stock_demo_sectors',
          sourceTableName: 'askdata_pg.stock_demo.sectors',
          displayName: '股票行业',
        },
      ],
      customInstruction: '原有规则',
    });

    expect(result.query).toBe(
      '请关联上askdata_pg.stock_demo.sectors，获取股票的代码和名字',
    );
    expect(result.query).not.toContain('[AskOne 模型提示]');
    expect(result.query).not.toContain('askdata_pg_stock_demo_sectors');
    expect(result.tables).toEqual(['askdata_pg_stock_demo_sectors']);
    expect(result.customInstruction).toContain('askdata_pg_stock_demo_sectors');
    expect(result.customInstruction).toContain('不要判定为无相关模型');
    expect(result.customInstruction).toContain('原有规则');
  });

  test('keeps unrelated questions unchanged', () => {
    const result = buildAskQuestionGrounding({
      question: '有哪些数据',
      models: [
        {
          referenceName: 'daily_prices',
          sourceTableName: 'askdata_pg.stock_demo.daily_prices',
          displayName: '每日行情',
        },
      ],
    });

    expect(result.query).toBe('有哪些数据');
    expect(result.tables).toBeUndefined();
    expect(result.customInstruction).toBeUndefined();
  });

  test('keeps explicit physical table preview requests on the AI path with scoped model context', () => {
    const result = buildAskQuestionGrounding({
      question: '查看 dwzq_warehouse.dwd_wm.ast_net_val_affi 的前 10 条数据',
      models: [
        {
          referenceName: 'dwzq_warehouse_dwd_wm_ast_net_val_affi',
          sourceTableName: 'dwzq_warehouse.dwd_wm.ast_net_val_affi',
          displayName: '资产净值',
        },
      ],
    });

    expect(result.tables).toEqual(['dwzq_warehouse_dwd_wm_ast_net_val_affi']);
    expect(result.customInstruction).toContain(
      'dwzq_warehouse_dwd_wm_ast_net_val_affi',
    );
    expect((result as any).directCandidate).toBeUndefined();
  });

  test('does not scope ordinary Ask to tagged models when quick ask tags exist', () => {
    const result = buildQuickAskModelScope({
      customInstruction: '原有规则',
      models: [
        {
          referenceName: 'orders',
          sourceTableName: 'dw.orders',
          displayName: '订单',
          properties: JSON.stringify({ quickAsk: true }),
        },
        {
          referenceName: 'order_lines',
          sourceTableName: 'dw.order_lines',
          displayName: '订单明细',
          properties: JSON.stringify({ folderPath: '经营' }),
        },
        {
          referenceName: 'customers',
          sourceTableName: 'dw.customers',
          displayName: '客户',
          properties: { tags: ['quickAsk'] },
        },
      ],
    });

    expect(result.scoped).toBe(false);
    expect(result.models.map((item) => item.referenceName)).toEqual([
      'orders',
      'order_lines',
      'customers',
    ]);
    expect(result.tables).toEqual(['orders', 'order_lines', 'customers']);
    expect(result.customInstruction).toContain(
      '普通 Ask 当前不使用“通用问数/快速问数”标签',
    );
    expect(result.customInstruction).toContain('orders');
    expect(result.customInstruction).toContain('order_lines');
    expect(result.customInstruction).toContain('customers');
    expect(result.customInstruction).toContain('原有规则');
  });

  test('keeps all models when no quick ask tags exist', () => {
    const models = [
      {
        referenceName: 'orders',
        sourceTableName: 'dw.orders',
        displayName: '订单',
      },
    ];

    const result = buildQuickAskModelScope({
      customInstruction: '原有规则',
      models,
    });

    expect(result.scoped).toBe(false);
    expect(result.models).toEqual(models);
    expect(result.tables).toEqual(['orders']);
    expect(result.customInstruction).toContain('原有规则');
    expect(result.customInstruction).toContain(
      '普通 Ask 当前不使用“通用问数/快速问数”标签',
    );
  });

  test('combines ordinary Ask model context with question grounding without tag scoping', () => {
    const result = buildQuickAskQuestionGrounding({
      question: '查看订单的前 5 条数据',
      customInstruction: '原有规则',
      models: [
        {
          referenceName: 'orders',
          sourceTableName: 'dw.orders',
          displayName: '订单',
          properties: JSON.stringify({ quickAsk: true }),
        },
        {
          referenceName: 'customers',
          sourceTableName: 'dw.customers',
          displayName: '客户',
        },
      ],
    });

    expect(result.quickAskScoped).toBe(false);
    expect(result.quickAskTables).toEqual(['orders', 'customers']);
    expect(result.models.map((item) => item.referenceName)).toEqual([
      'orders',
      'customers',
    ]);
    expect(result.tables).toEqual(['orders']);
    expect(result.customInstruction).toContain(
      '普通 Ask 当前不使用“通用问数/快速问数”标签',
    );
    expect(result.customInstruction).toContain('原有规则');
  });

  test('scopes quick ask to the selected model when provided', () => {
    const result = buildQuickAskQuestionGrounding({
      question: '本月订单金额是多少',
      customInstruction: '原有规则',
      selectedModel: { referenceName: 'orders', displayName: '订单' },
      models: [
        {
          referenceName: 'orders',
          sourceTableName: 'dw.orders',
          displayName: '订单',
          properties: JSON.stringify({ quickAsk: true }),
        },
        {
          referenceName: 'customers',
          sourceTableName: 'dw.customers',
          displayName: '客户',
          properties: JSON.stringify({ quickAsk: true }),
        },
      ],
    });

    expect(result.quickAskScoped).toBe(true);
    expect(result.models.map((item) => item.referenceName)).toEqual(['orders']);
    expect(result.tables).toEqual(['orders']);
    expect(result.quickAskTables).toEqual(['orders']);
    expect(result.customInstruction).toContain('用户已选择数据模型');
    expect(result.customInstruction).toContain('只能围绕该模型回答');
    expect(result.customInstruction).toContain('历史会话');
    expect(result.customInstruction).toContain('不要列出其他模型');
    expect(result.customInstruction).toContain('orders');
  });

  test('keeps selected quick ask model fields in AI model context for Goose-lite reasoning', () => {
    const models = attachModelColumnsForAskGrounding(
      [
        {
          id: 1,
          referenceName: 'trade_stats',
          sourceTableName: 'dw.trade_stats',
          displayName: '证券交易统计',
          properties: JSON.stringify({ quickAsk: true }),
        },
      ],
      [
        {
          modelId: 1,
          referenceName: 'biz_date',
          type: 'varchar',
          properties: JSON.stringify({ description: '数据日期' }),
        },
        {
          modelId: 1,
          referenceName: 'mtch_qty',
          type: 'numeric',
          properties: JSON.stringify({ description: '成交数量' }),
        },
        {
          modelId: 1,
          referenceName: 'sec_type_code',
          type: 'varchar',
          properties: JSON.stringify({ description: '证券类别' }),
        },
      ],
    );

    const result = buildQuickAskQuestionGrounding({
      question: '最新一天的股基成交量',
      selectedModel: { id: 1 },
      models,
    });

    expect(result.models).toHaveLength(1);
    expect(result.customInstruction).toContain('字段数 3');
    expect(result.customInstruction).not.toContain('字段提示');
    expect(buildQuickAskAiModelContext(result.models)[0].fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          referenceName: 'biz_date',
          properties: JSON.stringify({ description: '数据日期' }),
        }),
        expect.objectContaining({
          referenceName: 'mtch_qty',
          properties: JSON.stringify({ description: '成交数量' }),
        }),
        expect.objectContaining({
          referenceName: 'sec_type_code',
          properties: JSON.stringify({ description: '证券类别' }),
        }),
      ]),
    );
  });

  test('keeps clear latest-period metrics on the Goose-lite path with selected model scope', () => {
    const models = attachModelColumnsForAskGrounding(
      [
        {
          id: 1,
          referenceName: 'trade_stats',
          sourceTableName: 'dw.trade_stats',
          displayName: '证券交易统计',
          properties: JSON.stringify({ quickAsk: true }),
        },
      ],
      [
        {
          modelId: 1,
          referenceName: 'biz_date',
          type: 'varchar',
          properties: JSON.stringify({ description: '数据日期' }),
        },
        {
          modelId: 1,
          referenceName: 'mtch_qty',
          type: 'numeric',
          properties: JSON.stringify({ description: '成交数量' }),
        },
      ],
    );

    const result = buildQuickAskQuestionGrounding({
      question: '最新一天成交数量是多少',
      selectedModel: { id: 1 },
      models,
    });

    expect(result.models.map((item) => item.referenceName)).toEqual([
      'trade_stats',
    ]);
    expect(result.tables).toEqual(['trade_stats']);
    expect((result as any).directCandidate).toBeUndefined();
  });

  test('keeps unselected ordinary Ask metrics on the full project model context without table scoping', () => {
    const models = attachModelColumnsForAskGrounding(
      [
        {
          id: 1,
          referenceName: 'trade_stats',
          displayName: '证券交易统计',
          properties: JSON.stringify({ quickAsk: true }),
        },
        {
          id: 2,
          referenceName: 'customer_assets',
          displayName: '客户资产宽表',
          properties: JSON.stringify({ quickAsk: true }),
        },
      ],
      [
        {
          modelId: 1,
          referenceName: 'biz_date',
          type: 'varchar',
          properties: JSON.stringify({ description: '数据日期' }),
        },
        {
          modelId: 1,
          referenceName: 'mtch_qty',
          type: 'numeric',
          properties: JSON.stringify({ description: '成交数量' }),
        },
        {
          modelId: 2,
          referenceName: 'biz_date',
          type: 'varchar',
          properties: JSON.stringify({ description: '统计周期' }),
        },
        {
          modelId: 2,
          referenceName: 'tot_ast',
          type: 'numeric',
          properties: JSON.stringify({ description: '总资产' }),
        },
      ],
    );

    const result = buildQuickAskQuestionGrounding({
      question: '最新一天客户总资产是多少',
      models,
    });

    expect(result.models.map((item) => item.referenceName)).toEqual([
      'trade_stats',
      'customer_assets',
    ]);
    expect(result.tables).toBeUndefined();
    expect((result as any).directCandidate).toBeUndefined();
  });

  test('delegates clear ordinary Ask wide-table metrics to Goose-lite instead of defaulting period in web code', () => {
    const result = buildWideTableQuickAsk('请问所有客户的总资产是多少');

    expect(result.models.map((item) => item.referenceName)).toEqual([
      'trade_stats',
      'customer_assets',
    ]);
    expect(result.tables).toBeUndefined();
    expect((result as any).directCandidate).toBeUndefined();
  });

  test.each([
    '你好，请问所有客户的总资产是多少',
    '你好，请问所有客户的总资产事多',
    '所有客户总资产多少',
    '帮我看下总资产',
    '最近一天总资产',
  ])('handles real-world ordinary Ask phrasing: %s', (question) => {
    const result = buildWideTableQuickAsk(question);

    expect(result.models.map((item) => item.referenceName)).toEqual([
      'trade_stats',
      'customer_assets',
    ]);
    expect(result.tables).toBeUndefined();
    expect((result as any).directCandidate).toBeUndefined();
  });

  test('keeps Chinese-label metric phrasing on the full project model context', () => {
    const models = attachModelColumnsForAskGrounding(
      [
        {
          id: 1,
          referenceName: 'daily_prices',
          displayName: '每日行情',
          properties: JSON.stringify({ quickAsk: true }),
        },
      ],
      [
        {
          modelId: 1,
          referenceName: 'trade_date',
          type: 'date',
          properties: JSON.stringify({
            description: '中文名：交易日期；描述：该行情数据对应的交易日。',
          }),
        },
        {
          modelId: 1,
          referenceName: 'close_price',
          type: 'decimal(12,2)',
          properties: JSON.stringify({
            description: '中文名：收盘价；描述：股票在交易日收盘时的价格。',
          }),
        },
      ],
    );

    const result = buildQuickAskQuestionGrounding({
      question: '最近一天收盘价是多少',
      models,
    });

    expect(result.models.map((item) => item.referenceName)).toEqual([
      'daily_prices',
    ]);
    expect(result.tables).toBeUndefined();
    expect((result as any).directCandidate).toBeUndefined();
  });

  test.each(['按客户类型看总资产', '近30天客户总资产趋势', '客户总资产排名'])(
    'keeps analytical ordinary Ask phrasing on the AI SQL path: %s',
    (question) => {
      const result = buildWideTableQuickAsk(question);

      expect(result.models.map((item) => item.referenceName)).toEqual([
        'trade_stats',
        'customer_assets',
      ]);
      expect(result.tables).toBeUndefined();
      expect((result as any).directCandidate).toBeUndefined();
    },
  );

  test('keeps trend ordinary Ask metrics on the AI path instead of defaulting to latest period', () => {
    const models = attachModelColumnsForAskGrounding(
      [
        {
          id: 1,
          referenceName: 'customer_assets',
          displayName: '客户资产宽表',
          properties: JSON.stringify({ quickAsk: true }),
        },
      ],
      [
        {
          modelId: 1,
          referenceName: 'biz_date',
          type: 'varchar',
          properties: JSON.stringify({ description: '统计周期' }),
        },
        {
          modelId: 1,
          referenceName: 'tot_ast',
          type: 'numeric',
          properties: JSON.stringify({ description: '总资产' }),
        },
      ],
    );

    const result = buildQuickAskQuestionGrounding({
      question: '近30天客户总资产趋势',
      models,
    });

    expect(result.models.map((item) => item.referenceName)).toEqual([
      'customer_assets',
    ]);
    expect(result.tables).toBeUndefined();
    expect((result as any).directCandidate).toBeUndefined();
  });

  test('builds compact quick ask audit metadata', () => {
    expect(
      buildQuickAskAuditMetadata({
        quickAskScoped: true,
        models: [{ referenceName: 'orders' }, { referenceName: 'customers' }],
        tables: ['orders'],
      }),
    ).toEqual({
      scoped: true,
      modelCount: 2,
      tables: ['orders'],
    });
  });
});
