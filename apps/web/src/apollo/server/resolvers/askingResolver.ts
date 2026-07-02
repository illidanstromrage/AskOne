import {
  WrenAIError,
  AskResultStatus,
  AskResultType,
  RecommendationQuestionStatus,
  ChartAdjustmentOption,
  AskFeedbackStatus,
} from '@server/models/adaptor';
import { Thread } from '../repositories/threadRepository';
import {
  DetailStep,
  ThreadResponse,
} from '../repositories/threadResponseRepository';
import { reduce } from 'lodash';
import { IContext } from '../types';
import { getLogger } from '@server/utils';
import { safeFormatSQL } from '@server/utils/sqlFormat';
import {
  AskingDetailTaskInput,
  constructCteSql,
  ThreadRecommendQuestionResult,
} from '../services/askingService';
import {
  SuggestedQuestion,
  SampleDatasetName,
  getSampleAskQuestions,
} from '../data';
import { TelemetryEvent, WrenService } from '../telemetry/telemetry';
import { TrackedAskingResult } from '../services';
import {
  assertCurrentFunctionalModuleAccess,
  assertCurrentThreadAccess,
  getProjectConfig,
} from '@/lib/authorization';
import { assertAskTaskReadyForThreadResponse } from '@/server/askTaskReadiness';
import { getRequestContext } from '@/lib/requestContext';
import { recordAuditEvent } from '@/lib/audit';
import { appendAskExecutionAction } from '@/server/askExecution';
import { components } from '@/common';
import { resolveAskOneLanguage } from '@/server/askLanguage';
import { getQuickAskSelectedModelFromMode } from '@/utils/quickAskContext';

const logger = getLogger('AskingResolver');
logger.level = 'debug';

const resolveProjectLlmProfile = async (project: { id: number } & any) => {
  const projectConfig: any = await getProjectConfig(project.id).catch(
    () => ({}),
  );
  return projectConfig.llmProfile || project.llmProfile || 'default_generation';
};

export interface SuggestedQuestionResponse {
  questions: SuggestedQuestion[];
}

export interface Task {
  id: string;
  askingTask?: AskingTask | null;
}

export interface AdjustmentTask {
  queryId: string;
  status: AskFeedbackStatus;
  error: WrenAIError | null;
  sql: string;
  traceId: string;
  invalidSql?: string;
}

export interface AskingTask {
  type: AskResultType | null;
  status: AskResultStatus;
  isImmediateAnswer?: boolean;
  candidates: Array<{
    sql: string;
  }>;
  error: WrenAIError | null;
  rephrasedQuestion?: string;
  intentReasoning?: string;
  sqlGenerationReasoning?: string;
  retrievedTables?: string[];
  invalidSql?: string;
  traceId?: string;
  queryId?: string;
  askNative?: any;
}

// DetailedThread is a type that represents a detailed thread, which is a thread with responses.
export interface DetailedThread {
  id: number; // ID
  sql: string; // SQL
  responses: ThreadResponse[];
}

export interface RecommendedQuestionsTask {
  questions: {
    question: string;
    category: string;
    sql: string;
  }[];
  status: RecommendationQuestionStatus;
  error: WrenAIError | null;
}

export class AskingResolver {
  constructor() {
    this.createAskingTask = this.createAskingTask.bind(this);
    this.cancelAskingTask = this.cancelAskingTask.bind(this);
    this.rerunAskingTask = this.rerunAskingTask.bind(this);
    this.getAskingTask = this.getAskingTask.bind(this);
    this.createThread = this.createThread.bind(this);
    this.getThread = this.getThread.bind(this);
    this.updateThread = this.updateThread.bind(this);
    this.deleteThread = this.deleteThread.bind(this);
    this.listThreads = this.listThreads.bind(this);
    this.createThreadResponse = this.createThreadResponse.bind(this);
    this.updateThreadResponse = this.updateThreadResponse.bind(this);
    this.getResponse = this.getResponse.bind(this);
    this.previewData = this.previewData.bind(this);
    this.previewBreakdownData = this.previewBreakdownData.bind(this);
    this.getSuggestedQuestions = this.getSuggestedQuestions.bind(this);
    this.createInstantRecommendedQuestions =
      this.createInstantRecommendedQuestions.bind(this);
    this.getInstantRecommendedQuestions =
      this.getInstantRecommendedQuestions.bind(this);
    this.generateThreadRecommendationQuestions =
      this.generateThreadRecommendationQuestions.bind(this);
    this.generateProjectRecommendationQuestions =
      this.generateProjectRecommendationQuestions.bind(this);

    this.getThreadRecommendationQuestions =
      this.getThreadRecommendationQuestions.bind(this);
    this.generateThreadResponseBreakdown =
      this.generateThreadResponseBreakdown.bind(this);
    this.generateThreadResponseAnswer =
      this.generateThreadResponseAnswer.bind(this);
    this.generateThreadResponseChart =
      this.generateThreadResponseChart.bind(this);
    this.adjustThreadResponseChart = this.adjustThreadResponseChart.bind(this);
    this.transformAskingTask = this.transformAskingTask.bind(this);

    this.adjustThreadResponse = this.adjustThreadResponse.bind(this);
    this.cancelAdjustThreadResponseAnswer =
      this.cancelAdjustThreadResponseAnswer.bind(this);
    this.rerunAdjustThreadResponseAnswer =
      this.rerunAdjustThreadResponseAnswer.bind(this);
    this.getAdjustmentTask = this.getAdjustmentTask.bind(this);
  }

