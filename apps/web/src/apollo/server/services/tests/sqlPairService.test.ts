import { SqlPairService } from '../sqlPairService';

const createService = () => {
  const tx = { commit: jest.fn(), rollback: jest.fn() };
  const sqlPairRepository = {
    transaction: jest.fn().mockResolvedValue(tx),
    createOne: jest.fn().mockImplementation(async (data) => ({
      id: 1,
      ...data,
    })),
    createMany: jest.fn().mockImplementation(async (items) =>
      items.map((item: any, index: number) => ({
        id: index + 1,
        ...item,
      })),
    ),
    findOneBy: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
  };
  const wrenAIAdaptor = {
    deploySqlPair: jest.fn(),
    deleteSqlPairs: jest.fn(),
  };
  const service = new SqlPairService({
    sqlPairRepository: sqlPairRepository as any,
    wrenAIAdaptor: wrenAIAdaptor as any,
    ibisAdaptor: {} as any,
  });
  return { service, sqlPairRepository, wrenAIAdaptor, tx };
};

describe('SqlPairService', () => {
  test('creates SQL pair in platform repository without old ai-service deployment', async () => {
    const { service, sqlPairRepository, wrenAIAdaptor, tx } = createService();

    await expect(
      service.createSqlPair(23, {
        question: '查订单',
        sql: 'select * from orders',
      }),
    ).resolves.toMatchObject({
      id: 1,
      projectId: 23,
      question: '查订单',
    });

    expect(sqlPairRepository.createOne).toHaveBeenCalledWith(
      {
        projectId: 23,
        question: '查订单',
        sql: 'select * from orders',
      },
      { tx },
    );
    expect(wrenAIAdaptor.deploySqlPair).not.toHaveBeenCalled();
    expect(tx.commit).toHaveBeenCalled();
  });

  test('updates and deletes SQL pairs without old ai-service deployment calls', async () => {
    const { service, sqlPairRepository, wrenAIAdaptor, tx } = createService();
    sqlPairRepository.findOneBy.mockResolvedValue({
      id: 7,
      projectId: 23,
      question: '旧问题',
      sql: 'select 1',
    });
    sqlPairRepository.updateOne.mockResolvedValue({
      id: 7,
      projectId: 23,
      question: '新问题',
      sql: 'select 1',
    });
    sqlPairRepository.deleteOne.mockResolvedValue(1);

    await expect(
      service.editSqlPair(23, 7, { question: '新问题' }),
    ).resolves.toMatchObject({ id: 7, question: '新问题' });
    await expect(service.deleteSqlPair(23, 7)).resolves.toBe(true);

    expect(wrenAIAdaptor.deploySqlPair).not.toHaveBeenCalled();
    expect(wrenAIAdaptor.deleteSqlPairs).not.toHaveBeenCalled();
    expect(tx.commit).toHaveBeenCalledTimes(2);
  });
});
