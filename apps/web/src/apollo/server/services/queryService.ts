import { DataSourceName } from '@server/types';
import { Manifest } from '@server/mdl/type';
import { IWrenEngineAdaptor } from '../adaptors/wrenEngineAdaptor';
import {
  SupportedDataSource,
  IIbisAdaptor,
  IbisQueryResponse,
  ValidationRules,
  IbisResponse,
} from '../adaptors/ibisAdaptor';
import { getLogger } from '@server/utils';
import { Project } from '../repositories';
import { PostHogTelemetry, TelemetryEvent } from '../telemetry/telemetry';
import axios from 'axios';
import { getConfig } from '@server/config';
import { toIbisConnectionInfo } from '@server/dataSource';
import { DEFAULT_PREVIEW_LIMIT } from './constants';

const logger = getLogger('QueryService');
logger.level = 'debug';
const config = getConfig();

const CORE_API_DATA_SOURCE_MAP: Partial<Record<DataSourceName, string>> = {
  [DataSourceName.ATHENA]: 'athena',
  [DataSourceName.BIG_QUERY]: 'bigquery',
  [DataSourceName.CLICK_HOUSE]: 'clickhouse',
  [DataSourceName.DATABRICKS]: 'databricks',
  [DataSourceName.DUCKDB]: 'duckdb',
  [DataSourceName.MSSQL]: 'mssql',
  [DataSourceName.MYSQL]: 'mysql',
  [DataSourceName.ORACLE]: 'oracle',
  [DataSourceName.POSTGRES]: 'postgres',
  [DataSourceName.REDSHIFT]: 'redshift',
  [DataSourceName.SNOWFLAKE]: 'snowflake',
  [DataSourceName.TRINO]: 'trino',
};

export interface ColumnMetadata {
  name: string;
  type: string;
}

export interface PreviewDataResponse extends IbisResponse {
  columns: ColumnMetadata[];
  data: any[][];
  cacheHit?: boolean;
  cacheCreatedAt?: string;
  cacheOverrodeAt?: string;
  override?: boolean;
}

export interface DescribeStatementResponse {
  columns: ColumnMetadata[];
}

export interface PreviewOptions {
  project: Project;
  modelingOnly?: boolean;
  // if not given, will use the deployed manifest
  manifest: Manifest;
  limit?: number;
  dryRun?: boolean;
  refresh?: boolean;
  cacheEnabled?: boolean;
}

export interface SqlValidateOptions {
  project: Project;
  mdl: Manifest;
  modelingOnly?: boolean;
}

export interface ValidateResponse {
  valid: boolean;
  message?: string;
}

export interface IQueryService {
  preview(
    sql: string,
    options: PreviewOptions,
  ): Promise<IbisResponse | PreviewDataResponse | boolean>;

  dryPlan(sql: string, options: PreviewOptions): Promise<string>;

  describeStatement(
    sql: string,
    options: PreviewOptions,
  ): Promise<DescribeStatementResponse>;

  validate(
    project: Project,
    rule: ValidationRules,
    manifest: Manifest,
    parameters: Record<string, any>,
  ): Promise<ValidateResponse>;
}

export class QueryService implements IQueryService {
  private readonly ibisAdaptor: IIbisAdaptor;
  private readonly wrenEngineAdaptor: IWrenEngineAdaptor;
  private readonly telemetry: PostHogTelemetry;

  constructor({
    ibisAdaptor,
    wrenEngineAdaptor,
    telemetry,
  }: {
    ibisAdaptor: IIbisAdaptor;
    wrenEngineAdaptor: IWrenEngineAdaptor;
    telemetry: PostHogTelemetry;
  }) {
    this.ibisAdaptor = ibisAdaptor;
    this.wrenEngineAdaptor = wrenEngineAdaptor;
    this.telemetry = telemetry;
  }

  public async preview(
    sql: string,
    options: PreviewOptions,
  ): Promise<IbisResponse | PreviewDataResponse | boolean> {
    const {
      project,
      manifest: mdl,
      limit,
      dryRun,
      refresh,
      cacheEnabled,
    } = options;
    const { type: dataSource, connectionInfo } = project;
    if (this.useEngine(dataSource)) {
      if (dryRun) {
        logger.debug('Using wren engine to dry run');
        await this.wrenEngineAdaptor.dryRun(sql, {
          manifest: mdl,
          limit,
        });
        return true;
      } else {
        logger.debug('Using wren engine to preview');
        const data = await this.wrenEngineAdaptor.previewData(sql, mdl, limit);
        return data as PreviewDataResponse;
      }
    } else {
      this.checkDataSourceIsSupported(dataSource);
      const coreApiEndpoint = config.coreApiEndpoint;
      if (dryRun && coreApiEndpoint) {
        logger.debug('Use core api to dry run');
        await this.dryRunWithCoreApi(
          sql,
          {
            project,
            manifest: mdl,
            limit,
          },
          coreApiEndpoint,
        );
        return true;
      }
      if (!dryRun && coreApiEndpoint) {
        logger.debug('Use core api to preview data');
        const res = await this.previewWithCoreApi(
          sql,
          {
            project,
            manifest: mdl,
            limit,
          },
          coreApiEndpoint,
        );
        return res.data as PreviewDataResponse;
      }
      logger.debug('Use ibis adaptor to preview');
      if (dryRun) {
        return await this.ibisDryRun(sql, dataSource, connectionInfo, mdl);
      } else {
        return await this.ibisQuery(
          sql,
          dataSource,
          connectionInfo,
          mdl,
          limit,
          refresh,
          cacheEnabled,
        );
      }
    }
  }