  public async generateProjectRecommendationQuestions(
    _root: any,
    _args: any,
    ctx: IContext,
  ): Promise<boolean> {
    await ctx.projectService.generateProjectRecommendationQuestions();
    return true;
  }

  public async generateThreadRecommendationQuestions(
    _root: any,
    args: { threadId: number },
    ctx: IContext,
  ): Promise<boolean> {
    const { threadId } = args;
    const askingService = ctx.askingService;
    await askingService.generateThreadRecommendationQuestions(threadId);
    return true;
  }

  public async getThreadRecommendationQuestions(
    _root: any,
    args: { threadId: number },
    ctx: IContext,
  ): Promise<ThreadRecommendQuestionResult> {
    const { threadId } = args;
    const askingService = ctx.askingService;
    return askingService.getThreadRecommendationQuestions(threadId);
  }

  public async getSuggestedQuestions(
    _root: any,
    _args: any,
    ctx: IContext,
  ): Promise<SuggestedQuestionResponse> {
    await assertCurrentFunctionalModuleAccess('ask');
    const project = await ctx.projectService.getCurrentProject();
    const { sampleDataset } = project;
    if (!sampleDataset) {
      return { questions: [] };
    }
    const questions = getSampleAskQuestions(sampleDataset as SampleDatasetName);
    return { questions };
  }

  public async createAskingTask(
    _root: any,
    args: { data: { question: string; threadId?: number; mode?: string } },
    ctx: IContext,
  ): Promise<Task> {
    await assertCurrentFunctionalModuleAccess('ask');
    const { question, threadId, mode } = args.data;
    const project = await ctx.projectService.getCurrentProject();
    const llmProfile = await resolveProjectLlmProfile(project);

    const askingService = ctx.askingService;
    const data = { question };
    const task = await askingService.createAskingTask(data, {
      threadId,
      language: resolveAskOneLanguage(project.language),
      llmProfile,
      quickAskSelectedModel: getQuickAskSelectedModelFromMode(mode),
    });
    ctx.telemetry.sendEvent(TelemetryEvent.HOME_ASK_CANDIDATE, {
      question,
      taskId: task.id,
    });
    try {
      const askingTask = await askingService.getAskingTask(task.id);
      if (!askingTask) return task;
      return {
        ...task,
        askingTask: await this.transformAskingTask(askingTask, ctx, {
          isImmediateAnswer: askingTask.status === AskResultStatus.FINISHED,
        }),
      };
    } catch (error) {
      logger.debug(`Unable to attach asking task to create response: ${error}`);
      return task;
    }
  }

  public async cancelAskingTask(
    _root: any,
    args: { taskId: string },
    ctx: IContext,
  ): Promise<boolean> {
    const { taskId } = args;
    const askingService = ctx.askingService;
    await askingService.cancelAskingTask(taskId);
    return true;
  }

