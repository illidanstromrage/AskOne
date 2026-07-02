import { compactMetadata } from './askOneMetadata';

describe('askOne metadata compaction', () => {
  test('includes model and column descriptions stored in properties', () => {
    const result = compactMetadata({
      project: { id: 29, displayName: '数仓', type: 'trino' },
      manifest: {
        models: [
          {
            name: 'dwzq_warehouse_dwd_wm_tac_sec_shad_acct',
            columns: [
              { name: 'cust_no', type: 'character varying' },
              { name: 'shad_name', type: 'character varying' },
            ],
          },
        ],
      },
      models: [
        {
          id: 69,
          displayName: 'dwzq_warehouse.dwd_wm.tac_sec_shad_acct',
          referenceName: 'dwzq_warehouse_dwd_wm_tac_sec_shad_acct',
          sourceTableName: 'dwzq_warehouse.dwd_wm.tac_sec_shad_acct',
          properties: JSON.stringify({ description: '证券股东账户' }),
        },
      ],
      modelColumnsByModelId: new Map([
        [
          69,
          [
            {
              referenceName: 'cust_no',
              sourceColumnName: 'cust_no',
              displayName: 'cust_no',
              type: 'character varying',
              properties: JSON.stringify({ description: '客户号' }),
            },
            {
              referenceName: 'shad_name',
              sourceColumnName: 'shad_name',
              displayName: 'shad_name',
              type: 'character varying',
              properties: JSON.stringify({ description: '股东姓名' }),
            },
          ],
        ],
      ]),
      question: '查看 tac_sec_shad_acct 的中文注释',
      limit: 20,
      dataAccessPolicy: {},
    });

    expect(result.models[0]).toMatchObject({
      id: 69,
      description: '证券股东账户',
      columns: [
        {
          name: 'cust_no',
          description: '客户号',
        },
        {
          name: 'shad_name',
          description: '股东姓名',
        },
      ],
    });
  });

  test('returns an authoritative catalog total separate from detailed model limit', () => {
    const models = Array.from({ length: 75 }, (_, index) => ({
      id: index + 1,
      displayName: `dwzq_warehouse.dwd_wm.table_${index + 1}`,
      referenceName: `dwzq_warehouse_dwd_wm_table_${index + 1}`,
      sourceTableName: `dwzq_warehouse.dwd_wm.table_${index + 1}`,
      properties: JSON.stringify({ description: `业务表 ${index + 1}` }),
    }));

    const result = compactMetadata({
      project: { id: 29, displayName: '数仓', type: 'trino' },
      manifest: {
        models: models.map((model) => ({ name: model.referenceName })),
      },
      models,
      question: '有哪些数据可以用',
      limit: 20,
      dataAccessPolicy: {},
    });

    expect(result.totalModels).toBe(75);
    expect(result.returnedModels).toBe(20);
    expect(result.catalog).toMatchObject({
      totalModels: 75,
      returnedDetailedModels: 20,
      detailPage: {
        limit: 20,
        returned: 20,
        hasMore: true,
      },
    });
    expect(result.catalog.items).toHaveLength(75);
    expect(result.catalog.schemas).toEqual([
      { name: 'dwzq_warehouse.dwd_wm', modelCount: 75 },
    ]);
  });
});
