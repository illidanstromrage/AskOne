import { TelemetryEvent } from '../../telemetry/telemetry';
import { DataSourceName } from '../../types';
import { QueryService } from '../queryService';

describe('QueryService', () => {
  let mockIbisAdaptor;
  let mockWrenEngineAdaptor;
  let mockTelemetry;
  let queryService;

  beforeEach(() => {
    mockIbisAdaptor = {
      query: jest.fn(),
      dryRun: jest.fn(),
    };
    mockWrenEngineAdaptor = {};
    mockTelemetry = new MockTelemetry();

    queryService = new QueryService({
      ibisAdaptor: mockIbisAdaptor,
      wrenEngineAdaptor: mockWrenEngineAdaptor,
      telemetry: mockTelemetry,
    });
  });

  afterEach(() => {
    mockTelemetry.records = [];
    jest.clearAllMocks();
    jest.dontMock('@server/config');
    jest.dontMock('axios');
  });

  it('should return true and send event when previewing via ibis dry run succeeds', async () => {
    mockIbisAdaptor.dryRun.mockResolvedValue({
      correlationId: '123',
      processTime: '1s',
    });

    const res = await queryService.preview('SELECT * FROM test', {
      project: { type: DataSourceName.POSTGRES, connectionInfo: {} },
      manifest: {},
      dryRun: true,
    });

    expect(res).toEqual({ correlationId: '123' });
    expect(mockTelemetry.records).toHaveLength(1);
    expect(mockTelemetry.records[0]).toEqual({
      event: TelemetryEvent.IBIS_DRY_RUN,
      properties: {
        correlationId: '123',
        processTime: '1s',
        sql: 'SELECT * FROM test',
        dataSource: DataSourceName.POSTGRES,
      },
      actionSuccess: true,
    });
  });

  it('should send event when previewing via ibis dry run fails', async () => {
    mockIbisAdaptor.dryRun.mockRejectedValue({
      message: 'Error message',
      extensions: {
        other: {
          correlationId: '123',
          processTime: '1s',
        },
      },
    });

    try {
      await queryService.preview('SELECT * FROM test', {
        project: { type: DataSourceName.POSTGRES, connectionInfo: {} },
        manifest: {},
        dryRun: true,
      });
    } catch (e) {
      expect(e.message).toEqual('Error message');
      expect(e.extensions.other.correlationId).toEqual('123');
      expect(e.extensions.other.processTime).toEqual('1s');
    }

    expect(mockTelemetry.records).toHaveLength(1);
    expect(mockTelemetry.records[0]).toEqual({
      event: TelemetryEvent.IBIS_DRY_RUN,
      properties: {
        correlationId: '123',
        processTime: '1s',
        sql: 'SELECT * FROM test',
        dataSource: DataSourceName.POSTGRES,
        error: 'Error message',
      },
      actionSuccess: false,
      service: undefined,
    });
  });

  it('should return data and send event when previewing via ibis query succeeds', async () => {
    mockIbisAdaptor.query.mockResolvedValue({
      data: [],
      columns: [],
      dtypes: [],
      correlationId: '123',
      processTime: '1s',
    });

    const res = await queryService.preview('SELECT * FROM test', {
      project: { type: DataSourceName.POSTGRES, connectionInfo: {} },
      manifest: {},
      limit: 10,
    });

    expect(res.data).toEqual([]);
    expect(mockTelemetry.records).toHaveLength(1);
    expect(mockTelemetry.records[0]).toEqual({
      event: TelemetryEvent.IBIS_QUERY,
      properties: {
        correlationId: '123',
        processTime: '1s',
        sql: 'SELECT * FROM test',
        dataSource: DataSourceName.POSTGRES,
      },
      actionSuccess: true,
    });
  });

  it('should send event when previewing via ibis query fails', async () => {
    mockIbisAdaptor.query.mockRejectedValue({
      message: 'Error message',
      extensions: {
        other: {
          correlationId: '123',
          processTime: '1s',
        },
      },
    });

    await expect(
      queryService.preview('SELECT * FROM test', {
        project: { type: DataSourceName.POSTGRES, connectionInfo: {} },
        manifest: {},
      }),
    ).rejects.toMatchObject({
      message: 'Error message',
      extensions: {
        other: {
          correlationId: '123',
          processTime: '1s',
        },
      },
    });

    expect(mockTelemetry.records).toHaveLength(1);
    expect(mockTelemetry.records[0]).toEqual({
      event: TelemetryEvent.IBIS_QUERY,
      properties: {
        correlationId: '123',
        processTime: '1s',
        sql: 'SELECT * FROM test',
        dataSource: DataSourceName.POSTGRES,
        error: 'Error message',
      },
      actionSuccess: false,
      service: undefined,
    });
  });

  it('should keep using ibis when only the legacy wren engine endpoint is configured', async () => {
    const { QueryService: LoadedQueryService, axiosPost } =
      await loadQueryServiceWithConfig({
        wrenEngineEndpoint: 'http://localhost:8080',
        coreApiEndpoint: undefined,
      });
    const ibisAdaptor = {
      query: jest.fn().mockResolvedValue({
        columns: [],
        data: [],
        dtypes: {},
        correlationId: 'ibis-1',
      }),
      dryRun: jest.fn(),
    };
    const service = new (LoadedQueryService as any)({
      ibisAdaptor,
      wrenEngineAdaptor: {} as any,
      telemetry: new MockTelemetry() as any,
    });

    const res = await service.preview('SELECT * FROM test', {
      project: { type: DataSourceName.POSTGRES, connectionInfo: {} as any },
      manifest: {},
      limit: 10,
    });

    expect(res).toMatchObject({ correlationId: 'ibis-1' });
    expect(ibisAdaptor.query).toHaveBeenCalledTimes(1);
    expect(axiosPost).not.toHaveBeenCalled();
  });

  it('should route non-duckdb previews to the explicit core api endpoint', async () => {
    const { QueryService: LoadedQueryService, axiosPost } =
      await loadQueryServiceWithConfig({
        wrenEngineEndpoint: 'http://localhost:8080',
        coreApiEndpoint: 'http://core-api:8000',
      });
    axiosPost.mockResolvedValue({ data: { columns: [], data: [] } });
    const ibisAdaptor = {
      query: jest.fn(),
      dryRun: jest.fn(),
    };
    const service = new (LoadedQueryService as any)({
      ibisAdaptor,
      wrenEngineAdaptor: {} as any,
      telemetry: new MockTelemetry() as any,
    });

    const res = await service.preview('SELECT * FROM test', {
      project: {
        type: DataSourceName.POSTGRES,
        connectionInfo: {
          host: 'localhost',
          port: 5432,
          database: 'demo',
          user: 'demo',
        } as any,
      },
      manifest: { models: [] },
      limit: 3,
    });

    expect(res).toEqual({ columns: [], data: [] });
    expect(ibisAdaptor.query).not.toHaveBeenCalled();
    expect(axiosPost).toHaveBeenCalledWith(
      'http://core-api:8000/v1/query/preview',
      expect.objectContaining({
        dataSource: 'postgres',
        sql: 'SELECT * FROM test',
        limit: 3,
      }),
    );
  });

  it('should route non-duckdb dry runs to the explicit core api endpoint', async () => {
    const { QueryService: LoadedQueryService, axiosPost } =
      await loadQueryServiceWithConfig({
        wrenEngineEndpoint: 'http://localhost:8080',
        coreApiEndpoint: 'http://core-api:8000',
      });
    axiosPost.mockResolvedValue({ data: [] });
    const service = new (LoadedQueryService as any)({
      ibisAdaptor: { query: jest.fn(), dryRun: jest.fn() },
      wrenEngineAdaptor: {} as any,
      telemetry: new MockTelemetry() as any,
    });

    const res = await service.preview('SELECT * FROM test', {
      project: { type: DataSourceName.POSTGRES, connectionInfo: {} as any },
      manifest: { models: [] },
      dryRun: true,
    });

    expect(res).toBe(true);
    expect(axiosPost).toHaveBeenCalledWith(
      'http://core-api:8000/v1/query/dry-run',
      expect.objectContaining({
        dataSource: 'postgres',
        sql: 'SELECT * FROM test',
      }),
    );
  });

  it('should route non-duckdb dry plans to the explicit core api endpoint', async () => {
    const { QueryService: LoadedQueryService, axiosPost } =
      await loadQueryServiceWithConfig({
        wrenEngineEndpoint: 'http://localhost:8080',
        coreApiEndpoint: 'http://core-api:8000',
      });
    axiosPost.mockResolvedValue({ data: { dialectSql: 'select 1' } });
    const service = new (LoadedQueryService as any)({
      ibisAdaptor: { query: jest.fn(), dryRun: jest.fn() },
      wrenEngineAdaptor: {} as any,
      telemetry: new MockTelemetry() as any,
    });

    const res = await service.dryPlan('SELECT * FROM test', {
      project: { type: DataSourceName.POSTGRES, connectionInfo: {} as any },
      manifest: { models: [] },
    });

    expect(res).toBe('select 1');
    expect(axiosPost).toHaveBeenCalledWith(
      'http://core-api:8000/v1/query/dry-plan',
      expect.objectContaining({
        dataSource: 'postgres',
        sql: 'SELECT * FROM test',
      }),
    );
  });
});

class MockTelemetry {
  records: any[] = [];
  sendEvent(
    event: TelemetryEvent,
    properties: Record<string, any> = {},
    service: any,
    actionSuccess: boolean = true,
  ) {
    this.records.push({ event, properties, service, actionSuccess });
  }
}

async function loadQueryServiceWithConfig(
  configOverrides: Record<string, any>,
) {
  jest.resetModules();
  jest.doMock('@server/config', () => ({
    getConfig: () => ({
      wrenEngineEndpoint: 'http://localhost:8080',
      ibisServerEndpoint: 'http://ibis:8000',
      experimentalEngineRustVersion: true,
      encryptionPassword: 'semantic',
      encryptionSalt: 'layer',
      ...configOverrides,
    }),
  }));
  const axiosPost = jest.fn();
  jest.doMock('axios', () => ({
    __esModule: true,
    default: {
      post: axiosPost,
    },
  }));
  const { QueryService: LoadedQueryService } = await import('../queryService');
  return { QueryService: LoadedQueryService, axiosPost };
}