  public async getAskingTask(
    _root: any,
    args: { taskId: string },
    ctx: IContext,
  ): Promise<AskingTask> {
    const { taskId } = args;
    const askingService = ctx.askingService;
    const askResult = await askingService.getAskingTask(taskId);

    if (!askResult) {
      return null;
    }

    // telemetry
    const eventName = TelemetryEvent.HOME_ASK_CANDIDATE;
    if (askResult.status === AskResultStatus.FINISHED) {
      ctx.telemetry.sendEvent(eventName, {
        taskId,
        status: askResult.status,
        candidates: askResult.response,
      });
    }
    if (askResult.status === AskResultStatus.FAILED) {
      ctx.telemetry.sendEvent(
        eventName,
        {
          taskId,
          status: askResult.status,
          error: askResult.error,
        },
        WrenService.AI,
        false,
      );
    }

    return this.transformAskingTask(askResult, ctx);
  }

  public async createThread(
    _root: any,
    args: {
      data: {
        question?: string;
        taskId?: string;
        answer?: string;
        mode?: string;
        // if we use recommendation questions, sql will be provided
        sql?: string;
      };
    },
    ctx: IContext,
  ): Promise<Thread> {
    await assertCurrentFunctionalModuleAccess('ask');
    const { data } = args;

    const askingService = ctx.askingService;

    // if taskId is provided, use the result from the asking task
    // otherwise, use the input data
    let threadInput: AskingDetailTaskInput;
    if (data.taskId) {
      const askingTask = await askingService.getAskingTask(data.taskId);
      if (!askingTask) {
        throw new Error(`Asking task ${data.taskId} not found`);
      }
      assertAskTaskReadyForThreadResponse(askingTask);

      threadInput = {
        question: data.question || askingTask.question,
        trackedAskingResult: askingTask,
      };
    } else {
      // when we use recommendation questions, there's no task to track
      threadInput = data;
    }

    const eventName = TelemetryEvent.HOME_CREATE_THREAD;
    try {
      const thread = await askingService.createThread(threadInput);
      ctx.telemetry.sendEvent(eventName, {});
      return thread;
    } catch (err: any) {
      ctx.telemetry.sendEvent(
        eventName,
        { error: err.message },
        err.extensions?.service,
        false,
      );
      throw err;
    }
    // telemetry
  }

  public async getThread(
    _root: any,
    args: { threadId: number },
    ctx: IContext,
  ): Promise<DetailedThread> {
    const { threadId } = args;

    const askingService = ctx.askingService;
    const threadData = await ctx.threadRepository.findOneBy({ id: threadId });
    if (!threadData) {
      throw new Error(`Thread ${threadId} not found`);
    }
    await assertCurrentThreadAccess(threadData);
    const responses = await askingService.getResponsesWithThread(threadId);
    // reduce responses to group by thread id
    const thread = reduce(
      responses,
      (acc, response) => {
        if (!acc.id) {
          acc.id = response.threadId;
          acc.summary = threadData?.summary || '';
          acc.sql = response.sql;
          acc.responses = [];
        }

        acc.responses.push({
          id: response.id,
          viewId: response.viewId,
          threadId: response.threadId,
          question: response.question,
          sql: response.sql,
          askingTaskId: response.askingTaskId,
          breakdownDetail: response.breakdownDetail,
          answerDetail: response.answerDetail,
          chartDetail: response.chartDetail,
          adjustment: response.adjustment,
        });

        return acc;
      },
      {} as any,
    );

    return thread;
  }

  public async updateThread(
    _root: any,
    args: { where: { id: number }; data: { summary: string } },
    ctx: IContext,
  ): Promise<Thread> {
    const { where, data } = args;

    const askingService = ctx.askingService;
    const threadData = await ctx.threadRepository.findOneBy({ id: where.id });
    if (!threadData) {
      throw new Error(`Thread ${where.id} not found`);
    }
    await assertCurrentThreadAccess(threadData);
    const eventName = TelemetryEvent.HOME_UPDATE_THREAD_SUMMARY;
    const newSummary = data.summary;
    try {
      const thread = await askingService.updateThread(where.id, data);
      // telemetry
      ctx.telemetry.sendEvent(eventName, {
        new_summary: newSummary,
      });
      return thread;
    } catch (err: any) {
      ctx.telemetry.sendEvent(
        eventName,
        {
          new_summary: newSummary,
        },
        err.extensions?.service,
        false,
      );
      throw err;
    }
  }

  public async deleteThread(
    _root: any,
    args: { where: { id: number } },
    ctx: IContext,
  ): Promise<boolean> {
    const { where } = args;

    const askingService = ctx.askingService;
    const threadData = await ctx.threadRepository.findOneBy({ id: where.id });
    if (!threadData) {
      throw new Error(`Thread ${where.id} not found`);
    }
    await assertCurrentThreadAccess(threadData);
    await askingService.deleteThread(where.id);
    return true;
  }

