import { SqlPair } from '@server/repositories';
import { IWrenAIAdaptor } from '@server/adaptors/wrenAIAdaptor';
import { ISqlPairRepository } from '@server/repositories/sqlPairRepository';
import { getLogger } from '@server/utils';
import * as Errors from '@server/utils/error';
import { Project } from '../repositories';
import { IIbisAdaptor } from '../adaptors/ibisAdaptor';
import {
  DialectSQL,
  WrenSQL,
  QuestionsResult,
  QuestionsStatus,
} from '../models/adaptor';
import { Manifest } from '@server/mdl/type';
import { DataSourceName } from '@server/types';
import { resolveAskOneLanguage } from '@/server/askLanguage';

const logger = getLogger('SqlPairService');

export interface CreateSqlPair {
  sql: string;
  question: string;
}

export interface EditSqlPair {
  sql?: string;
  question?: string;
}

export interface ModelSubstituteOptions {
  project: Project;
  // if not given, will use the deployed manifest
  manifest: Manifest;
}

export interface ISqlPairService {
  getProjectSqlPairs(projectId: number): Promise<SqlPair[]>;
  createSqlPair(projectId: number, sqlPair: CreateSqlPair): Promise<SqlPair>;
  createSqlPairs(
    projectId: number,
    sqlPairs: CreateSqlPair[],
  ): Promise<SqlPair[]>;
  editSqlPair(
    projectId: number,
    sqlPairId: number,
    sqlPair: EditSqlPair,
  ): Promise<SqlPair>;
  deleteSqlPair(projectId: number, sqlPairId: number): Promise<boolean>;
  generateQuestions(project: Project, sqls: string[]): Promise<string[]>;
  modelSubstitute(
    sql: DialectSQL,
    options: ModelSubstituteOptions,
  ): Promise<WrenSQL>;
}

export class SqlPairService implements ISqlPairService {
  private sqlPairRepository: ISqlPairRepository;
  private wrenAIAdaptor: IWrenAIAdaptor;
  private ibisAdaptor: IIbisAdaptor;

  constructor({
    sqlPairRepository,
    wrenAIAdaptor,
    ibisAdaptor,
  }: {
    sqlPairRepository: ISqlPairRepository;
    wrenAIAdaptor: IWrenAIAdaptor;
    ibisAdaptor: IIbisAdaptor;
  }) {
    this.sqlPairRepository = sqlPairRepository;
    this.wrenAIAdaptor = wrenAIAdaptor;
    this.ibisAdaptor = ibisAdaptor;
  }

  public async modelSubstitute(
    sql: DialectSQL,
    options: ModelSubstituteOptions,
  ): Promise<WrenSQL> {
    const { manifest: mdl, project } = options;
    const { type: dataSource, connectionInfo } = project;
    if (dataSource === DataSourceName.DUCKDB) {
      // engine does not implement model substitute.
      throw Errors.create(Errors.GeneralErrorCodes.IBIS_SERVER_ERROR, {
        customMessage: 'DuckDB data source does not support model substitute.',
      });
    }
    // use the first model's table reference as default catalog and schema
    const firstModel = mdl.models?.[0];
    const catalog = firstModel?.tableReference?.catalog;
    const schema = firstModel?.tableReference?.schema;
    return await this.ibisAdaptor.modelSubstitute(sql, {
      dataSource,
      connectionInfo,
      mdl,
      catalog,
      schema,
    });
  }

  public async generateQuestions(
    project: Project,
    sqls: string[],
  ): Promise<string[]> {
    try {
      const configurations = {
        language: resolveAskOneLanguage(project.language),
      };

      const { queryId } = await this.wrenAIAdaptor.generateQuestions({
        projectId: project.id,
        configurations,
        sqls,
      });
      const result = await this.waitQuestionGenerateResult(queryId);
      if (result.error) {
        throw Errors.create(Errors.GeneralErrorCodes.GENERATE_QUESTIONS_ERROR, {
          customMessage: result.error.message,
        });
      }
      return result.questions;
    } catch (err) {
      throw Errors.create(Errors.GeneralErrorCodes.GENERATE_QUESTIONS_ERROR, {
        customMessage: err.message,
      });
    }
  }