  public async dryPlan(sql: string, options: PreviewOptions): Promise<string> {
    const { project } = options;
    const { type: dataSource } = project;
    if (this.useEngine(dataSource)) {
      return await this.wrenEngineAdaptor.getNativeSQL(sql, {
        manifest: options.manifest,
        modelingOnly: options.modelingOnly || false,
      });
    }

    this.checkDataSourceIsSupported(dataSource);
    const coreApiEndpoint = config.coreApiEndpoint;
    if (coreApiEndpoint) {
      logger.debug('Use core api to dry plan');
      const res = await this.dryPlanWithCoreApi(sql, options, coreApiEndpoint);
      return res.data.dialectSql;
    }

    return await this.ibisAdaptor.getNativeSql({
      dataSource,
      sql,
      mdl: options.manifest,
    });
  }

  public async describeStatement(
    sql: string,
    options: PreviewOptions,
  ): Promise<DescribeStatementResponse> {
    try {
      // preview data with limit 1 to get column metadata
      options.limit = 1;
      const res = (await this.preview(sql, options)) as PreviewDataResponse;
      return { columns: res.columns };
    } catch (err: any) {
      logger.debug(`Got error when describing statement: ${err.message}`);
      throw err;
    }
  }

  public async validate(
    project,
    rule: ValidationRules,
    manifest: Manifest,
    parameters: Record<string, any>,
  ): Promise<ValidateResponse> {
    const { type: dataSource, connectionInfo } = project;
    const res = await this.ibisAdaptor.validate(
      dataSource,
      rule,
      connectionInfo,
      manifest,
      parameters,
    );
    return res;
  }

  private useEngine(dataSource: DataSourceName): boolean {
    if (dataSource === DataSourceName.DUCKDB) {
      return true;
    } else {
      return false;
    }
  }

  private toCoreApiDataSource(dataSource: DataSourceName): string {
    const coreApiDataSource = CORE_API_DATA_SOURCE_MAP[dataSource];
    if (!coreApiDataSource) {
      throw new Error(`Unsupported datasource for core api: "${dataSource}"`);
    }
    return coreApiDataSource;
  }

  private async previewWithCoreApi(
    sql: string,
    options: PreviewOptions,
    coreApiEndpoint: string,
  ) {
    const { project, manifest, limit } = options;
    const { type: dataSource, connectionInfo } = project;
    return await axios.post(`${coreApiEndpoint}/v1/query/preview`, {
      dataSource: this.toCoreApiDataSource(dataSource),
      connectionInfo: toIbisConnectionInfo(dataSource, connectionInfo),
      manifest: this.normalizeCoreApiManifest(manifest, project, dataSource),
      sql,
      limit: limit || DEFAULT_PREVIEW_LIMIT,
    });
  }

  private async dryRunWithCoreApi(
    sql: string,
    options: PreviewOptions,
    coreApiEndpoint: string,
  ) {
    return await this.callCoreApiQuery(
      '/v1/query/dry-run',
      sql,
      options,
      coreApiEndpoint,
    );
  }

  private async dryPlanWithCoreApi(
    sql: string,
    options: PreviewOptions,
    coreApiEndpoint: string,
  ) {
    return await this.callCoreApiQuery(
      '/v1/query/dry-plan',
      sql,
      options,
      coreApiEndpoint,
    );
  }

  private async callCoreApiQuery(
    path: string,
    sql: string,
    options: PreviewOptions,
    coreApiEndpoint: string,
  ) {
    const { project, manifest, limit } = options;
    const { type: dataSource, connectionInfo } = project;
    return await axios.post(`${coreApiEndpoint}${path}`, {
      dataSource: this.toCoreApiDataSource(dataSource),
      connectionInfo: toIbisConnectionInfo(dataSource, connectionInfo),
      manifest: this.normalizeCoreApiManifest(manifest, project, dataSource),
      sql,
      limit: limit || DEFAULT_PREVIEW_LIMIT,
    });
  }