  public async listThreads(
    _root: any,
    _args: any,
    ctx: IContext,
  ): Promise<Thread[]> {
    const threads = await ctx.askingService.listThreads();
    return threads;
  }

  public async createThreadResponse(
    _root: any,
    args: {
      threadId: number;
      data: {
        question?: string;
        taskId?: string;
        // if we use recommendation questions, sql will be provided
        sql?: string;
      };
    },
    ctx: IContext,
  ): Promise<ThreadResponse> {
    await assertCurrentFunctionalModuleAccess('ask');
    const { threadId, data } = args;

    const askingService = ctx.askingService;
    const threadData = await ctx.threadRepository.findOneBy({ id: threadId });
    if (!threadData) {
      throw new Error(`Thread ${threadId} not found`);
    }
    await assertCurrentThreadAccess(threadData);
    const eventName = TelemetryEvent.HOME_ASK_FOLLOWUP_QUESTION;

    // if taskId is provided, use the result from the asking task
    // otherwise, use the input data
    let threadResponseInput: AskingDetailTaskInput;
    if (data.taskId) {
      const askingTask = await askingService.getAskingTask(data.taskId);
      if (!askingTask) {
        throw new Error(`Asking task ${data.taskId} not found`);
      }
      assertAskTaskReadyForThreadResponse(askingTask);

      threadResponseInput = {
        question: data.question || askingTask.question,
        trackedAskingResult: askingTask,
      };
    } else {
      // when we use recommendation questions, there's no task to track
      threadResponseInput = data;
    }

    try {
      const response = await askingService.createThreadResponse(
        threadResponseInput,
        threadId,
      );
      ctx.telemetry.sendEvent(eventName, { data });
      return response;
    } catch (err: any) {
      ctx.telemetry.sendEvent(
        eventName,
        { data, error: err.message },
        err.extensions?.service,
        false,
      );
      throw err;
    }
  }

  public async updateThreadResponse(
    _root: any,
    args: { where: { id: number }; data: { sql: string } },
    ctx: IContext,
  ): Promise<ThreadResponse> {
    const { where, data } = args;
    const askingService = ctx.askingService;
    const project = await ctx.projectService.getCurrentProject();
    await this.assertThreadResponseAccess(where.id, ctx);
    const requestContext = getRequestContext();
    try {
      const response = await askingService.updateThreadResponse(where.id, data);
      await appendAskExecutionAction(components.knex, {
        sourceType: 'thread_response',
        sourceId: String(where.id),
        projectId: project.id,
        action: 'adjust_sql',
        status: 'success',
        actorId: requestContext.userId,
        actorEmail: requestContext.email,
        resourceType: 'thread_response',
        resourceId: response.id,
        metadata: {
          source: 'update_thread_response',
          sqlLength: data.sql?.length,
        },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: requestContext.email,
        projectId: project.id,
        status: 'success',
        action: 'adjust_sql',
        resourceType: 'thread_response',
        resourceId: response.id,
        metadata: {
          source: 'update_thread_response',
          roles: requestContext.roles,
        },
      });
      return response;
    } catch (error: any) {
      await appendAskExecutionAction(components.knex, {
        sourceType: 'thread_response',
        sourceId: String(where.id),
        projectId: project.id,
        action: 'adjust_sql',
        status: 'failed',
        actorId: requestContext.userId,
        actorEmail: requestContext.email,
        resourceType: 'thread_response',
        resourceId: where.id,
        metadata: {
          source: 'update_thread_response',
          error: error?.message || String(error),
        },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: requestContext.email,
        projectId: project.id,
        status: 'failed',
        action: 'adjust_sql',
        resourceType: 'thread_response',
        resourceId: where.id,
        metadata: {
          source: 'update_thread_response',
          error: error?.message || String(error),
          roles: requestContext.roles,
        },
      });
      throw error;
    }
  }

