import { IWrenAIAdaptor } from '@server/adaptors/wrenAIAdaptor';
import {
  AskResultStatus,
  AskResultType,
  RecommendationQuestionsResult,
  RecommendationQuestion,
  WrenAIError,
  RecommendationQuestionStatus,
  ChartStatus,
  ChartAdjustmentOption,
  ProjectConfigurations,
} from '@server/models/adaptor';
import { IDeployService } from './deployService';
import { IProjectService } from './projectService';
import { IThreadRepository, Thread } from '../repositories/threadRepository';
import {
  IThreadResponseRepository,
  ThreadResponse,
  ThreadResponseAdjustmentType,
} from '../repositories/threadResponseRepository';
import { getLogger } from '@server/utils';
import { isEmpty, isNil } from 'lodash';
import { safeFormatSQL } from '@server/utils/sqlFormat';
import {
  PostHogTelemetry,
  TelemetryEvent,
  WrenService,
} from '../telemetry/telemetry';
import {
  IAskingTaskRepository,
  IViewRepository,
  Project,
  DeployStatusEnum,
} from '../repositories';
import { IQueryService, PreviewDataResponse } from './queryService';
import { IMDLService } from './mdlService';
import {
  ThreadRecommendQuestionBackgroundTracker,
  ChartBackgroundTracker,
  ChartAdjustmentBackgroundTracker,
  AdjustmentBackgroundTaskTracker,
  TrackedAdjustmentResult,
} from '../backgrounds';
import { getConfig } from '@server/config';
import { TextBasedAnswerBackgroundTracker } from '../backgrounds/textBasedAnswerBackgroundTracker';
import { IAskingTaskTracker, TrackedAskingResult } from './askingTaskTracker';
import { Knex } from 'knex';
import { getRequestContext } from '@/lib/requestContext';
import {
  normalizeAskExecutionError,
  upsertFastAskExecution,
} from '@/server/askExecution';
import { readAskCoreOptions } from '@/server/askCoreOptions';
import {
  buildAskTaskRerunPatch,
  buildSqlChangePatch,
  isPendingThreadResponseForQuestion,
} from '@/server/askResponseState';
import {
  attachModelColumnsForAskGrounding,
  buildQuickAskAiModelContext,
  buildQuickAskAuditMetadata,
  buildQuickAskQuestionGrounding,
  QuickAskSelectedModel,
} from '@/server/askQuestionGrounding';
import {
  buildLocalChartAdjustmentDetail,
  shouldUseLocalChartAdjustment,
} from '@/server/askChartAdjustment';
import { resolveAskOneLanguage } from '@/server/askLanguage';
import { stripThinking } from '@/server/llmContent';
import { isDataPreviewIntent } from '@/utils/askPreviewIntent';
import {
  getQuickAskThreadWorkState,
  getQuickAskThreadWorkStatus,
  isQuickAskThreadRunning,
} from '@/utils/quickAskThreadListState';

const config = getConfig();
const DEFAULT_QUICK_ASK_PENDING_STALE_MS = 15 * 60 * 1000;

export const buildLocalGeneralAnswerDetail = (answer: any) => {
  const content = compactText(answer);
  if (!content) return undefined;
  return {
    status: ThreadResponseAnswerStatus.FINISHED,
    content,
    numRowsUsedInLLM: 0,
  };
};

export const buildFinishedGeneralAnswerDetail = (
  trackedAskingResult?: TrackedAskingResult,
) => {
  if (
    trackedAskingResult?.type !== AskResultType.GENERAL ||
    trackedAskingResult?.status !== AskResultStatus.FINISHED
  ) {
    return undefined;
  }
  const hasSqlCandidate = (trackedAskingResult.response || []).some(
    (candidate: any) => compactText(candidate?.sql),
  );
  if (hasSqlCandidate) return undefined;
  const content = compactText(
    trackedAskingResult.askNative?.artifacts?.answer ||
      trackedAskingResult.sqlGenerationReasoning ||
      trackedAskingResult.intentReasoning,
  );
  return buildLocalGeneralAnswerDetail(content);
};

const logger = getLogger('AskingService');
logger.level = 'debug';

// const QUERY_ID_PLACEHOLDER = '0';

const isUniqueConstraintError = (error: any) =>
  error?.code === '23505' ||
  error?.code === 'SQLITE_CONSTRAINT' ||
  String(error?.message || '')
    .toLowerCase()
    .includes('unique constraint');

const compactText = (value: any) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim();

const parseStringArray = (value: any): string[] => {
  if (Array.isArray(value)) return value.map(compactText).filter(Boolean);
  if (!value || typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(compactText).filter(Boolean) : [];
  } catch {
    return [];
  }
};

const parseJsonObject = (value: any) => {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return {};
  }
};

const isEmptyArtifact = (value: any) => {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
};

const isPendingResponseShell = (response: {
  askingTaskId?: number | null;
  sql?: string | null;
  answerDetail?: any;
  breakdownDetail?: any;
  chartDetail?: any;
}) =>
  !response.askingTaskId &&
  !compactText(response.sql) &&
  isEmptyArtifact(response.answerDetail) &&
  isEmptyArtifact(response.breakdownDetail) &&
  isEmptyArtifact(response.chartDetail);

const isFreshResponseShell = (response: { createdAt?: any }) => {
  const startedAt = new Date(response.createdAt || Date.now()).getTime();
  if (!Number.isFinite(startedAt)) return true;
  return Date.now() - startedAt < DEFAULT_QUICK_ASK_PENDING_STALE_MS;
};

const isActivePendingResponseShell = (response: {
  createdAt?: any;
  askingTaskId?: number | null;
  sql?: string | null;
  answerDetail?: any;
  breakdownDetail?: any;
  chartDetail?: any;
}) => isPendingResponseShell(response) && isFreshResponseShell(response);

const isOpenResponseShell = (response: {
  sql?: string | null;
  answerDetail?: any;
  breakdownDetail?: any;
}) => {
  if (!compactText(response.sql)) return false;
  if (!isEmptyArtifact(response.answerDetail)) return false;
  return isEmptyArtifact(response.breakdownDetail);
};

export interface Task {
  id: string;
}

export interface AskingPayload {
  threadId?: number;
  language: string;
  llmProfile?: string;
  enableColumnPruning?: boolean;
  useDryPlan?: boolean;
  allowDryPlanFallback?: boolean;
  customInstruction?: string;
  quickAskSelectedModel?: QuickAskSelectedModel | null;
}

export interface AskingTaskInput {
  question: string;
}

export interface AskingDetailTaskInput {
  question?: string;
  sql?: string;
  answer?: string;
  mode?: string;
  trackedAskingResult?: TrackedAskingResult;
}

export interface AskingDetailTaskUpdateInput {
  summary?: string;
}

export enum RecommendQuestionResultStatus {
  NOT_STARTED = 'NOT_STARTED',
  GENERATING = 'GENERATING',
  FINISHED = 'FINISHED',
  FAILED = 'FAILED',
}

export interface ThreadRecommendQuestionResult {
  status: RecommendQuestionResultStatus;
  questions: RecommendationQuestion[];
  error?: WrenAIError;
}

export interface InstantRecommendedQuestionsInput {
  previousQuestions?: string[];
}

export enum ThreadResponseAnswerStatus {
  NOT_STARTED = 'NOT_STARTED',
  FETCHING_DATA = 'FETCHING_DATA',
  PREPROCESSING = 'PREPROCESSING',
  STREAMING = 'STREAMING',
  FINISHED = 'FINISHED',
  FAILED = 'FAILED',
  INTERRUPTED = 'INTERRUPTED',
}

