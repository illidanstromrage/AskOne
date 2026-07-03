import {
  assertSupersetReadOnlySql,
  buildSupersetUrl,
  callSupersetTool,
  readSupersetConfig,
  resolveSupersetDataset,
} from './supersetTools';
import { getProjectConfig } from '@/lib/authorization';
import { listDatasourceConfigsCached } from '@/server/configCenter/metadataCache';

jest.mock('@/lib/authorization', () => ({
  getProjectConfig: jest.fn(),
}));

jest.mock('@/server/configCenter/metadataCache', () => ({
  listDatasourceConfigsCached: jest.fn(),
}));

describe('Superset intelligent report tools', () => {
  const originalEnv = process.env;
  const mockedGetProjectConfig = getProjectConfig as jest.MockedFunction<
    typeof getProjectConfig
  >;
  const mockedListDatasourceConfigsCached =
    listDatasourceConfigsCached as jest.MockedFunction<
      typeof listDatasourceConfigsCached
    >;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.SUPERSET_BASE_URL;
    delete process.env.SUPERSET_USERNAME;
    delete process.env.SUPERSET_PASSWORD;
    delete process.env.SUPERSET_DATASET_ID;
    delete process.env.SUPERSET_DATABASE_ID;
    mockedGetProjectConfig.mockReset();
    mockedListDatasourceConfigsCached.mockReset();
    mockedGetProjectConfig.mockResolvedValue({});
    mockedListDatasourceConfigsCached.mockResolvedValue([]);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  test('reports missing Superset configuration clearly', () => {
    expect(() => readSupersetConfig()).toThrow(
      'SUPERSET_BASE_URL, SUPERSET_USERNAME, SUPERSET_PASSWORD',
    );
  });

  test('accepts SELECT and WITH SQL only', () => {
    expect(() =>
      assertSupersetReadOnlySql('select * from orders'),
    ).not.toThrow();
    expect(() =>
      assertSupersetReadOnlySql(
        'with recent as (select * from orders) select * from recent',
      ),
    ).not.toThrow();
    expect(() => assertSupersetReadOnlySql('delete from orders')).toThrow(
      '只允许 SELECT/WITH',
    );
    expect(() =>
      assertSupersetReadOnlySql('select * from orders; drop table orders'),
    ).toThrow('非只读关键字');
  });

  test('builds stable Superset resource URLs', () => {
    expect(
      buildSupersetUrl('http://localhost:8088/', '/superset/dashboard/3/'),
    ).toBe('http://localhost:8088/superset/dashboard/3/');
  });

  test('dispatches Superset MCP SQL validation tool', async () => {
    await expect(
      callSupersetTool('superset.sql.validate', {
        sql: 'select * from orders;',
      }),
    ).resolves.toMatchObject({
      valid: true,
      normalizedSql: 'select * from orders',
    });
  });

  test('resolves Superset target from project config before datasource/env fallback', async () => {
    process.env.SUPERSET_BASE_URL = 'http://localhost:8088';
    process.env.SUPERSET_USERNAME = 'admin';
    process.env.SUPERSET_PASSWORD = 'admin';
    process.env.SUPERSET_DATASET_ID = '88';
    mockedGetProjectConfig.mockResolvedValue({
      superset: { datasetId: 12, datasetName: 'Project Dataset' },
    });
    mockedListDatasourceConfigsCached.mockResolvedValue([
      {
        key: 'pg-demo',
        value: {
          projectId: 23,
          displayName: 'PostgreSQL Demo',
          superset: { datasetId: 34 },
        },
      },
    ]);

    await expect(resolveSupersetDataset({ projectId: 23 })).resolves.toEqual(
      expect.objectContaining({
        datasetId: 12,
        datasetName: 'Project Dataset',
        projectId: 23,
        source: 'project_config',
      }),
    );
  });

  test('resolves Superset target from datasource config when project config is empty', async () => {
    process.env.SUPERSET_BASE_URL = 'http://localhost:8088';
    process.env.SUPERSET_USERNAME = 'admin';
    process.env.SUPERSET_PASSWORD = 'admin';
    mockedListDatasourceConfigsCached.mockResolvedValue([
      {
        key: 'pg-demo',
        value: {
          projectId: 23,
          displayName: 'PostgreSQL Demo',
          superset: { datasetId: 34, databaseId: 7 },
        },
      },
    ]);

    await expect(resolveSupersetDataset({ projectId: 23 })).resolves.toEqual(
      expect.objectContaining({
        datasetId: 34,
        databaseId: 7,
        datasourceKey: 'pg-demo',
        datasourceName: 'PostgreSQL Demo',
        projectId: 23,
        source: 'datasource_config',
      }),
    );
  });

  test('rejects unknown Superset MCP tools', async () => {
    await expect(callSupersetTool('superset.unknown', {})).rejects.toThrow(
      '未知 Superset MCP 工具',
    );
  });
});
