import { getLogger } from '@server/utils';
import {
  AskResult,
  AskResultType,
  AskResultStatus,
  AskInput,
} from '@server/models/adaptor';
import {
  AskingTask,
  IAskingTaskRepository,
  IThreadResponseRepository,
  IViewRepository,
} from '@server/repositories';
import { IWrenAIAdaptor } from '../adaptors';
import * as Errors from '@server/utils/error';
import { buildSqlChangePatch } from '@/server/askResponseState';

const logger = getLogger('AskingTaskTracker');
logger.level = 'debug';

const compactText = (value: any) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim();

const buildFinalizedGeneralAnswerDetail = (result?: AskResult | null) => {
  if (
    result?.type !== AskResultType.GENERAL ||
    result?.status !== AskResultStatus.FINISHED
  ) {
    return null;
  }
  const hasSqlCandidate = (result.response || []).some((candidate: any) =>
    compactText(candidate?.sql),
  );
  if (hasSqlCandidate) return null;
  const answer = compactText(
    (result as any)?.askNative?.artifacts?.answer ||
      result.sqlGenerationReasoning ||
      result.intentReasoning,
  );
  if (!answer) return null;
  return {
    status: AskResultStatus.FINISHED,
    content: answer,
    numRowsUsedInLLM: 0,
  };
};

const hasAskNativeRunningProgress = (result?: AskResult | null) => {
  const askNative = (result as any)?.askNative;
  const artifacts = askNative?.artifacts || {};
  return Boolean(
    artifacts.liveActivity ||
      (Array.isArray(artifacts.toolCalls) && artifacts.toolCalls.length) ||
      (Array.isArray(askNative?.toolCalls) && askNative.toolCalls.length),
  );
};

interface TrackedTask {
  queryId: string;
  taskId?: number;
  lastPolled: number;
  question?: string;
  result?: AskResult;
  auditMetadata?: Record<string, any>;
  isFinalized: boolean;
  threadResponseId?: number;
  rerunFromCancelled?: boolean;
  fallbackResult?: AskResult;
}

export type TrackedAskingResult = AskResult & {
  taskId?: number;
  queryId: string;
  question: string;
  askNative?: any;
};

export type CreateAskingTaskInput = AskInput & {
  threadId?: number;
  rerunFromCancelled?: boolean;
  previousTaskId?: number;
  threadResponseId?: number;
  fallbackResult?: AskResult;
  auditMetadata?: Record<string, any>;
};

export const mergeAskResultAuditMetadata = (
  result?: AskResult | null,
  auditMetadata?: Record<string, any>,
): AskResult | undefined => {
  if (!result) return undefined;
  if (!auditMetadata || !Object.keys(auditMetadata).length) return result;
  return {
    ...auditMetadata,
    ...result,
  };
};

export interface IAskingTaskTracker {
  createAskingTask(input: CreateAskingTaskInput): Promise<{ queryId: string }>;
  getAskingResult(queryId: string): Promise<TrackedAskingResult | null>;
  getAskingResultById(id: number): Promise<TrackedAskingResult | null>;
  cancelAskingTask(queryId: string): Promise<void>;
  bindThreadResponse(
    id: number,
    queryId: string,
    threadId: number,
    threadResponseId: number,
  ): Promise<void>;
}

export class AskingTaskTracker implements IAskingTaskTracker {
  private wrenAIAdaptor: IWrenAIAdaptor;
  private askingTaskRepository: IAskingTaskRepository;
  private trackedTasks: Map<string, TrackedTask> = new Map();
  private trackedTasksById: Map<number, TrackedTask> = new Map();
  private pollingInterval: number;
  private memoryRetentionTime: number;
  private pollingIntervalId: NodeJS.Timeout;
  private runningJobs = new Set<string>();
  private threadResponseRepository: IThreadResponseRepository;
  private viewRepository: IViewRepository;

  constructor({
    wrenAIAdaptor,
    askingTaskRepository,
    threadResponseRepository,
    viewRepository,
    pollingInterval = 1000, // 1 second
    memoryRetentionTime = 5 * 60 * 1000, // 5 minutes
  }: {
    wrenAIAdaptor: IWrenAIAdaptor;
    askingTaskRepository: IAskingTaskRepository;
    threadResponseRepository: IThreadResponseRepository;
    viewRepository: IViewRepository;
    pollingInterval?: number;
    memoryRetentionTime?: number;
  }) {
    this.wrenAIAdaptor = wrenAIAdaptor;
    this.askingTaskRepository = askingTaskRepository;
    this.threadResponseRepository = threadResponseRepository;
    this.viewRepository = viewRepository;
    this.pollingInterval = pollingInterval;
    this.memoryRetentionTime = memoryRetentionTime;
    this.startPolling();
  }