const hasUsableAskHistorySignal = (response: ThreadResponse) => {
  if (compactText(response.sql)) return true;
  const answerContent = compactText(response.answerDetail?.content);
  if (!answerContent) return false;
  const answerStatus = compactText(response.answerDetail?.status);
  return !answerStatus || answerStatus === ThreadResponseAnswerStatus.FINISHED;
};

export const filterAskHistoryResponses = (
  responses: ThreadResponse[],
  options: { excludeThreadResponseId?: number | null } = {},
) =>
  responses
    .filter(
      (response) =>
        response.id !== Number(options.excludeThreadResponseId || 0),
    )
    .filter(hasUsableAskHistorySignal)
    .reverse();

const getTaskDetailSql = (detail: any) =>
  compactText((detail?.response || []).find((item: any) => item?.sql)?.sql);

const getTaskDetailAnswer = (detail: any) =>
  compactText(
    detail?.askNative?.artifacts?.answer ||
      detail?.sqlGenerationReasoning ||
      detail?.intentReasoning,
  );

const isFinishedTaskDetail = (detail: any) =>
  compactText(detail?.status) === AskResultStatus.FINISHED;

export const mergeAskTaskDetailsIntoHistoryResponses = (
  responses: ThreadResponse[],
  taskDetailsById: Map<number, any>,
) =>
  responses.map((response) => {
    const askingTaskId = Number(response.askingTaskId || 0);
    const detail = askingTaskId ? taskDetailsById.get(askingTaskId) : null;
    if (!detail || !isFinishedTaskDetail(detail)) return response;
    const taskSql = getTaskDetailSql(detail);
    const taskAnswer = getTaskDetailAnswer(detail);
    return {
      ...response,
      sql: response.sql || taskSql || null,
      answerDetail:
        response.answerDetail ||
        (taskAnswer
          ? {
              status: ThreadResponseAnswerStatus.FINISHED,
              content: taskAnswer,
              numRowsUsedInLLM: 0,
            }
          : response.answerDetail),
    };
  });

// adjustment input
export interface AdjustmentReasoningInput {
  tables: string[];
  sqlGenerationReasoning: string;
  projectId: number;
  llmProfile?: string;
}

export interface AdjustmentSqlInput {
  sql: string;
}

export interface IAskingService {
  /**
   * Asking task.
   */
  createAskingTask(
    input: AskingTaskInput,
    payload: AskingPayload,
    // if the asking task is rerun from a cancelled thread response
    rerunFromCancelled?: boolean,
    // if the asking task is rerun from a cancelled thread response,
    // the previous task id is the task id of the cancelled thread response
    previousTaskId?: number,
    // if the asking task is rerun from a thread response
    // the thread response id is the id of the cancelled thread response
    threadResponseId?: number,
  ): Promise<Task>;
  rerunAskingTask(
    threadResponseId: number,
    payload: AskingPayload,
  ): Promise<Task>;
  cancelAskingTask(taskId: string): Promise<void>;
  getAskingTask(taskId: string): Promise<TrackedAskingResult>;
  getAskingTaskById(id: number): Promise<TrackedAskingResult>;

