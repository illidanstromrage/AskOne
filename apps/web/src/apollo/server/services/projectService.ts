import crypto from 'crypto';
import * as fs from 'fs';
import path from 'path';
import { Knex } from 'knex';
import { getLogger } from '@server/utils';
import { IProjectRepository, WREN_AI_CONNECTION_INFO } from '../repositories';
import { Project } from '../repositories';
import {
  CompactTable,
  IDataSourceMetadataService,
  RecommendConstraint,
} from './metadataService';
import { DataSourceName } from '../types';
import {
  RecommendationQuestion,
  RecommendationQuestionStatus,
  WrenAIError,
} from '@server/models/adaptor';
import { encryptConnectionInfo } from '../dataSource';
import { IWrenAIAdaptor } from '../adaptors';
import { RecommendQuestionResultStatus } from './askingService';
import { IMDLService } from './mdlService';
import { ProjectRecommendQuestionBackgroundTracker } from '../backgrounds';
import { ITelemetry } from '../telemetry/telemetry';
import { getConfig } from '../config';
import { resolveAskOneLanguage } from '@/server/askLanguage';
import { getRequestContext } from '@/lib/requestContext';
import {
  buildAskBusinessFallbackQuestions,
  buildAskRecommendationContext,
} from '@/server/askRecommendationContext';
import { createAsyncTtlCache } from '@/server/asyncCache';

const config = getConfig();

const logger = getLogger('ProjectService');
logger.level = 'debug';

const dataSourceTablesCache = createAsyncTtlCache<CompactTable[]>({
  ttlMs: Number(process.env.DATASOURCE_TABLES_CACHE_TTL_MS || 60_000),
});

const SENSITIVE_PROPERTY_NAME = new Set([
  'credentials',
  'password',
  'awsSecretKey',
  'privateKey',
  'accessToken',
  'clientSecret',
  'webIdentityToken',
]);

const buildDataSourceTablesCacheKey = (project: Project) =>
  [
    project?.id,
    project?.type,
    project?.catalog,
    project?.schema,
    project?.version,
  ]
    .map((value) => String(value || ''))
    .join(':');
export interface ProjectData {
  displayName: string;
  type: DataSourceName;
  connectionInfo: WREN_AI_CONNECTION_INFO;
}

export interface ProjectRecommendationQuestionsResult {
  status: RecommendQuestionResultStatus;
  questions: RecommendationQuestion[];
  error: WrenAIError;
}
export interface IProjectService {
  createProject: (projectData: ProjectData) => Promise<Project>;
  updateProject: (
    projectId: number,
    projectData: Partial<Project>,
  ) => Promise<Project>;
  getGeneralConnectionInfo: (project: Project) => Record<string, any>;
  getProjectDataSourceTables: (
    project?: Project,
    projectId?: number,
  ) => Promise<CompactTable[]>;
  getProjectDataSourceVersion: (
    project?: Project,
    projectId?: number,
  ) => Promise<string>;
  getProjectSuggestedConstraint: (
    project?: Project,
    projectId?: number,
  ) => Promise<RecommendConstraint[]>;

  getCurrentProject: () => Promise<Project>;
  getProjectById: (projectId: number) => Promise<Project>;
  writeCredentialFile: (
    credentials: JSON,
    persistCredentialDir: string,
  ) => string;
  deleteProject: (projectId: number) => Promise<void>;
  getProjectRecommendationQuestions: () => Promise<ProjectRecommendationQuestionsResult>;

  // recommend questions
  generateProjectRecommendationQuestions: () => Promise<void>;
}

export class ProjectService implements IProjectService {
  private projectRepository: IProjectRepository;
  private metadataService: IDataSourceMetadataService;
  private mdlService: IMDLService;
  private wrenAIAdaptor: IWrenAIAdaptor;
  private projectRecommendQuestionBackgroundTracker: ProjectRecommendQuestionBackgroundTracker;
  private knex: Knex;
  constructor({
    knex,
    projectRepository,
    metadataService,
    mdlService,
    wrenAIAdaptor,
    telemetry,
  }: {
    knex: Knex;
    projectRepository: IProjectRepository;
    metadataService: IDataSourceMetadataService;
    mdlService: IMDLService;
    wrenAIAdaptor: IWrenAIAdaptor;
    telemetry: ITelemetry;
  }) {
    this.knex = knex;
    this.projectRepository = projectRepository;
    this.metadataService = metadataService;
    this.mdlService = mdlService;
    this.wrenAIAdaptor = wrenAIAdaptor;
    this.projectRecommendQuestionBackgroundTracker =
      new ProjectRecommendQuestionBackgroundTracker({
        projectRepository,
        telemetry,
        wrenAIAdaptor,
      });
  }
  public async updateProject(
    projectId: number,
    projectData: Partial<Project>,
  ): Promise<Project> {
    return await this.projectRepository.updateOne(projectId, projectData);
  }

  public async getProjectDataSourceVersion(
    project?: Project,
    projectId?: number,
  ): Promise<string> {
    const usedProject = project
      ? project
      : projectId
        ? await this.getProjectById(projectId)
        : await this.getCurrentProject();
    return await this.metadataService.getVersion(usedProject);
  }