  public async createAskingTask(
    input: CreateAskingTaskInput,
  ): Promise<{ queryId: string }> {
    try {
      // validate the input before creating a remote AI task
      if (
        input.rerunFromCancelled &&
        (!input.previousTaskId || !input.threadResponseId)
      ) {
        throw new Error(
          'Previous task id and thread response id are required if rerun from cancelled',
        );
      }

      // Call the AI service to create a task
      const response = await this.wrenAIAdaptor.ask(input);
      const queryId = response.queryId;

      // Start tracking this task
      const task = {
        queryId,
        lastPolled: Date.now(),
        question: input.query,
        auditMetadata: input.auditMetadata,
        isFinalized: false,
        rerunFromCancelled: input.rerunFromCancelled,
        fallbackResult: input.fallbackResult,
      } as TrackedTask;
      this.trackedTasks.set(queryId, task);

      if (input.threadResponseId && !input.rerunFromCancelled) {
        const taskRecord = await this.askingTaskRepository.createOne({
          queryId,
          question: input.query,
          threadId: input.threadId,
          threadResponseId: input.threadResponseId,
          detail: {
            type: null,
            status: AskResultStatus.UNDERSTANDING,
            response: [],
            error: null,
          },
        });
        task.taskId = taskRecord.id;
        task.threadResponseId = input.threadResponseId;
        this.trackedTasksById.set(taskRecord.id, task);
        await this.threadResponseRepository.updateOne(input.threadResponseId, {
          askingTaskId: taskRecord.id,
        });
      }

      // if rerun from cancelled, we update the query id to the previous task
      if (
        input.rerunFromCancelled &&
        input.previousTaskId &&
        input.threadResponseId
      ) {
        // set the thread response id in memory to bind the task to the thread response
        // we don't have to update to database here because the thread response id is already set in database
        task.threadResponseId = input.threadResponseId;

        // update the task id in memory
        this.trackedTasksById.set(input.previousTaskId, task);

        // get the latest result from the AI service
        // we get the latest result first to make it more responsive to client-side
        const result = await this.wrenAIAdaptor.getAskResult(queryId);

        // update the result in memory
        task.result = result;

        // update the query id in database
        await this.askingTaskRepository.updateOne(input.previousTaskId, {
          queryId,
        });
      }

      logger.info(`Created asking task with queryId: ${queryId}`);
      return { queryId };
    } catch (err) {
      logger.error(`Failed to create asking task: ${err}`);
      throw err;
    }
  }

  public async getAskingResult(
    queryId: string,
  ): Promise<TrackedAskingResult | null> {
    // Check if we're tracking this task in memory
    const trackedTask = this.trackedTasks.get(queryId);

    if (trackedTask && trackedTask.result) {
      return {
        ...mergeAskResultAuditMetadata(
          trackedTask.result,
          trackedTask.auditMetadata,
        ),
        queryId,
        question: trackedTask.question,
        taskId: trackedTask.taskId,
      };
    }

    // If not in memory or no result yet, check the database
    return this.getAskingResultFromDB({ queryId });
  }

  public async getAskingResultById(
    id: number,
  ): Promise<TrackedAskingResult | null> {
    const task = this.trackedTasksById.get(id);
    if (task) {
      return this.getAskingResult(task.queryId);
    }

    return this.getAskingResultFromDB({ taskId: id });
  }

  public async cancelAskingTask(queryId: string): Promise<void> {
    await this.wrenAIAdaptor.cancelAsk(queryId);
  }

  public stopPolling(): void {
    if (this.pollingIntervalId) {
      clearInterval(this.pollingIntervalId);
    }
  }

  public async bindThreadResponse(
    id: number,
    queryId: string,
    threadId: number,
    threadResponseId: number,
  ): Promise<void> {
    const task = this.trackedTasks.get(queryId);
    if (!task) {
      const taskRecord = await this.askingTaskRepository.findOneBy({ id });
      if (!taskRecord) {
        throw new Error(`Task ${queryId} not found`);
      }
      await this.askingTaskRepository.updateOne(id, {
        threadId,
        threadResponseId,
      });
      const result = taskRecord.detail as AskResult;
      if (result && this.isTaskFinalized(result.status)) {
        await this.updateThreadResponseWhenTaskFinalized({
          queryId: taskRecord.queryId || queryId,
          taskId: id,
          lastPolled: Date.now(),
          question: taskRecord.question,
          result,
          isFinalized: true,
          threadResponseId,
        });
      }
      return;
    }

    task.threadResponseId = threadResponseId;
    this.trackedTasksById.set(id, task);
    await this.askingTaskRepository.updateOne(id, {
      threadId,
      threadResponseId,
    });

    // check if the task is finalized and has a sql
    if (task.isFinalized) {
      await this.updateThreadResponseWhenTaskFinalized(task);
    }
  }