  /**
   * Asking detail task.
   */
  createThread(input: AskingDetailTaskInput): Promise<Thread>;
  updateThread(
    threadId: number,
    input: Partial<AskingDetailTaskUpdateInput>,
  ): Promise<Thread>;
  deleteThread(threadId: number): Promise<void>;
  listThreads(): Promise<Thread[]>;
  createThreadResponse(
    input: AskingDetailTaskInput,
    threadId: number,
  ): Promise<ThreadResponse>;
  updateThreadResponse(
    responseId: number,
    data: { sql: string },
  ): Promise<ThreadResponse>;
  getResponsesWithThread(threadId: number): Promise<ThreadResponse[]>;
  getResponse(responseId: number): Promise<ThreadResponse>;
  generateThreadResponseBreakdown(
    threadResponseId: number,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse>;
  generateThreadResponseAnswer(
    threadResponseId: number,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse>;
  generateThreadResponseChart(
    threadResponseId: number,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse>;
  adjustThreadResponseChart(
    threadResponseId: number,
    input: ChartAdjustmentOption,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse>;
  adjustThreadResponseWithSQL(
    threadResponseId: number,
    input: AdjustmentSqlInput,
  ): Promise<ThreadResponse>;
  adjustThreadResponseAnswer(
    threadResponseId: number,
    input: AdjustmentReasoningInput,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse>;
  cancelAdjustThreadResponseAnswer(taskId: string): Promise<void>;
  rerunAdjustThreadResponseAnswer(
    threadResponseId: number,
    projectId: number,
    configurations: ProjectConfigurations,
  ): Promise<{ queryId: string }>;
  getAdjustmentTask(taskId: string): Promise<TrackedAdjustmentResult>;
  getAdjustmentTaskById(id: number): Promise<TrackedAdjustmentResult>;
  changeThreadResponseAnswerDetailStatus(
    responseId: number,
    status: ThreadResponseAnswerStatus,
    content?: string,
  ): Promise<ThreadResponse>;
  previewData(responseId: number, limit?: number): Promise<PreviewDataResponse>;
  previewBreakdownData(
    responseId: number,
    stepIndex?: number,
    limit?: number,
  ): Promise<PreviewDataResponse>;

  /**
   * Recommendation questions
   */
  createInstantRecommendedQuestions(
    input: InstantRecommendedQuestionsInput,
  ): Promise<Task>;
  getInstantRecommendedQuestions(
    queryId: string,
  ): Promise<RecommendationQuestionsResult>;
  generateThreadRecommendationQuestions(threadId: number): Promise<void>;
  getThreadRecommendationQuestions(
    threadId: number,
  ): Promise<ThreadRecommendQuestionResult>;

  deleteAllByProjectId(projectId: number): Promise<void>;
}

/**
 * utility function to check if the status is finalized
 */
const isFinalized = (status: AskResultStatus) => {
  return (
    status === AskResultStatus.FAILED ||
    status === AskResultStatus.FINISHED ||
    status === AskResultStatus.STOPPED
  );
};

/**
 * Given a list of steps, construct the SQL statement with CTEs
 * If stepIndex is provided, only construct the SQL from top to that step
 * @param steps
 * @param stepIndex
 * @returns string
 */
export const constructCteSql = (
  steps: Array<{ cteName: string; summary: string; sql: string }>,
  stepIndex?: number,
): string => {
  // validate stepIndex
  if (!isNil(stepIndex) && (stepIndex < 0 || stepIndex >= steps.length)) {
    throw new Error(`Invalid stepIndex: ${stepIndex}`);
  }

  const slicedSteps = isNil(stepIndex) ? steps : steps.slice(0, stepIndex + 1);

  // if there's only one step, return the sql directly
  if (slicedSteps.length === 1) {
    return `-- ${slicedSteps[0].summary}\n${slicedSteps[0].sql}`;
  }

  let sql = 'WITH ';
  slicedSteps.forEach((step, index) => {
    if (index === slicedSteps.length - 1) {
      // if it's the last step, remove the trailing comma.
      // no need to wrap with WITH
      sql += `\n-- ${step.summary}\n`;
      sql += `${step.sql}`;
    } else if (index === slicedSteps.length - 2) {
      // if it's the last two steps, remove the trailing comma.
      // wrap with CTE
      sql += `${step.cteName} AS`;
      sql += `\n-- ${step.summary}\n`;
      sql += `(${step.sql})`;
    } else {
      // if it's not the last step, wrap with CTE
      sql += `${step.cteName} AS`;
      sql += `\n-- ${step.summary}\n`;
      sql += `(${step.sql}),`;
    }
  });

  return sql;
};

/**
 * Background tracker to track the status of the asking breakdown task
 */
class BreakdownBackgroundTracker {
  // tasks is a kv pair of task id and thread response
  private tasks: Record<number, ThreadResponse> = {};
  private intervalTime: number;
  private wrenAIAdaptor: IWrenAIAdaptor;
  private threadResponseRepository: IThreadResponseRepository;
  private runningJobs = new Set();
  private telemetry: PostHogTelemetry;

  constructor({
    telemetry,
    wrenAIAdaptor,
    threadResponseRepository,
  }: {
    telemetry: PostHogTelemetry;
    wrenAIAdaptor: IWrenAIAdaptor;
    threadResponseRepository: IThreadResponseRepository;
  }) {
    this.telemetry = telemetry;
    this.wrenAIAdaptor = wrenAIAdaptor;
    this.threadResponseRepository = threadResponseRepository;
    this.intervalTime = 1000;
    this.start();
  }

  public start() {
    logger.info('Background tracker started');
    setInterval(() => {
      const jobs = Object.values(this.tasks).map(
        (threadResponse) => async () => {
          // check if same job is running
          if (this.runningJobs.has(threadResponse.id)) {
            return;
          }

          // mark the job as running
          this.runningJobs.add(threadResponse.id);

          // get the answer detail
          const breakdownDetail = threadResponse.breakdownDetail;

          // get the latest result from AI service
          const result = await this.wrenAIAdaptor.getAskDetailResult(
            breakdownDetail.queryId,
          );

          // check if status change
          if (breakdownDetail.status === result.status) {
            // mark the job as finished
            logger.debug(
              `Job ${threadResponse.id} status not changed, finished`,
            );
            this.runningJobs.delete(threadResponse.id);
            return;
          }

          // update database
          const updatedBreakdownDetail = {
            queryId: breakdownDetail.queryId,
            status: result?.status,
            error: result?.error,
            description: result?.response?.description,
            steps: result?.response?.steps,
          };
          logger.debug(`Job ${threadResponse.id} status changed, updating`);
          await this.threadResponseRepository.updateOne(threadResponse.id, {
            breakdownDetail: updatedBreakdownDetail,
          });

          // remove the task from tracker if it is finalized
          if (isFinalized(result.status)) {
            const eventProperties = {
              question: threadResponse.question,
              error: result.error,
            };
            if (result.status === AskResultStatus.FINISHED) {
              this.telemetry.sendEvent(
                TelemetryEvent.HOME_ANSWER_BREAKDOWN,
                eventProperties,
              );
            } else {
              this.telemetry.sendEvent(
                TelemetryEvent.HOME_ANSWER_BREAKDOWN,
                eventProperties,
                WrenService.AI,
                false,
              );
            }
            logger.debug(`Job ${threadResponse.id} is finalized, removing`);
            delete this.tasks[threadResponse.id];
          }

          // mark the job as finished
          this.runningJobs.delete(threadResponse.id);
        },
      );

      // run the jobs
      Promise.allSettled(jobs.map((job) => job())).then((results) => {
        // show reason of rejection
        results.forEach((result, index) => {
          if (result.status === 'rejected') {
            logger.error(`Job ${index} failed: ${result.reason}`);
          }
        });
      });
    }, this.intervalTime);
  }

  public addTask(threadResponse: ThreadResponse) {
    this.tasks[threadResponse.id] = threadResponse;
  }

  public getTasks() {
    return this.tasks;
  }
}

export class AskingService implements IAskingService {
  private wrenAIAdaptor: IWrenAIAdaptor;
  private deployService: IDeployService;
  private projectService: IProjectService;
  private viewRepository: IViewRepository;
  private threadRepository: IThreadRepository;
  private threadResponseRepository: IThreadResponseRepository;
  private breakdownBackgroundTracker: BreakdownBackgroundTracker;
  private textBasedAnswerBackgroundTracker: TextBasedAnswerBackgroundTracker;
  private chartBackgroundTracker: ChartBackgroundTracker;
  private chartAdjustmentBackgroundTracker: ChartAdjustmentBackgroundTracker;
  private threadRecommendQuestionBackgroundTracker: ThreadRecommendQuestionBackgroundTracker;
  private queryService: IQueryService;
  private telemetry: PostHogTelemetry;
  private mdlService: IMDLService;
  private askingTaskTracker: IAskingTaskTracker;
  private askingTaskRepository: IAskingTaskRepository;
  private adjustmentBackgroundTracker: AdjustmentBackgroundTaskTracker;
  private knex: Knex;

  constructor({
    knex,
    telemetry,
    wrenAIAdaptor,
    deployService,
    projectService,
    viewRepository,
    threadRepository,
    threadResponseRepository,
    askingTaskRepository,
    queryService,
    mdlService,
    askingTaskTracker,
  }: {
    knex: Knex;
    telemetry: PostHogTelemetry;
    wrenAIAdaptor: IWrenAIAdaptor;
    deployService: IDeployService;
    projectService: IProjectService;
    viewRepository: IViewRepository;
    threadRepository: IThreadRepository;
    threadResponseRepository: IThreadResponseRepository;
    askingTaskRepository: IAskingTaskRepository;
    queryService: IQueryService;
    mdlService: IMDLService;
    askingTaskTracker: IAskingTaskTracker;
  }) {
    this.knex = knex;
    this.wrenAIAdaptor = wrenAIAdaptor;
    this.deployService = deployService;
    this.projectService = projectService;
    this.viewRepository = viewRepository;
    this.threadRepository = threadRepository;
    this.threadResponseRepository = threadResponseRepository;
    this.telemetry = telemetry;
    this.queryService = queryService;
    this.breakdownBackgroundTracker = new BreakdownBackgroundTracker({
      telemetry,
      wrenAIAdaptor,
      threadResponseRepository,
    });
    this.textBasedAnswerBackgroundTracker =
      new TextBasedAnswerBackgroundTracker({
        wrenAIAdaptor,
        threadResponseRepository,
        threadRepository,
        projectService,
        deployService,
        queryService,
      });
    this.chartBackgroundTracker = new ChartBackgroundTracker({
      telemetry,
      wrenAIAdaptor,
      threadResponseRepository,
    });
    this.chartAdjustmentBackgroundTracker =
      new ChartAdjustmentBackgroundTracker({
        telemetry,
        wrenAIAdaptor,
        threadResponseRepository,
      });
    this.threadRecommendQuestionBackgroundTracker =
      new ThreadRecommendQuestionBackgroundTracker({
        telemetry,
        wrenAIAdaptor,
        threadRepository,
      });
    this.adjustmentBackgroundTracker = new AdjustmentBackgroundTaskTracker({
      telemetry,
      wrenAIAdaptor,
      askingTaskRepository,
      threadResponseRepository,
    });

    this.askingTaskRepository = askingTaskRepository;
    this.mdlService = mdlService;
    this.askingTaskTracker = askingTaskTracker;
  }

  private async bindAskingTaskAndRefreshResponse({
    thread,
    threadResponse,
    trackedAskingResult,
  }: {
    thread: Thread;
    threadResponse: ThreadResponse;
    trackedAskingResult?: TrackedAskingResult;
  }) {
    if (!trackedAskingResult?.taskId) return threadResponse;
    await this.askingTaskTracker.bindThreadResponse(
      trackedAskingResult.taskId,
      trackedAskingResult.queryId,
      thread.id,
      threadResponse.id,
    );
    const generalAnswerDetail =
      buildFinishedGeneralAnswerDetail(trackedAskingResult);
    if (generalAnswerDetail && !threadResponse.answerDetail?.status) {
      await this.threadResponseRepository.updateOne(threadResponse.id, {
        answerDetail: generalAnswerDetail,
      });
    }
    return (
      (await this.threadResponseRepository.findOneBy({
        id: threadResponse.id,
      })) || threadResponse
    );
  }

  private async findPendingQuickAskResponse({
    threadId,
    question,
  }: {
    threadId?: number;
    question?: string;
  }) {
    if (!threadId || !question) return null;
    const responses =
      await this.threadResponseRepository.getResponsesWithThread(threadId);
    return (
      responses.find((response) =>
        isPendingThreadResponseForQuestion(response, question),
      ) || null
    );
  }

  public async getThreadRecommendationQuestions(
    threadId: number,
  ): Promise<ThreadRecommendQuestionResult> {
    const thread = await this.threadRepository.findOneBy({ id: threadId });

    // handle not started
    const res: ThreadRecommendQuestionResult = {
      status: RecommendQuestionResultStatus.NOT_STARTED,
      questions: [],
      error: null,
    };
    if (!thread) return res;
    if (thread.queryId && thread.questionsStatus) {
      res.status = RecommendQuestionResultStatus[thread.questionsStatus]
        ? RecommendQuestionResultStatus[thread.questionsStatus]
        : res.status;
      res.questions = thread.questions || [];
      res.error = thread.questionsError as WrenAIError;
    }
    return res;
  }

  public async generateThreadRecommendationQuestions(
    threadId: number,
  ): Promise<void> {
    const thread = await this.threadRepository.findOneBy({ id: threadId });
    if (!thread) {
      throw new Error(`Thread ${threadId} not found`);
    }

    if (this.threadRecommendQuestionBackgroundTracker.isExist(thread)) {
      logger.debug(
        `thread "${threadId}" recommended questions are generating, skip the current request`,
      );
      return;
    }

    await this.threadRepository.updateOne(threadId, {
      queryId: `ask-lite-recommendation-disabled:${Date.now()}`,
      questionsStatus: RecommendationQuestionStatus.FINISHED,
      questions: [],
      questionsError: {
        code: 'ASK_LITE_RECOMMENDATION_DISABLED',
        message: '推荐问题自动生成暂未启用，请直接在 Ask 中输入问题。',
      } as any,
    });
    return;
  }

  public async initialize() {
    // list thread responses from database
    // filter status not finalized and put them into background tracker
    const threadResponses = await this.threadResponseRepository.findAll();
    const unfininshedBreakdownThreadResponses = threadResponses.filter(
      (threadResponse) =>
        threadResponse?.breakdownDetail?.status &&
        !isFinalized(
          threadResponse?.breakdownDetail?.status as AskResultStatus,
        ),
    );
    logger.info(
      `Initialization: adding unfininshed breakdown thread responses (total: ${unfininshedBreakdownThreadResponses.length}) to background tracker`,
    );
    for (const threadResponse of unfininshedBreakdownThreadResponses) {
      this.breakdownBackgroundTracker.addTask(threadResponse);
    }
  }

  /**
   * Asking task.
   */
  public async createAskingTask(
    input: AskingTaskInput,
    payload: AskingPayload,
    rerunFromCancelled?: boolean,
    previousTaskId?: number,
    threadResponseId?: number,
  ): Promise<Task> {
    const {
      threadId,
      language,
      llmProfile,
      enableColumnPruning,
      useDryPlan,
      allowDryPlanFallback,
      customInstruction,
      quickAskSelectedModel,
    } = payload;
    const requestContext = getRequestContext();
    const project = await this.projectService.getCurrentProject();
    const deployId = await this.getDeployId(project.id);
    const askCoreOptions = await readAskCoreOptions({
      projectId: project.id,
      explicitOptions: {
        enableColumnPruning,
        useDryPlan,
        allowDryPlanFallback,
        customInstruction,
      },
    });
    const projectModels = await this.knex('model')
      .where({ project_id: project.id })
      .select(
        'id',
        'reference_name as referenceName',
        'source_table_name as sourceTableName',
        'display_name as displayName',
        'properties',
      );
    const modelColumns = projectModels.length
      ? await this.knex('model_column')
          .whereIn(
            'model_id',
            projectModels.map((model) => model.id),
          )
          .select(
            'model_id as modelId',
            'reference_name as referenceName',
            'source_column_name as sourceColumnName',
            'display_name as displayName',
            'type',
            'is_calculated as isCalculated',
            'properties',
          )
      : [];
    const projectModelsWithFields = attachModelColumnsForAskGrounding(
      projectModels,
      modelColumns,
    );
    const groundedQuestion = buildQuickAskQuestionGrounding({
      question: input.question,
      models: projectModelsWithFields,
      customInstruction: askCoreOptions.customInstruction,
      selectedModel: quickAskSelectedModel,
    });
    const quickAsk = buildQuickAskAuditMetadata(groundedQuestion);

    const pendingThreadResponse = await this.findPendingQuickAskResponse({
      threadId,
      question: input.question,
    });
    if (
      threadId &&
      !rerunFromCancelled &&
      (await this.hasActiveQuickAskWork(threadId, {
        excludeThreadResponseId: pendingThreadResponse?.id,
      }))
    ) {
      throw new Error('当前通用问数会话仍在执行，请等待完成后再继续。');
    }
    // if it's a follow-up question, then the input will have a threadId
    // then use the threadId to get the sql and get the steps of last thread response
    // construct it into AskHistory and pass to ask
    const historyExcludeThreadResponseId =
      threadResponseId || pendingThreadResponse?.id;
    const histories = threadId
      ? await this.getAskingHistory(threadId, historyExcludeThreadResponseId)
      : null;

    const response = await this.askingTaskTracker.createAskingTask({
      query: groundedQuestion.query,
      histories,
      deployId,
      projectId: project.id,
      userId: requestContext.userId,
      userEmail: requestContext.email,
      userRoles: requestContext.roles,
      configurations: { language, llmProfile },
      ...askCoreOptions,
      customInstruction: groundedQuestion.customInstruction,
      tables: groundedQuestion.tables,
      modelContext: buildQuickAskAiModelContext(groundedQuestion.models),
      auditMetadata: { quickAsk },
      rerunFromCancelled,
      previousTaskId,
      threadId,
      threadResponseId: historyExcludeThreadResponseId,
    });
    return {
      id: response.queryId,
    };
  }

  public async rerunAskingTask(
    threadResponseId: number,
    payload: AskingPayload,
  ): Promise<Task> {
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: threadResponseId,
    });

    if (!threadResponse) {
      throw new Error(`Thread response ${threadResponseId} not found`);
    }
    if (!threadResponse.askingTaskId) {
      throw new Error('当前回答缺少 Ask 任务记录，请重新提问后再运行');
    }

    // get the original question and ask again
    const question = threadResponse.question;
    const input = {
      question,
    };
    const askingPayload = {
      ...payload,
      // it's possible that the threadId is not provided in the payload
      // so we'll just use the threadId from the thread response
      threadId: threadResponse.threadId,
    };
    const task = await this.createAskingTask(
      input,
      askingPayload,
      true,
      threadResponse.askingTaskId,
      threadResponseId,
    );
    await this.threadResponseRepository.updateOne(
      threadResponseId,
      buildAskTaskRerunPatch(threadResponse.askingTaskId),
    );
    return task;
  }

  public async cancelAskingTask(taskId: string): Promise<void> {
    const eventName = TelemetryEvent.HOME_CANCEL_ASK;
    try {
      await this.askingTaskTracker.cancelAskingTask(taskId);
      this.telemetry.sendEvent(eventName, {});
    } catch (err: any) {
      this.telemetry.sendEvent(eventName, {}, err.extensions?.service, false);
      throw err;
    }
  }

  public async getAskingTask(
    taskId: string,
  ): Promise<TrackedAskingResult | null> {
    return this.askingTaskTracker.getAskingResult(taskId);
  }

  public async getAskingTaskById(
    id: number,
  ): Promise<TrackedAskingResult | null> {
    return this.askingTaskTracker.getAskingResultById(id);
  }

  /**
   * Asking detail task.
   * The process of creating a thread is as follows:
   * 1. create a thread and the first thread response
   * 2. create a task on AI service to generate the detail
   * 3. update the thread response with the task id
   */
  public async createThread(input: AskingDetailTaskInput): Promise<Thread> {
    // 1. create a thread and the first thread response
    const { id } = await this.projectService.getCurrentProject();
    const requestContext = getRequestContext();
    const thread = await this.threadRepository.createOne({
      projectId: id,
      summary: input.question,
      ownerUserId: requestContext.userId || requestContext.email,
      ownerUserEmail: requestContext.email || requestContext.userId,
    });

    const threadResponse = await this.threadResponseRepository.createOne({
      threadId: thread.id,
      question: input.question,
      sql: input.sql,
      answerDetail: input.answer
        ? {
            status: ThreadResponseAnswerStatus.FINISHED,
            content: input.answer,
            numRowsUsedInLLM: 0,
          }
        : undefined,
      askingTaskId: input.trackedAskingResult?.taskId,
    });

    const boundThreadResponse = await this.bindAskingTaskAndRefreshResponse({
      thread,
      threadResponse,
      trackedAskingResult: input.trackedAskingResult,
    });

    await this.recordFastAskExecution(thread.projectId, boundThreadResponse);

    // return the task id
    return thread;
  }

  public async listThreads(): Promise<Thread[]> {
    const { id } = await this.projectService.getCurrentProject();
    const requestContext = getRequestContext();
    const threads = await this.threadRepository.listAllTimeDescOrder(
      id,
      requestContext.email,
    );
    return await this.attachThreadWorkStates(threads);
  }

  private async attachThreadWorkStates(threads: Thread[]): Promise<Thread[]> {
    const threadIds = threads.map((thread) => thread.id).filter(Boolean);
    if (!threadIds.length) return threads;

    const responseRows = await this.knex('thread_response')
      .select(
        'id',
        'thread_id as threadId',
        'asking_task_id as askingTaskId',
        'sql',
        'answer_detail as answerDetail',
        'breakdown_detail as breakdownDetail',
        'chart_detail as chartDetail',
        'created_at as createdAt',
      )
      .whereIn('thread_id', threadIds)
      .orderBy('thread_id', 'asc')
      .orderBy('created_at', 'desc');

    const responseThreadIdById = new Map<number, number>();
    const responsesByThreadId = new Map<number, any[]>();
    responseRows.forEach((response) => {
      const threadId = Number(response.threadId);
      const parsedResponse = {
        id: Number(response.id),
        threadId,
        askingTaskId: response.askingTaskId
          ? Number(response.askingTaskId)
          : null,
        sql: response.sql,
        answerDetail: parseJsonObject(response.answerDetail),
        breakdownDetail: parseJsonObject(response.breakdownDetail),
        chartDetail: parseJsonObject(response.chartDetail),
        createdAt: response.createdAt,
      };
      responseThreadIdById.set(parsedResponse.id, threadId);
      const rows = responsesByThreadId.get(threadId) || [];
      rows.push(parsedResponse);
      responsesByThreadId.set(threadId, rows);
    });

    const responseIds = responseRows.map((response) => Number(response.id));
    const taskRowsQuery = this.knex('asking_task')
      .select(
        'thread_id as threadId',
        'thread_response_id as threadResponseId',
        'detail',
      )
      .whereIn('thread_id', threadIds);
    if (responseIds.length) {
      taskRowsQuery.orWhereIn('thread_response_id', responseIds);
    }
    const taskRows = await taskRowsQuery.orderBy('created_at', 'desc');
    const tasksByThreadId = new Map<number, any[]>();
    taskRows.forEach((task) => {
      const threadId =
        Number(task.threadId) ||
        responseThreadIdById.get(Number(task.threadResponseId));
      if (!threadId) return;
      const rows = tasksByThreadId.get(threadId) || [];
      rows.push(parseJsonObject(task.detail));
      tasksByThreadId.set(threadId, rows);
    });

    return threads.map((thread) => {
      const tasks = tasksByThreadId.get(thread.id) || [];
      const responses = responsesByThreadId.get(thread.id) || [];
      const state = getQuickAskThreadWorkState({
        askingTaskStatuses: tasks.map((task) => task?.status),
        answerStatuses: responses.map(
          (response) => response.answerDetail?.status,
        ),
        breakdownStatuses: responses.map(
          (response) => response.breakdownDetail?.status,
        ),
        chartStatuses: responses.map(
          (response) => response.chartDetail?.status,
        ),
        hasPendingResponse: responses.some(isActivePendingResponseShell),
        hasOpenResponse: responses.some(isOpenResponseShell),
      });
      return {
        ...thread,
        ...state,
        workStatus: getQuickAskThreadWorkStatus(state),
        isRunning: isQuickAskThreadRunning(state),
      };
    });
  }

  private async hasActiveQuickAskWork(
    threadId: number,
    options: {
      excludeThreadResponseId?: number | null;
    } = {},
  ) {
    const responseRows = await this.knex('thread_response')
      .select(
        'id',
        'thread_id as threadId',
        'asking_task_id as askingTaskId',
        'sql',
        'answer_detail as answerDetail',
        'breakdown_detail as breakdownDetail',
        'chart_detail as chartDetail',
        'created_at as createdAt',
      )
      .where({ thread_id: threadId })
      .orderBy('created_at', 'desc');

    const responses = responseRows
      .map((response) => ({
        id: Number(response.id),
        askingTaskId: response.askingTaskId
          ? Number(response.askingTaskId)
          : null,
        sql: response.sql,
        answerDetail: parseJsonObject(response.answerDetail),
        breakdownDetail: parseJsonObject(response.breakdownDetail),
        chartDetail: parseJsonObject(response.chartDetail),
        createdAt: response.createdAt,
      }))
      .filter(
        (response) =>
          response.id !== Number(options.excludeThreadResponseId || 0),
      );

    const responseIds = responses.map((response) => response.id);
    const taskRowsQuery = this.knex('asking_task')
      .select('thread_response_id as threadResponseId', 'detail')
      .where({ thread_id: threadId });
    if (responseIds.length) {
      taskRowsQuery.orWhereIn('thread_response_id', responseIds);
    }
    const taskRows = await taskRowsQuery.orderBy('created_at', 'desc');
    const excludedResponseId = Number(options.excludeThreadResponseId || 0);
    const tasks = taskRows
      .filter(
        (task) => Number(task.threadResponseId || 0) !== excludedResponseId,
      )
      .map((task) => parseJsonObject(task.detail));
    const state = getQuickAskThreadWorkState({
      askingTaskStatuses: tasks.map((task) => task?.status),
      answerStatuses: responses.map(
        (response) => response.answerDetail?.status,
      ),
      breakdownStatuses: responses.map(
        (response) => response.breakdownDetail?.status,
      ),
      chartStatuses: responses.map((response) => response.chartDetail?.status),
      hasPendingResponse: responses.some(isActivePendingResponseShell),
      hasOpenResponse: responses.some(isOpenResponseShell),
    });
    return isQuickAskThreadRunning(state);
  }

  public async updateThread(
    threadId: number,
    input: Partial<AskingDetailTaskUpdateInput>,
  ): Promise<Thread> {
    // if input is empty, throw error
    if (isEmpty(input)) {
      throw new Error('Update thread input is empty');
    }

    return this.threadRepository.updateOne(threadId, {
      summary: input.summary,
    });
  }

  public async deleteThread(threadId: number): Promise<void> {
    await this.threadRepository.deleteOne(threadId);
  }

  public async createThreadResponse(
    input: AskingDetailTaskInput,
    threadId: number,
  ): Promise<ThreadResponse> {
    const thread = await this.threadRepository.findOneBy({
      id: threadId,
    });

    if (!thread) {
      throw new Error(`Thread ${threadId} not found`);
    }

    const findExistingTrackedResponse = async () => {
      if (!input.trackedAskingResult?.taskId) return null;
      return this.threadResponseRepository.findOneBy({
        threadId: thread.id,
        askingTaskId: input.trackedAskingResult.taskId,
      });
    };

    const existing = await findExistingTrackedResponse();
    if (existing) return existing;

    if (
      !input.trackedAskingResult?.taskId &&
      (await this.hasActiveQuickAskWork(thread.id))
    ) {
      throw new Error('当前通用问数会话仍在执行，请等待完成后再继续。');
    }

    const pendingResponse = await this.findPendingQuickAskResponse({
      threadId: thread.id,
      question: input.question,
    });
    if (pendingResponse && input.trackedAskingResult?.taskId) {
      const updatedPendingResponse =
        await this.threadResponseRepository.updateOne(pendingResponse.id, {
          askingTaskId: input.trackedAskingResult.taskId,
        });
      const boundThreadResponse = await this.bindAskingTaskAndRefreshResponse({
        thread,
        threadResponse: updatedPendingResponse,
        trackedAskingResult: input.trackedAskingResult,
      });
      await this.recordFastAskExecution(thread.projectId, boundThreadResponse);
      return boundThreadResponse;
    }

    let threadResponse: ThreadResponse;
    try {
      threadResponse = await this.threadResponseRepository.createOne({
        threadId: thread.id,
        question: input.question,
        sql: input.sql,
        answerDetail: input.answer
          ? {
              status: ThreadResponseAnswerStatus.FINISHED,
              content: input.answer,
              numRowsUsedInLLM: 0,
            }
          : undefined,
        askingTaskId: input.trackedAskingResult?.taskId,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const racedExisting = await findExistingTrackedResponse();
        if (racedExisting) return racedExisting;
      }
      throw error;
    }

    const boundThreadResponse = await this.bindAskingTaskAndRefreshResponse({
      thread,
      threadResponse,
      trackedAskingResult: input.trackedAskingResult,
    });

    await this.recordFastAskExecution(thread.projectId, boundThreadResponse);

    return boundThreadResponse;
  }

  public async updateThreadResponse(
    responseId: number,
    data: { sql: string },
  ): Promise<ThreadResponse> {
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: responseId,
    });
    if (!threadResponse) {
      throw new Error(`Thread response ${responseId} not found`);
    }

    return await this.threadResponseRepository.updateOne(
      responseId,
      buildSqlChangePatch(threadResponse, data.sql),
    );
  }

  public async generateThreadResponseBreakdown(
    threadResponseId: number,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse> {
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: threadResponseId,
    });

    if (!threadResponse) {
      throw new Error(`Thread response ${threadResponseId} not found`);
    }

    // 1. create a task on AI service to generate the detail
    const response = await this.wrenAIAdaptor.generateAskDetail({
      query: threadResponse.question,
      sql: threadResponse.sql,
      configurations,
    });

    // 2. update the thread response with breakdown detail
    const updatedThreadResponse = await this.threadResponseRepository.updateOne(
      threadResponse.id,
      {
        breakdownDetail: {
          queryId: response.queryId,
          status: AskResultStatus.UNDERSTANDING,
        },
      },
    );

    // 3. put the task into background tracker
    this.breakdownBackgroundTracker.addTask(updatedThreadResponse);

    // return the task id
    return updatedThreadResponse;
  }

  public async generateThreadResponseAnswer(
    threadResponseId: number,
  ): Promise<ThreadResponse> {
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: threadResponseId,
    });