  public async generateProjectRecommendationQuestions(): Promise<void> {
    const project = await this.getCurrentProject();
    if (!project) {
      throw new Error(`Project not found`);
    }
    await this.projectRepository.updateOne(project.id, {
      queryId: `ask-lite-recommendation-disabled:${Date.now()}`,
      questionsStatus: RecommendationQuestionStatus.FINISHED,
      questions: [],
      questionsError: {
        code: 'ASK_LITE_RECOMMENDATION_DISABLED',
        message: '推荐问题自动生成暂未启用，请直接在 Ask 中输入问题。',
      } as any,
    });
  }

  public async getProjectRecommendationQuestions() {
    const project = await this.projectRepository.getCurrentProject();
    if (!project) {
      throw new Error(`Project not found`);
    }
    const result: ProjectRecommendationQuestionsResult = {
      status: RecommendQuestionResultStatus.NOT_STARTED,
      questions: [],
      error: null,
    };
    if (project.queryId) {
      result.status = project.questionsStatus
        ? RecommendQuestionResultStatus[project.questionsStatus]
        : result.status;
      result.questions = project.questions || [];
      result.error = project.questionsError as WrenAIError;
    }
    if (result.questions.length === 0 && project.queryId) {
      result.status = RecommendQuestionResultStatus.FINISHED;
      result.questions = await this.getFallbackRecommendationQuestions();
      if (!result.questions.length && !result.error) {
        result.error = {
          code: 'NO_QUICK_ASK_MODELS',
          message:
            '当前项目没有可用于通用问数的模型标签。Ask 只会使用被标记为“通用问数”的数据模型。',
        } as any;
      }
    }
    return result;
  }

  private async getFallbackRecommendationQuestions() {
    const { manifest } = await this.mdlService.makeCurrentModelMDL();
    const recommendationContext = buildAskRecommendationContext({
      manifest,
      recentQuestions: [],
      userId: getRequestContext().userId,
    });
    const models = recommendationContext.manifest.models || [];
    return models
      .slice(0, 6)
      .flatMap(buildAskBusinessFallbackQuestions)
      .slice(0, 12);
  }

  private async getRecentAskQuestions(projectId: number) {
    try {
      const rows = await this.knex('thread_response')
        .select('thread_response.question')
        .leftJoin('thread', 'thread.id', 'thread_response.thread_id')
        .where('thread.project_id', projectId)
        .whereNotNull('thread_response.question')
        .orderBy('thread_response.created_at', 'desc')
        .limit(20);

      return rows
        .map((row) => String(row.question || '').trim())
        .filter(Boolean);
    } catch (error) {
      logger.debug(`Failed to load recent ask questions: ${error}`);
      return [];
    }
  }

  public async getCurrentProject() {
    return await this.projectRepository.getCurrentProject();
  }

  public async getProjectById(projectId: number) {
    return await this.projectRepository.findOneBy({ id: projectId });
  }

  public async getProjectDataSourceTables(
    project?: Project,
    projectId?: number,
  ) {
    const usedProject = project
      ? project
      : projectId
        ? await this.getProjectById(projectId)
        : await this.getCurrentProject();
    return dataSourceTablesCache.get(
      buildDataSourceTablesCacheKey(usedProject),
      () => this.metadataService.listTables(usedProject),
    );
  }

  public async getProjectSuggestedConstraint(
    project?: Project,
    projectId?: number,
  ) {
    const usedProject = project
      ? project
      : projectId
        ? await this.getProjectById(projectId)
        : await this.getCurrentProject();
    return await this.metadataService.listConstraints(usedProject);
  }

  public async createProject(projectData: ProjectData) {
    const projectValue = {
      displayName: projectData.displayName,
      type: projectData.type,
      catalog: 'wrenai',
      schema: 'public',
      connectionInfo: encryptConnectionInfo(
        projectData.type,
        projectData.connectionInfo,
      ),
    };
    logger.debug('Creating project...');
    const project = await this.projectRepository.createOne(projectValue);
    return project;
  }

  public writeCredentialFile(credentials: JSON, persistCredentialDir: string) {
    // create persist_credential_dir if not exists
    if (!fs.existsSync(persistCredentialDir)) {
      fs.mkdirSync(persistCredentialDir, { recursive: true });
    }
    // file name will be the hash of the credentials, file path is current working directory
    // convert credentials from base64 to string and replace all the matched "\n" with "\\n",  there are many \n in the "private_key" property
    const credentialString = JSON.stringify(credentials);
    const fileName = crypto
      .createHash('md5')
      .update(credentialString)
      .digest('hex');

    const filePath = path.join(persistCredentialDir, `${fileName}.json`);
    // check if file exists
    if (fs.existsSync(filePath)) {
      logger.debug(`File ${filePath} already exists`);
      return filePath;
    }
    fs.writeFileSync(filePath, credentialString);
    logger.debug(`Wrote credentials to file`);
    return filePath;
  }

  public async deleteProject(projectId: number): Promise<void> {
    await this.projectRepository.deleteOne(projectId);
  }

  public getGeneralConnectionInfo(project) {
    return Object.entries(project.connectionInfo).reduce(
      (acc, [key, value]) => {
        if (!SENSITIVE_PROPERTY_NAME.has(key)) {
          acc[key] = value;
        }
        return acc;
      },
      {},
    );
  }

  private getProjectRecommendationQuestionsConfig(project: Project) {
    return {
      maxCategories: config.projectRecommendationQuestionMaxCategories,
      maxQuestions: config.projectRecommendationQuestionsMaxQuestions,
      regenerate: true,
      configuration: {
        language: resolveAskOneLanguage(project.language),
      },
    };
  }
}