  private startPolling(): void {
    this.pollingIntervalId = setInterval(() => {
      this.pollTasks();
    }, this.pollingInterval);
  }

  private async pollTasks(): Promise<void> {
    const now = Date.now();
    const tasksToRemove: string[] = [];

    // Create an array of job functions
    const jobs = Array.from(this.trackedTasks.entries()).map(
      ([queryId, task]) =>
        async () => {
          try {
            // Skip if the job is already running
            if (this.runningJobs.has(queryId)) {
              return;
            }

            // Skip finalized tasks that have been in memory too long
            if (
              task.isFinalized &&
              now - task.lastPolled > this.memoryRetentionTime
            ) {
              tasksToRemove.push(queryId);
              return;
            }

            // Skip finalized tasks
            if (task.isFinalized) {
              return;
            }

            // Mark the job as running
            this.runningJobs.add(queryId);

            // Poll for updates
            logger.info(`Polling for updates for task ${queryId}`);
            const result = this.applyFallbackResult(
              await this.wrenAIAdaptor.getAskResult(queryId),
              task.fallbackResult,
            );
            task.lastPolled = now;

            const resultChanged = this.isResultChanged(task.result, result);
            // If the prefetched result is already finalized, still let it flow
            // through the persistence/finalization path below.
            if (!resultChanged && !this.isTaskFinalized(result.status)) {
              this.runningJobs.delete(queryId);
              return;
            }

            // update task in memory if any change
            task.result = result;

            // Most UNDERSTANDING results are empty shells. Ask Native can now
            // carry live Goose progress in this state, which must reach clients.
            if (
              result.status === AskResultStatus.UNDERSTANDING &&
              !hasAskNativeRunningProgress(result)
            ) {
              this.runningJobs.delete(queryId);
              return;
            }

            // if it's identified as GENERAL or MISLEADING_QUER
            // we don't need to update the database and finalize the task
            if (
              result.type === AskResultType.GENERAL ||
              result.type === AskResultType.MISLEADING_QUERY
            ) {
              task.isFinalized = true;
              // if it's rerun from cancelled, we need to update the task result to failed in db
              if (task.rerunFromCancelled) {
                const errorCode =
                  result.type === AskResultType.GENERAL
                    ? Errors.GeneralErrorCodes.IDENTIED_AS_GENERAL
                    : Errors.GeneralErrorCodes.IDENTIED_AS_MISLEADING_QUERY;
                const error = {
                  code: errorCode,
                  message: Errors.errorMessages[errorCode],
                  shortMessage: Errors.shortMessages[errorCode],
                };
                await this.updateTaskInDatabase(
                  { queryId },
                  {
                    ...task,
                    // update the status to failed
                    // and the error message should be "IDENTIED_AS_GENERAL" or "IDENTIED_AS_MISLEADING_QUERY"
                    result: {
                      ...task.result,
                      status: AskResultStatus.FAILED,
                      error,
                    },
                  },
                );
              } else {
                await this.updateTaskInDatabase({ queryId }, task);
              }
              await this.updateThreadResponseGeneralAnswerWhenTaskFinalized(
                task,
              );
              this.runningJobs.delete(queryId);
              return;
            }

            // update the database
            // note: type could be null if it's still being understood or it's stopped
            // we already filtered out the understanding status above
            // so we update to database if it's stopped as well here.
            logger.info(`Updating task ${queryId} in database`);
            await this.updateTaskInDatabase({ queryId }, task);

            // Check if task is now finalized
            if (this.isTaskFinalized(result.status)) {
              task.isFinalized = true;
              // update thread response if threadResponseId is provided
              if (task.threadResponseId) {
                await this.updateThreadResponseWhenTaskFinalized(task);
              }

              logger.info(
                `Task ${queryId} is finalized with status: ${result.status}`,
              );
            }

            // Mark the job as finished
            this.runningJobs.delete(queryId);
          } catch (err) {
            this.runningJobs.delete(queryId);
            logger.error(err.stack);
            throw err;
          }
        },
    );

    // Run all jobs in parallel
    Promise.allSettled(jobs.map((job) => job())).then((results) => {
      // Log any rejected promises
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          logger.error(`Job ${index} failed: ${result.reason}`);
        }
      });