  public async rerunAskingTask(
    _root: any,
    args: { responseId: number },
    ctx: IContext,
  ): Promise<Task> {
    const { responseId } = args;
    const askingService = ctx.askingService;
    const project = await ctx.projectService.getCurrentProject();
    const llmProfile = await resolveProjectLlmProfile(project);
    await this.assertThreadResponseAccess(responseId, ctx);

    const task = await askingService.rerunAskingTask(responseId, {
      language: resolveAskOneLanguage(project.language),
      llmProfile,
    });
    ctx.telemetry.sendEvent(TelemetryEvent.HOME_RERUN_ASKING_TASK, {
      responseId,
    });
    return task;
  }

  public async adjustThreadResponse(
    _root: any,
    args: {
      responseId: number;
      data: {
        tables?: string[];
        sqlGenerationReasoning?: string;
        sql?: string;
      };
    },
    ctx: IContext,
  ): Promise<ThreadResponse> {
    const { responseId, data } = args;
    const askingService = ctx.askingService;
    const project = await ctx.projectService.getCurrentProject();
    const llmProfile = await resolveProjectLlmProfile(project);
    await this.assertThreadResponseAccess(responseId, ctx);

    if (data.sql) {
      try {
        const response = await askingService.adjustThreadResponseWithSQL(
          responseId,
          {
            sql: data.sql,
          },
        );
        const requestContext = getRequestContext();
        await appendAskExecutionAction(components.knex, {
          sourceType: 'thread_response',
          sourceId: String(responseId),
          projectId: project.id,
          action: 'adjust_sql',
          status: 'success',
          actorId: requestContext.userId,
          actorEmail: requestContext.email,
          resourceType: 'thread_response',
          resourceId: response.id,
          metadata: {
            originalThreadResponseId: responseId,
            adjustedThreadResponseId: response.id,
          },
        });
        await recordAuditEvent({
          eventType: 'ask_action',
          actorId: requestContext.email,
          projectId: project.id,
          status: 'success',
          action: 'adjust_sql',
          resourceType: 'thread_response',
          resourceId: response.id,
          metadata: {
            originalThreadResponseId: responseId,
            roles: requestContext.roles,
          },
        });
        ctx.telemetry.sendEvent(
          TelemetryEvent.HOME_ADJUST_THREAD_RESPONSE_WITH_SQL,
          {
            sql: data.sql,
            responseId,
          },
        );
        return response;
      } catch (error: any) {
        const requestContext = getRequestContext();
        await appendAskExecutionAction(components.knex, {
          sourceType: 'thread_response',
          sourceId: String(responseId),
          projectId: project.id,
          action: 'adjust_sql',
          status: 'failed',
          actorId: requestContext.userId,
          actorEmail: requestContext.email,
          resourceType: 'thread_response',
          resourceId: responseId,
          metadata: { error: error?.message || String(error) },
        });
        await recordAuditEvent({
          eventType: 'ask_action',
          actorId: requestContext.email,
          projectId: project.id,
          status: 'failed',
          action: 'adjust_sql',
          resourceType: 'thread_response',
          resourceId: responseId,
          metadata: {
            error: error?.message || String(error),
            roles: requestContext.roles,
          },
        });
        throw error;
      }
    }

    return askingService.adjustThreadResponseAnswer(
      responseId,
      {
        projectId: project.id,
        tables: data.tables,
        sqlGenerationReasoning: data.sqlGenerationReasoning,
        llmProfile,
      },
      {
        language: resolveAskOneLanguage(project.language),
        llmProfile,
      },
    );
  }

  public async cancelAdjustThreadResponseAnswer(
    _root: any,
    args: { taskId: string },
    ctx: IContext,
  ): Promise<boolean> {
    const { taskId } = args;
    const askingService = ctx.askingService;
    await askingService.cancelAdjustThreadResponseAnswer(taskId);
    return true;
  }

  public async rerunAdjustThreadResponseAnswer(
    _root: any,
    args: { responseId: number },
    ctx: IContext,
  ): Promise<boolean> {
    const { responseId } = args;
    const askingService = ctx.askingService;
    const project = await ctx.projectService.getCurrentProject();
    const llmProfile = await resolveProjectLlmProfile(project);
    await this.assertThreadResponseAccess(responseId, ctx);
    await askingService.rerunAdjustThreadResponseAnswer(
      responseId,
      project.id,
      {
        language: resolveAskOneLanguage(project.language),
        llmProfile,
      },
    );
    return true;
  }

