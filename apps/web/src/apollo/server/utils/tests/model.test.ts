import {
  normalizePrimaryKeys,
  updateModelPrimaryKeys,
} from '@server/utils/model';

describe('model utilities', () => {
  it('normalizes legacy and composite primary key inputs', () => {
    expect(normalizePrimaryKeys(undefined)).toEqual([]);
    expect(normalizePrimaryKeys('')).toEqual([]);
    expect(normalizePrimaryKeys('id')).toEqual(['id']);
    expect(normalizePrimaryKeys(['tenant_id', '', 'order_id'])).toEqual([
      'tenant_id',
      'order_id',
    ]);
  });

  it('updates all primary key columns for composite keys', async () => {
    const repository = {
      resetModelPrimaryKey: jest.fn().mockResolvedValue(undefined),
      setModelPrimaryKeys: jest.fn().mockResolvedValue(undefined),
    };

    await updateModelPrimaryKeys(repository as any, 42, [
      'tenant_id',
      'order_id',
    ]);

    expect(repository.resetModelPrimaryKey).toHaveBeenCalledWith(42);
    expect(repository.setModelPrimaryKeys).toHaveBeenCalledWith(42, [
      'tenant_id',
      'order_id',
    ]);
  });

  it('does not write primary key flags when no key is selected', async () => {
    const repository = {
      resetModelPrimaryKey: jest.fn().mockResolvedValue(undefined),
      setModelPrimaryKeys: jest.fn().mockResolvedValue(undefined),
    };

    await updateModelPrimaryKeys(repository as any, 42, []);

    expect(repository.resetModelPrimaryKey).toHaveBeenCalledWith(42);
    expect(repository.setModelPrimaryKeys).not.toHaveBeenCalled();
  });
});
