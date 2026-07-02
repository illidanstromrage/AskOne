import {
  collectModelsInFolder,
  filterModelsForTreeSearch,
  getModelMutationId,
} from './ModelTreeModel';

const model = (overrides: Record<string, any>) =>
  ({
    id: overrides.id || overrides.displayName,
    displayName: overrides.displayName,
    referenceName: overrides.referenceName,
    sourceTableName: overrides.sourceTableName,
    nodeType: 'MODEL',
    fields: [],
    calculatedFields: [],
    ...overrides,
  }) as any;

describe('Model tree model', () => {
  test('filters models by display name, reference name, source table, and folder', () => {
    const models = [
      model({
        displayName: '每日行情',
        referenceName: 'daily_prices',
        sourceTableName: 'stock_demo.daily_prices',
        folderPath: '股票/交易',
      }),
      model({
        displayName: '财务报告',
        referenceName: 'financial_reports',
        sourceTableName: 'stock_demo.financial_reports',
        folderPath: '股票/财务',
      }),
      model({
        displayName: '行业板块',
        referenceName: 'sectors',
        sourceTableName: 'stock_demo.sectors',
        folderPath: '基础资料',
      }),
    ];

    expect(filterModelsForTreeSearch(models, 'daily')).toEqual([models[0]]);
    expect(filterModelsForTreeSearch(models, '财务')).toEqual([models[1]]);
    expect(filterModelsForTreeSearch(models, 'stock_demo.sectors')).toEqual([
      models[2],
    ]);
    expect(filterModelsForTreeSearch(models, '股票')).toEqual([
      models[0],
      models[1],
    ]);
    expect(filterModelsForTreeSearch(models, '  ')).toBe(models);
  });

  test('collects all models in a folder for batch actions', () => {
    const taggedModel = model({
      displayName: '核心订单',
      properties: { quickAsk: true },
      folderPath: '经营/订单',
    });
    const orderModel = model({
      displayName: '订单明细',
      folderPath: '经营/订单',
    });
    const customerModel = model({
      displayName: '客户画像',
      folderPath: '经营/客户',
    });
    const financeModel = model({
      displayName: '财务汇总',
      folderPath: '财务',
    });

    expect(
      collectModelsInFolder(
        [taggedModel, orderModel, customerModel, financeModel],
        '经营',
      ),
    ).toEqual([taggedModel, orderModel, customerModel]);
  });

  test('uses backend modelId for metadata mutations when diagram id is a uuid', () => {
    expect(
      getModelMutationId(
        model({
          id: 'diagram-node-uuid',
          modelId: 42,
          displayName: '核心订单',
        }),
      ),
    ).toBe(42);
    expect(getModelMutationId(model({ id: 7, displayName: '客户' }))).toBe(7);
    expect(
      getModelMutationId(
        model({ id: 'diagram-node-uuid', displayName: '坏ID' }),
      ),
    ).toBeNull();
  });
});