  public async getAdjustmentTask(
    _root: any,
    args: { taskId: string },
    ctx: IContext,
  ): Promise<AdjustmentTask> {
    const { taskId } = args;
    const askingService = ctx.askingService;
    const adjustmentTask = await askingService.getAdjustmentTask(taskId);
    return {
      queryId: adjustmentTask?.queryId,
      status: adjustmentTask?.status,
      error: adjustmentTask?.error,
      sql: adjustmentTask?.response?.[0]?.sql,
      traceId: adjustmentTask?.traceId,
      invalidSql: adjustmentTask?.invalidSql
        ? safeFormatSQL(adjustmentTask.invalidSql)
        : null,
    };
  }

  public async generateThreadResponseBreakdown(
    _root: any,
    args: { responseId: number },
    ctx: IContext,
  ): Promise<ThreadResponse> {
    const project = await ctx.projectService.getCurrentProject();
    const { responseId } = args;
    const askingService = ctx.askingService;
    await this.assertThreadResponseAccess(responseId, ctx);
    const breakdownDetail = await askingService.generateThreadResponseBreakdown(
      responseId,
      { language: resolveAskOneLanguage(project.language) },
    );
    return breakdownDetail;
  }

  public async generateThreadResponseAnswer(
    _root: any,
    args: { responseId: number },
    ctx: IContext,
  ): Promise<ThreadResponse> {
    const project = await ctx.projectService.getCurrentProject();
    const llmProfile = await resolveProjectLlmProfile(project);
    const { responseId } = args;
    const askingService = ctx.askingService;
    await this.assertThreadResponseAccess(responseId, ctx);
    return askingService.generateThreadResponseAnswer(responseId, {
      language: resolveAskOneLanguage(project.language),
      llmProfile,
    });
  }

  public async generateThreadResponseChart(
    _root: any,
    args: { responseId: number },
    ctx: IContext,
  ): Promise<ThreadResponse> {
    const project = await ctx.projectService.getCurrentProject();
    const llmProfile = await resolveProjectLlmProfile(project);
    const { responseId } = args;
    const askingService = ctx.askingService;
    await this.assertThreadResponseAccess(responseId, ctx);
    const requestContext = getRequestContext();
    try {
      const response = await askingService.generateThreadResponseChart(
        responseId,
        {
          language: resolveAskOneLanguage(project.language),
          llmProfile,
        },
      );
      await appendAskExecutionAction(components.knex, {
        sourceType: 'thread_response',
        sourceId: String(responseId),
        projectId: project.id,
        action: 'generate_chart',
        status: 'success',
        actorId: requestContext.userId,
        actorEmail: requestContext.email,
        resourceType: 'thread_response',
        resourceId: response.id,
        metadata: {
          chartStatus: response.chartDetail?.status,
          queryId: response.chartDetail?.queryId,
        },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: requestContext.email,
        projectId: project.id,
        status: 'success',
        action: 'generate_chart',
        resourceType: 'thread_response',
        resourceId: response.id,
        metadata: {
          chartStatus: response.chartDetail?.status,
          roles: requestContext.roles,
        },
      });
      return response;
    } catch (error: any) {
      await appendAskExecutionAction(components.knex, {
        sourceType: 'thread_response',
        sourceId: String(responseId),
        projectId: project.id,
        action: 'generate_chart',
        status: 'failed',
        actorId: requestContext.userId,
        actorEmail: requestContext.email,
        resourceType: 'thread_response',
        resourceId: responseId,
        metadata: { error: error?.message || String(error) },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: requestContext.email,
        projectId: project.id,
        status: 'failed',
        action: 'generate_chart',
        resourceType: 'thread_response',
        resourceId: responseId,
        metadata: {
          error: error?.message || String(error),
          roles: requestContext.roles,
        },
      });
      throw error;
    }
  }