  public async getProjectSqlPairs(projectId: number): Promise<SqlPair[]> {
    return this.sqlPairRepository.findAllBy({ projectId });
  }

  public async createSqlPair(
    projectId: number,
    sqlPair: CreateSqlPair,
  ): Promise<SqlPair> {
    const tx = await this.sqlPairRepository.transaction();
    try {
      const newPair = await this.sqlPairRepository.createOne(
        {
          ...sqlPair,
          projectId,
        },
        { tx },
      );
      await tx.commit();
      return newPair;
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  public async createSqlPairs(
    projectId: number,
    sqlPairs: CreateSqlPair[],
  ): Promise<SqlPair[]> {
    const tx = await this.sqlPairRepository.transaction();
    try {
      const newPairs = await this.sqlPairRepository.createMany(
        sqlPairs.map((pair) => ({
          ...pair,
          projectId,
        })),
        { tx },
      );
      await tx.commit();
      return newPairs;
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async editSqlPair(
    projectId: number,
    sqlPairId: number,
    sqlPair: EditSqlPair,
  ): Promise<SqlPair> {
    // First verify the SQL pair exists and belongs to the project
    const existingPair = await this.sqlPairRepository.findOneBy({
      id: sqlPairId,
      projectId,
    });
    if (!existingPair) {
      throw new Error(
        `SQL pair with ID ${sqlPairId} not found in project ${projectId}`,
      );
    }

    // Update only the provided fields
    const updatedData: Partial<SqlPair> = {
      sql: existingPair.sql,
      question: existingPair.question,
      updatedAt: new Date().toISOString(),
    };

    if (sqlPair.sql !== undefined) {
      updatedData.sql = sqlPair.sql;
    }

    if (sqlPair.question !== undefined) {
      updatedData.question = sqlPair.question;
    }
    const tx = await this.sqlPairRepository.transaction();
    try {
      const updatedSqlPair = await this.sqlPairRepository.updateOne(
        sqlPairId,
        updatedData,
        { tx },
      );
      await tx.commit();
      return updatedSqlPair;
    } catch (error) {
      logger.error(`edit sql pair failed. ${error}`);
      await tx.rollback();
      throw Errors.create(Errors.GeneralErrorCodes.DEPLOY_SQL_PAIR_ERROR, {
        customMessage: error.message,
      });
    }
  }

  async deleteSqlPair(projectId: number, sqlPairId: number): Promise<boolean> {
    // First verify the SQL pair exists and belongs to the project
    const existingPair = await this.sqlPairRepository.findOneBy({
      id: sqlPairId,
      projectId,
    });

    if (!existingPair) {
      throw new Error(
        `SQL pair with ID ${sqlPairId} not found in project ${projectId}`,
      );
    }
    const tx = await this.sqlPairRepository.transaction();
    try {
      await this.sqlPairRepository.deleteOne(sqlPairId, { tx });
      await tx.commit();
      return true;
    } catch (error) {
      logger.error(`delete sql pair failed. ${error}`);
      await tx.rollback();
      throw Errors.create(Errors.GeneralErrorCodes.DEPLOY_SQL_PAIR_ERROR, {
        customMessage: error.message,
      });
    }
  }

  private async waitQuestionGenerateResult(
    queryId: string,
  ): Promise<Partial<QuestionsResult>> {
    let result = await this.wrenAIAdaptor.getQuestionsResult(queryId);
    while (
      ![QuestionsStatus.SUCCEEDED, QuestionsStatus.FAILED].includes(
        result.status,
      )
    ) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      result = await this.wrenAIAdaptor.getQuestionsResult(queryId);
    }
    return result;
  }
}