  private normalizeCoreApiManifest(
    mdl: Manifest,
    project: Project,
    dataSource: DataSourceName,
  ): Manifest {
    const firstModelTableReference = mdl.models?.find(
      (model) => model.tableReference?.catalog || model.tableReference?.schema,
    )?.tableReference;
    const normalizedMdl = {
      ...mdl,
      catalog:
        firstModelTableReference?.catalog ||
        mdl.catalog ||
        project.catalog ||
        'wren',
      schema:
        firstModelTableReference?.schema ||
        mdl.schema ||
        project.schema ||
        'public',
    };

    if (dataSource !== DataSourceName.POSTGRES) {
      return normalizedMdl;
    }

    return {
      ...normalizedMdl,
      models: normalizedMdl.models?.map((model) => {
        const hydratedModel = this.hydratePostgresModelSource(model);
        if (!hydratedModel.tableReference) {
          return hydratedModel;
        }
        const { catalog: _catalog, ...tableReference } =
          hydratedModel.tableReference;
        return { ...hydratedModel, tableReference };
      }),
    };
  }

  private hydratePostgresModelSource(model: Manifest['models'][number]) {
    if (model.tableReference || model.refSql) {
      return model;
    }

    const sourceName = model.properties?.displayName;
    if (!sourceName) {
      return model;
    }

    const parts = sourceName.split('.');
    const table = parts[parts.length - 1];
    if (!table) {
      return model;
    }

    return {
      ...model,
      tableReference: {
        catalog: parts.length >= 3 ? parts[parts.length - 3] : undefined,
        schema: parts.length >= 2 ? parts[parts.length - 2] : undefined,
        table,
      },
    };
  }

  private checkDataSourceIsSupported(dataSource: DataSourceName) {
    if (
      !Object.prototype.hasOwnProperty.call(SupportedDataSource, dataSource)
    ) {
      throw new Error(`Unsupported datasource for ibis: "${dataSource}"`);
    }
  }

  private async ibisDryRun(
    sql: string,
    dataSource: DataSourceName,
    connectionInfo: any,
    mdl: Manifest,
  ): Promise<IbisResponse> {
    const event = TelemetryEvent.IBIS_DRY_RUN;
    try {
      const res = await this.ibisAdaptor.dryRun(sql, {
        dataSource,
        connectionInfo,
        mdl,
      });
      this.sendIbisEvent(event, res, { dataSource, sql });
      return {
        correlationId: res.correlationId,
      };
    } catch (err: any) {
      this.sendIbisFailedEvent(event, err, { dataSource, sql });
      throw err;
    }
  }

  private async ibisQuery(
    sql: string,
    dataSource: DataSourceName,
    connectionInfo: any,
    mdl: Manifest,
    limit: number,
    refresh?: boolean,
    cacheEnabled?: boolean,
  ): Promise<PreviewDataResponse> {
    const event = TelemetryEvent.IBIS_QUERY;
    try {
      const res = await this.ibisAdaptor.query(sql, {
        dataSource,
        connectionInfo,
        mdl,
        limit,
        refresh,
        cacheEnabled,
      });
      this.sendIbisEvent(event, res, { dataSource, sql });
      const data = this.transformDataType(res);
      return {
        correlationId: res.correlationId,
        cacheHit: res.cacheHit,
        cacheCreatedAt: res.cacheCreatedAt,
        cacheOverrodeAt: res.cacheOverrodeAt,
        override: res.override,
        ...data,
      };
    } catch (err: any) {
      this.sendIbisFailedEvent(event, err, { dataSource, sql });
      throw err;
    }
  }

  private transformDataType(data: IbisQueryResponse): PreviewDataResponse {
    const columns = data.columns;
    const dtypes = data.dtypes;
    const transformedColumns = columns.map((column) => {
      let type = 'unknown';
      if (dtypes && dtypes[column]) {
        type = dtypes[column] === 'object' ? 'string' : dtypes[column];
      }
      if (type === 'unknown') {
        logger.debug(`Did not find type mapping for "${column}"`);
        logger.debug(
          `dtypes mapping: ${dtypes ? JSON.stringify(dtypes, null, 2) : 'undefined'} `,
        );
      }
      return {
        name: column,
        type,
      } as ColumnMetadata;
    });
    return {
      columns: transformedColumns,
      data: data.data,
    } as PreviewDataResponse;
  }

  private sendIbisEvent(
    event: TelemetryEvent,
    res: IbisResponse,
    others: Record<string, any>,
  ) {
    this.telemetry.sendEvent(event, {
      correlationId: res.correlationId,
      processTime: res.processTime,
      ...others,
    });
  }

  private sendIbisFailedEvent(
    event: TelemetryEvent,
    err: any,
    others: Record<string, any>,
  ) {
    this.telemetry.sendEvent(
      event,
      {
        correlationId: err.extensions?.other?.correlationId,
        processTime: err.extensions?.other?.processTime,
        error: err.message,
        ...others,
      },
      err.extensions?.service,
      false,
    );
  }
}