  public async adjustThreadResponseChart(
    _root: any,
    args: { responseId: number; data: ChartAdjustmentOption },
    ctx: IContext,
  ): Promise<ThreadResponse> {
    const project = await ctx.projectService.getCurrentProject();
    const llmProfile = await resolveProjectLlmProfile(project);
    const { responseId, data } = args;
    const askingService = ctx.askingService;
    await this.assertThreadResponseAccess(responseId, ctx);
    try {
      const response = await askingService.adjustThreadResponseChart(
        responseId,
        data,
        {
          language: resolveAskOneLanguage(project.language),
          llmProfile,
        },
      );
      const requestContext = getRequestContext();
      await appendAskExecutionAction(components.knex, {
        sourceType: 'thread_response',
        sourceId: String(responseId),
        projectId: project.id,
        action: 'adjust_chart',
        status: 'success',
        actorId: requestContext.userId,
        actorEmail: requestContext.email,
        resourceType: 'thread_response',
        resourceId: response.id,
        metadata: {
          chartType: data.chartType,
          xAxis: data.xAxis,
          yAxis: data.yAxis,
          color: data.color,
        },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: requestContext.email,
        projectId: project.id,
        status: 'success',
        action: 'adjust_chart',
        resourceType: 'thread_response',
        resourceId: response.id,
        metadata: {
          chartType: data.chartType,
          roles: requestContext.roles,
        },
      });
      return response;
    } catch (error: any) {
      const requestContext = getRequestContext();
      await appendAskExecutionAction(components.knex, {
        sourceType: 'thread_response',
        sourceId: String(responseId),
        projectId: project.id,
        action: 'adjust_chart',
        status: 'failed',
        actorId: requestContext.userId,
        actorEmail: requestContext.email,
        resourceType: 'thread_response',
        resourceId: responseId,
        metadata: { error: error?.message || String(error) },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: requestContext.email,
        projectId: project.id,
        status: 'failed',
        action: 'adjust_chart',
        resourceType: 'thread_response',
        resourceId: responseId,
        metadata: {
          error: error?.message || String(error),
          roles: requestContext.roles,
        },
      });
      throw error;
    }
  }

  public async getResponse(
    _root: any,
    args: { responseId: number },
    ctx: IContext,
  ): Promise<ThreadResponse> {
    const { responseId } = args;
    const askingService = ctx.askingService;
    await this.assertThreadResponseAccess(responseId, ctx);
    const response = await askingService.getResponse(responseId);

    return response;
  }

  public async previewData(
    _root: any,
    args: { where: { responseId: number; stepIndex?: number; limit?: number } },
    ctx: IContext,
  ): Promise<any> {
    await assertCurrentFunctionalModuleAccess('ask');
    const { responseId, limit } = args.where;
    const askingService = ctx.askingService;
    await this.assertThreadResponseAccess(responseId, ctx);
    const data = await askingService.previewData(responseId, limit);
    return data;
  }

  public async previewBreakdownData(
    _root: any,
    args: { where: { responseId: number; stepIndex?: number; limit?: number } },
    ctx: IContext,
  ): Promise<any> {
    await assertCurrentFunctionalModuleAccess('ask');
    const { responseId, stepIndex, limit } = args.where;
    const askingService = ctx.askingService;
    await this.assertThreadResponseAccess(responseId, ctx);
    const data = await askingService.previewBreakdownData(
      responseId,
      stepIndex,
      limit,
    );
    return data;
  }

  public async createInstantRecommendedQuestions(
    _root: any,
    args: { data: { previousQuestions?: string[] } },
    ctx: IContext,
  ): Promise<Task> {
    const { data } = args;
    const askingService = ctx.askingService;
    return askingService.createInstantRecommendedQuestions(data);
  }

  public async getInstantRecommendedQuestions(
    _root: any,
    args: { taskId: string },
    ctx: IContext,
  ): Promise<RecommendedQuestionsTask> {
    const { taskId } = args;
    const askingService = ctx.askingService;
    const result = await askingService.getInstantRecommendedQuestions(taskId);
    return {
      questions: result.response?.questions || [],
      status: result.status,
      error: result.error,
    };
  }