      // Clean up tasks that have been in memory too long
      if (tasksToRemove.length > 0) {
        logger.info(
          `Cleaning up tasks that have been in memory too long. Tasks: ${tasksToRemove.join(
            ', ',
          )}`,
        );
      }
      for (const queryId of tasksToRemove) {
        const task = this.trackedTasks.get(queryId);
        if (task?.taskId) {
          this.trackedTasksById.delete(task.taskId);
        }
        this.trackedTasks.delete(queryId);
      }
    });
  }

  private async updateThreadResponseWhenTaskFinalized(
    task: TrackedTask,
  ): Promise<void> {
    const response = task?.result?.response?.[0];
    if (!response || !task.threadResponseId) {
      return;
    }
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: task.threadResponseId,
    });
    if (!threadResponse) return;

    // if the generated response of asking task is not null, update the thread response
    if (response.viewId) {
      // get sql from the view
      const view = await this.viewRepository.findOneBy({
        id: response.viewId,
      });
      if (!view?.statement) return;
      await this.threadResponseRepository.updateOne(task.threadResponseId, {
        ...buildSqlChangePatch(threadResponse, view.statement),
        viewId: response.viewId,
      });
    } else {
      if (!response?.sql) return;
      await this.threadResponseRepository.updateOne(
        task.threadResponseId,
        buildSqlChangePatch(threadResponse, response.sql),
      );
    }
  }

  private async updateThreadResponseGeneralAnswerWhenTaskFinalized(
    task: TrackedTask,
  ): Promise<void> {
    const answerDetail = buildFinalizedGeneralAnswerDetail(task.result);
    if (!answerDetail || !task.threadResponseId) {
      return;
    }
    const threadResponse = await this.threadResponseRepository.findOneBy({
      id: task.threadResponseId,
    });
    if (!threadResponse || threadResponse.answerDetail?.status) return;
    await this.threadResponseRepository.updateOne(task.threadResponseId, {
      answerDetail,
    });
  }

  private async getAskingResultFromDB({
    queryId,
    taskId,
  }: {
    queryId?: string;
    taskId?: number;
  }): Promise<TrackedAskingResult | null> {
    let taskRecord: AskingTask | null = null;
    if (queryId) {
      taskRecord = await this.askingTaskRepository.findByQueryId(queryId);
    } else if (taskId) {
      taskRecord = await this.askingTaskRepository.findOneBy({ id: taskId });
    }

    if (!taskRecord) {
      return null;
    }

    return {
      ...(taskRecord?.detail as AskResult),
      queryId: queryId || taskRecord?.queryId,
      question: taskRecord?.question,
      taskId: taskRecord?.id,
    };
  }

  private async updateTaskInDatabase(
    filter: { queryId?: string; taskId?: number },
    trackedTask: TrackedTask,
  ): Promise<void> {
    const { queryId, taskId } = filter;
    let taskRecord: AskingTask | null = null;
    if (queryId) {
      taskRecord = await this.askingTaskRepository.findByQueryId(queryId);
    } else if (taskId) {
      taskRecord = await this.askingTaskRepository.findOneBy({ id: taskId });
    }

    if (!taskRecord) {
      // if record not found, create one
      const task = await this.askingTaskRepository.createOne({
        queryId,
        question: trackedTask.question,
        detail: mergeAskResultAuditMetadata(
          trackedTask.result,
          trackedTask.auditMetadata,
        ),
      });
      // update the task id in memory
      let existingTask: TrackedTask;
      if (queryId) {
        existingTask = this.trackedTasks.get(queryId);
      } else if (taskId) {
        existingTask = this.trackedTasksById.get(taskId);
      }
      if (existingTask) {
        existingTask.taskId = task.id;
      }
      return;
    }

    // update the task
    await this.askingTaskRepository.updateOne(taskRecord.id, {
      detail: mergeAskResultAuditMetadata(
        trackedTask.result,
        trackedTask.auditMetadata,
      ),
    });
  }

  private isTaskFinalized(status: AskResultStatus): boolean {
    return [
      AskResultStatus.FINISHED,
      AskResultStatus.FAILED,
      AskResultStatus.STOPPED,
    ].includes(status);
  }

  private isResultChanged(
    previousResult: AskResult,
    newResult: AskResult,
  ): boolean {
    if (!previousResult) return true;
    return JSON.stringify(previousResult) !== JSON.stringify(newResult);
  }

  private applyFallbackResult(
    result: AskResult,
    fallbackResult?: AskResult,
  ): AskResult {
    if (!fallbackResult || !this.isTaskFinalized(result.status)) {
      return result;
    }
    const hasCandidate = Boolean(result.response?.[0]?.sql);
    const shouldFallback =
      !hasCandidate ||
      result.status === AskResultStatus.FAILED ||
      result.type === AskResultType.GENERAL ||
      result.type === AskResultType.MISLEADING_QUERY;
    return shouldFallback
      ? {
          ...fallbackResult,
          traceId: result.traceId || fallbackResult.traceId,
        }
      : result;
  }
}