    if (!threadResponse) {
      throw new Error(`Thread response ${threadResponseId} not found`);
    }

    if (
      !threadResponse.sql &&
      (await this.isFinishedGeneralThreadResponse(threadResponse))
    ) {
      return threadResponse;
    }

    // update with initial status
    const updatedThreadResponse = await this.threadResponseRepository.updateOne(
      threadResponse.id,
      {
        answerDetail: {
          status: ThreadResponseAnswerStatus.NOT_STARTED,
        },
      },
    );

    // put the task into background tracker
    this.textBasedAnswerBackgroundTracker.addTask(updatedThreadResponse);

    return updatedThreadResponse;
  }

  private async isFinishedGeneralThreadResponse(
    threadResponse: ThreadResponse,
  ) {
    if (!threadResponse.askingTaskId) return false;
    const task = await this.askingTaskRepository.findOneBy({
      id: threadResponse.askingTaskId,
    });
    const detail = task?.detail as any;
    return (
      detail?.type === AskResultType.GENERAL &&
      detail?.status === AskResultStatus.FINISHED
    );
  }

  public async generateThreadResponseChart(
    threadResponseId: number,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse> {
    const project = await this.projectService.getCurrentProject();
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: threadResponseId,
    });

    if (!threadResponse) {
      throw new Error(`Thread response ${threadResponseId} not found`);
    }

    if (!threadResponse.sql) {
      return this.threadResponseRepository.updateOne(threadResponse.id, {
        chartDetail: {
          status: ChartStatus.FAILED,
          error: {
            message:
              '当前回答没有生成 SQL，无法生成图表。请先提出需要统计、排行或趋势分析的问题。',
            shortMessage: '无 SQL，无法生成图表',
          },
        },
      });
    }

    if (
      isDataPreviewIntent({
        question: threadResponse.question,
        sql: threadResponse.sql,
      })
    ) {
      return this.threadResponseRepository.updateOne(threadResponse.id, {
        chartDetail: {
          status: ChartStatus.FAILED,
          error: {
            message:
              '当前问题是明细预览，系统不会自动生成图表。请提出趋势、排行、占比、分布或对比类问题后再生成图表。',
            shortMessage: '预览问题不自动生成图表',
          },
        },
      });
    }

    const deployment = await this.deployService.getLastDeployment(project.id);
    let previewData: PreviewDataResponse;
    try {
      previewData = (await this.queryService.preview(threadResponse.sql, {
        project,
        manifest: deployment.manifest,
        limit: 500,
        modelingOnly: false,
      })) as PreviewDataResponse;
      if (typeof previewData === 'boolean') {
        throw new Error('查询没有返回可生成图表的数据');
      }
    } catch (error: any) {
      return this.threadResponseRepository.updateOne(threadResponse.id, {
        chartDetail: {
          status: ChartStatus.FAILED,
          error: {
            message: error.message || '生成图表前预览 SQL 失败',
            shortMessage: '图表预览失败',
          },
        },
      });
    }

    // 1. create a task on AI service to generate the chart
    const response = await this.wrenAIAdaptor.generateChart({
      query: threadResponse.question,
      sql: threadResponse.sql,
      data: {
        columns: previewData.columns,
        data: previewData.data,
      },
      projectId: String(project.id),
      configurations,
      customInstruction:
        'Generate the chart from the SQL result shape and values. If the current SQL result has chart-suitable fields, such as a temporal or ordinal field plus a quantitative field, create the chart even if the original question was a data preview. Return no chart only when the returned data itself is not suitable for visualization.',
    });

    // 2. update the thread response with chart detail
    const updatedThreadResponse = await this.threadResponseRepository.updateOne(
      threadResponse.id,
      {
        chartDetail: {
          queryId: response.queryId,
          status: ChartStatus.FETCHING,
        },
      },
    );

    // 3. put the task into background tracker
    this.chartBackgroundTracker.addTask(updatedThreadResponse);

    return updatedThreadResponse;
  }

  public async adjustThreadResponseChart(
    threadResponseId: number,
    input: ChartAdjustmentOption,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse> {
    const project = await this.projectService.getCurrentProject();
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: threadResponseId,
    });

    if (!threadResponse) {
      throw new Error(`Thread response ${threadResponseId} not found`);
    }

    if (shouldUseLocalChartAdjustment(input)) {
      const chartDetail = buildLocalChartAdjustmentDetail({
        chartDetail: threadResponse.chartDetail,
        adjustment: input,
      });
      if (!chartDetail) {
        throw new Error('请选择至少一个 X 轴字段和一个 Y 轴字段');
      }
      const updatedThreadResponse =
        await this.threadResponseRepository.updateOne(threadResponse.id, {
          chartDetail,
        });
      await this.recordFastAskExecution(project.id, updatedThreadResponse, {
        chartAdjustment: {
          mode: 'local_multi_axis',
          chartType: input.chartType,
          xAxis: input.xAxis,
          yAxis: input.yAxis,
          color: input.color,
        },
      });
      return updatedThreadResponse;
    }

    // 1. create a task on AI service to adjust the chart
    const response = await this.wrenAIAdaptor.adjustChart({
      query: threadResponse.question,
      sql: threadResponse.sql,
      adjustmentOption: input,
      chartSchema: threadResponse.chartDetail?.chartSchema,
      projectId: String(project.id),
      configurations,
    });

    // 2. update the thread response with chart detail
    const updatedThreadResponse = await this.threadResponseRepository.updateOne(
      threadResponse.id,
      {
        chartDetail: {
          queryId: response.queryId,
          status: ChartStatus.FETCHING,
          adjustment: true,
        },
      },
    );

    // 3. put the task into background tracker
    this.chartAdjustmentBackgroundTracker.addTask(updatedThreadResponse);

    return updatedThreadResponse;
  }

  public async getResponsesWithThread(threadId: number) {
    return this.threadResponseRepository.getResponsesWithThread(threadId);
  }

  public async getResponse(responseId: number) {
    const response = await this.threadResponseRepository.findOneBy({
      id: responseId,
    });
    if (!response) return response;
    const thread = await this.threadRepository.findOneBy({
      id: response.threadId,
    });
    if (thread) {
      await this.recordFastAskExecution(thread.projectId, response);
    }
    return response;
  }

  private async recordFastAskExecution(
    projectId: number,
    threadResponse: ThreadResponse,
    extraOutputArtifacts?: Record<string, any>,
  ) {
    try {
      const requestContext = getRequestContext();
      const askingTask = threadResponse.askingTaskId
        ? await this.askingTaskRepository.findOneBy({
            id: threadResponse.askingTaskId,
          })
        : null;
      await upsertFastAskExecution({
        knex: this.knex,
        projectId,
        userId: requestContext.userId,
        userEmail: requestContext.email,
        threadResponse,
        askingTask,
        extraOutputArtifacts,
      });
    } catch (error) {
      logger.warn('failed to record fast ask execution', error);
    }
  }

  public async previewData(responseId: number, limit?: number) {
    const response = await this.getResponse(responseId);
    if (!response) {
      throw new Error(`Thread response ${responseId} not found`);
    }
    const project = await this.projectService.getCurrentProject();
    const deployment = await this.deployService.getLastDeployment(project.id);
    const mdl = deployment.manifest;
    const eventName = TelemetryEvent.HOME_PREVIEW_ANSWER;
    const startedAt = Date.now();
    try {
      const data = (await this.queryService.preview(response.sql, {
        project,
        manifest: mdl,
        limit,
      })) as PreviewDataResponse;
      await this.recordFastAskExecution(project.id, response, {
        previewData: {
          status: 'SUCCEEDED',
          rowCount: Array.isArray(data?.data) ? data.data.length : 0,
          columnCount: Array.isArray(data?.columns) ? data.columns.length : 0,
          limit,
          latencyMs: Date.now() - startedAt,
          previewedAt: new Date().toISOString(),
        },
      });
      this.telemetry.sendEvent(eventName, { sql: response.sql });
      return data;
    } catch (err: any) {
      const normalizedError = normalizeAskExecutionError(err);
      await this.recordFastAskExecution(project.id, response, {
        previewData: {
          status: 'FAILED',
          limit,
          latencyMs: Date.now() - startedAt,
          previewedAt: new Date().toISOString(),
          error: normalizedError,
        },
      });
      this.telemetry.sendEvent(
        eventName,
        { sql: response.sql, error: normalizedError?.message || err.message },
        err.extensions?.service,
        false,
      );
      throw err;
    }
  }

  /**
   * this function is used to preview the data of a thread response
   * get the target thread response and get the steps
   * construct the CTEs and get the data
   * @param responseId: the id of the thread response
   * @param stepIndex: the step in the response detail
   * @returns Promise<QueryResponse>
   */
  public async previewBreakdownData(
    responseId: number,
    stepIndex?: number,
    limit?: number,
  ): Promise<PreviewDataResponse> {
    const response = await this.getResponse(responseId);
    if (!response) {
      throw new Error(`Thread response ${responseId} not found`);
    }
    const project = await this.projectService.getCurrentProject();
    const deployment = await this.deployService.getLastDeployment(project.id);
    const mdl = deployment.manifest;
    const steps = response?.breakdownDetail?.steps;
    const sql = safeFormatSQL(constructCteSql(steps, stepIndex));
    const eventName = TelemetryEvent.HOME_PREVIEW_ANSWER;
    try {
      const data = (await this.queryService.preview(sql, {
        project,
        manifest: mdl,
        limit,
      })) as PreviewDataResponse;
      this.telemetry.sendEvent(eventName, { sql });
      return data;
    } catch (err: any) {
      this.telemetry.sendEvent(
        eventName,
        { sql, error: err.message },
        err.extensions?.service,
        false,
      );
      throw err;
    }
  }

  public async createInstantRecommendedQuestions(
    _input: InstantRecommendedQuestionsInput,
  ): Promise<Task> {
    return { id: `ask-lite-recommendation-disabled:${Date.now()}` };
  }

  public async getInstantRecommendedQuestions(
    queryId: string,
  ): Promise<RecommendationQuestionsResult> {
    if (queryId.startsWith('ask-lite-recommendation-disabled:')) {
      return {
        status: RecommendationQuestionStatus.FINISHED,
        response: { questions: [] },
        error: null,
      } as any;
    }
    const response =
      await this.wrenAIAdaptor.getRecommendationQuestionsResult(queryId);
    return response;
  }

  public async deleteAllByProjectId(projectId: number): Promise<void> {
    // delete all threads
    await this.threadRepository.deleteAllBy({ projectId });
  }

  public async changeThreadResponseAnswerDetailStatus(
    responseId: number,
    status: ThreadResponseAnswerStatus,
    content?: string,
  ): Promise<ThreadResponse> {
    const response = await this.threadResponseRepository.findOneBy({
      id: responseId,
    });
    if (!response) {
      throw new Error(`Thread response ${responseId} not found`);
    }

    if (response.answerDetail?.status === status) {
      return;
    }

    const updatedResponse = await this.threadResponseRepository.updateOne(
      responseId,
      {
        answerDetail: {
          ...response.answerDetail,
          status,
          content: stripThinking(content),
        },
      },
    );

    return updatedResponse;
  }

  private async getDeployId(projectId?: number) {
    const id = projectId || (await this.projectService.getCurrentProject()).id;
    const lastDeploy = await this.deployService.getLastDeployment(id);
    if (!lastDeploy?.hash) {
      const { manifest } = await this.mdlService.makeCurrentModelMDL();
      const deployResult = await this.deployService.deploy(manifest, id);
      if (deployResult.status !== DeployStatusEnum.SUCCESS) {
        throw new Error(
          deployResult.error ||
            'MODEL_NOT_DEPLOYED: 自动部署失败，请先在建模页点击“部署”。',
        );
      }
      const deployed = await this.deployService.getLastDeployment(id);
      if (!deployed?.hash) {
        throw new Error('MODEL_NOT_DEPLOYED: 自动部署后仍未找到部署版本。');
      }
      return deployed.hash;
    }
    return lastDeploy.hash;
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

  public async adjustThreadResponseWithSQL(
    threadResponseId: number,
    input: AdjustmentSqlInput,
  ): Promise<ThreadResponse> {
    const response = await this.threadResponseRepository.findOneBy({
      id: threadResponseId,
    });
    if (!response) {
      throw new Error(`Thread response ${threadResponseId} not found`);
    }

    return await this.threadResponseRepository.createOne({
      sql: input.sql,
      threadId: response.threadId,
      question: response.question,
      adjustment: {
        type: ThreadResponseAdjustmentType.APPLY_SQL,
        payload: {
          originalThreadResponseId: response.id,
          sql: input.sql,
        },
      },
    });
  }

  public async adjustThreadResponseAnswer(
    threadResponseId: number,
    input: AdjustmentReasoningInput,
    configurations: ProjectConfigurations,
  ): Promise<ThreadResponse> {
    const originalThreadResponse =
      await this.threadResponseRepository.findOneBy({
        id: threadResponseId,
      });
    if (!originalThreadResponse) {
      throw new Error(`Thread response ${threadResponseId} not found`);
    }

    const { createdThreadResponse } =
      await this.adjustmentBackgroundTracker.createAdjustmentTask({
        threadId: originalThreadResponse.threadId,
        tables: input.tables,
        sqlGenerationReasoning: input.sqlGenerationReasoning,
        sql: originalThreadResponse.sql,
        projectId: input.projectId,
        configurations,
        question: originalThreadResponse.question,
        originalThreadResponseId: originalThreadResponse.id,
      });
    return createdThreadResponse;
  }

  public async cancelAdjustThreadResponseAnswer(taskId: string): Promise<void> {
    // call cancelAskFeedback on AI service
    await this.adjustmentBackgroundTracker.cancelAdjustmentTask(taskId);
  }

  public async rerunAdjustThreadResponseAnswer(
    threadResponseId: number,
    projectId: number,
    configurations: ProjectConfigurations,
  ): Promise<{ queryId: string }> {
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: threadResponseId,
    });
    if (!threadResponse) {
      throw new Error(`Thread response ${threadResponseId} not found`);
    }

    const { queryId } =
      await this.adjustmentBackgroundTracker.rerunAdjustmentTask({
        threadId: threadResponse.threadId,
        threadResponseId,
        projectId,
        configurations,
      });
    return { queryId };
  }

  public async getAdjustmentTask(
    taskId: string,
  ): Promise<TrackedAdjustmentResult | null> {
    return this.adjustmentBackgroundTracker.getAdjustmentResult(taskId);
  }

  public async getAdjustmentTaskById(
    id: number,
  ): Promise<TrackedAdjustmentResult | null> {
    return this.adjustmentBackgroundTracker.getAdjustmentResultById(id);
  }

  /**
   * Get the thread response of a thread for asking
   * @param threadId
   * @returns Promise<ThreadResponse[]>
   */
  private async getAskingHistory(
    threadId: number,
    excludeThreadResponseId?: number,
  ): Promise<ThreadResponse[]> {
    if (!threadId) {
      return [];
    }
    const responses =
      await this.threadResponseRepository.getResponsesWithThread(threadId, 10);
    const askingTaskIds = Array.from(
      new Set(
        responses
          .map((response) => Number(response.askingTaskId || 0))
          .filter(Boolean),
      ),
    );
    const taskRecords = await Promise.all(
      askingTaskIds.map((id) => this.askingTaskRepository.findOneBy({ id })),
    );
    const taskDetailsById = new Map(
      taskRecords.filter(Boolean).map((task) => [Number(task.id), task.detail]),
    );
    const responsesWithTaskDetails = mergeAskTaskDetailsIntoHistoryResponses(
      responses,
      taskDetailsById,
    );

    // Ordinary Ask reuses Ask+ style conversational memory, but only from
    // completed turns with visible output. Pending shells contain only the
    // new user question and must not be treated as previous context.
    return filterAskHistoryResponses(responsesWithTaskDetails, {
      excludeThreadResponseId,
    });
  }

  private async getQuickAskLiteHistory(
    threadId: number,
    excludeThreadResponseId?: number,
  ): Promise<
    Array<{
      question: string;
      sql?: string | null;
      answer?: string | null;
      status?: string | null;
    }>
  > {
    if (!threadId) return [];
    let responses = await this.threadResponseRepository.getResponsesWithThread(
      threadId,
      6,
    );
    if (excludeThreadResponseId) {
      responses = responses.filter(
        (response) => response.id !== excludeThreadResponseId,
      );
    }
    return responses
      .reverse()
      .map((response) => ({
        question: compactText(response.question),
        sql: response.sql || null,
        answer: compactText(response.answerDetail?.content),
        status: compactText(
          response.answerDetail?.status || response.breakdownDetail?.status,
        ),
      }))
      .filter((response) => response.question);
  }

  private async getQuickAskBusinessTerms(projectId: number): Promise<string[]> {
    try {
      const instructions = await this.knex('instruction')
        .where({ project_id: projectId })
        .select('instruction', 'questions');
      return instructions
        .flatMap((item) => [
          compactText(item.instruction),
          ...parseStringArray(item.questions),
        ])
        .filter(Boolean)
        .slice(0, 40);
    } catch (error) {
      logger.warn(
        `Failed to read quick ask business terms, continuing without them: ${String(
          error,
        )}`,
      );
      return [];
    }
  }

  private getThreadRecommendationQuestionsConfig(project: Project) {
    return {
      maxCategories: config.threadRecommendationQuestionMaxCategories,
      maxQuestions: config.threadRecommendationQuestionsMaxQuestions,
      configuration: {
        language: resolveAskOneLanguage(project.language),
      },
    };
  }
}