  /**
   * Nested resolvers
   */
  public getThreadResponseNestedResolver = () => ({
    view: async (parent: ThreadResponse, _args: any, ctx: IContext) => {
      const viewId = parent.viewId;
      if (!viewId) return null;
      const view = await ctx.viewRepository.findOneBy({ id: viewId });
      const displayName = view.properties
        ? JSON.parse(view.properties)?.displayName
        : view.name;
      return { ...view, displayName };
    },
    answerDetail: (parent: ThreadResponse, _args: any, _ctx: IContext) => {
      if (!parent?.answerDetail) return null;

      const { content, ...rest } = parent.answerDetail;

      if (!content) return parent.answerDetail;

      const formattedContent = content
        // replace the \\n to \n
        .replace(/\\n/g, '\n')
        // replace the \\\" to \",
        .replace(/\\"/g, '"');

      return {
        ...rest,
        content: formattedContent,
      };
    },
    sql: (parent: ThreadResponse, _args: any, _ctx: IContext) => {
      if (parent.breakdownDetail && parent.breakdownDetail.steps) {
        // construct sql from breakdownDetail
        return safeFormatSQL(constructCteSql(parent.breakdownDetail.steps));
      }
      return parent.sql ? safeFormatSQL(parent.sql) : null;
    },
    askingTask: async (parent: ThreadResponse, _args: any, ctx: IContext) => {
      if (parent.adjustment) {
        return null;
      }
      const askingService = ctx.askingService;
      const askingTask = await askingService.getAskingTaskById(
        parent.askingTaskId,
      );
      if (!askingTask) return null;
      return this.transformAskingTask(askingTask, ctx);
    },
    adjustmentTask: async (
      parent: ThreadResponse,
      _args: any,
      ctx: IContext,
    ): Promise<AdjustmentTask> => {
      if (!parent.adjustment) {
        return null;
      }
      const askingService = ctx.askingService;
      const adjustmentTask = await askingService.getAdjustmentTaskById(
        parent.askingTaskId,
      );
      if (!adjustmentTask) return null;
      return {
        queryId: adjustmentTask?.queryId,
        status: adjustmentTask?.status,
        error: adjustmentTask?.error,
        sql: adjustmentTask?.response?.[0]?.sql,
        traceId: adjustmentTask?.traceId,
        invalidSql: adjustmentTask?.invalidSql
          ? safeFormatSQL(adjustmentTask.invalidSql)
          : null,
      };
    },
  });

  public getDetailStepNestedResolver = () => ({
    sql: (parent: DetailStep, _args: any, _ctx: IContext) => {
      return safeFormatSQL(parent.sql);
    },
  });

  public getResultCandidateNestedResolver = () => ({
    sql: (parent: any, _args: any, _ctx: IContext) => {
      return safeFormatSQL(parent.sql);
    },
    view: async (parent: any, _args: any, ctx: IContext) => {
      const viewId = parent.view?.id;
      if (!viewId) return parent.view;
      const view = await ctx.viewRepository.findOneBy({ id: viewId });

      const displayName = view.properties
        ? JSON.parse(view.properties).displayName
        : view.name;
      return {
        ...parent.view,
        displayName,
      };
    },
  });

  private async transformAskingTask(
    askingTask: TrackedAskingResult,
    ctx: IContext,
    options?: { isImmediateAnswer?: boolean },
  ): Promise<AskingTask> {
    // construct candidates from response
    const candidates = await Promise.all(
      (askingTask.response || []).map(async (response) => {
        const view = response.viewId
          ? await ctx.viewRepository.findOneBy({ id: response.viewId })
          : null;
        const sqlPair = response.sqlpairId
          ? await ctx.sqlPairRepository.findOneBy({ id: response.sqlpairId })
          : null;
        return {
          type: response.type,
          sql: response.sql,
          view,
          sqlPair,
        };
      }),
    );

    // When the task got cancelled, the type is not set
    // we set it to TEXT_TO_SQL as default
    const type =
      askingTask?.status === AskResultStatus.STOPPED && !askingTask.type
        ? AskResultType.TEXT_TO_SQL
        : askingTask.type;
    return {
      type,
      status: askingTask.status,
      isImmediateAnswer: Boolean(
        askingTask.isImmediateAnswer || options?.isImmediateAnswer,
      ),
      error: askingTask.error,
      candidates,
      queryId: askingTask.queryId,
      rephrasedQuestion: askingTask.rephrasedQuestion,
      intentReasoning: askingTask.intentReasoning,
      sqlGenerationReasoning: askingTask.sqlGenerationReasoning,
      retrievedTables: askingTask.retrievedTables,
      invalidSql: askingTask.invalidSql
        ? safeFormatSQL(askingTask.invalidSql)
        : null,
      traceId: askingTask.traceId,
      askNative: askingTask.askNative,
    };
  }

  private async assertThreadResponseAccess(responseId: number, ctx: IContext) {
    const response = await ctx.threadResponseRepository.findOneBy({
      id: responseId,
    });
    if (!response) {
      throw new Error(`Thread response ${responseId} not found`);
    }

    const thread = await ctx.threadRepository.findOneBy({
      id: response.threadId,
    });
    if (!thread) {
      throw new Error(`Thread ${response.threadId} not found`);
    }
    await assertCurrentThreadAccess(thread);
  }
}
