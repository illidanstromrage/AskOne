import { IWrenAIAdaptor } from '../adaptors';
import {
  TextBasedAnswerResult,
  TextBasedAnswerStatus,
} from '../models/adaptor';
import {
  ThreadResponse,
  IThreadResponseRepository,
  IThreadRepository,
} from '../repositories';
import {
  IProjectService,
  IDeployService,
  IQueryService,
  ThreadResponseAnswerStatus,
  PreviewDataResponse,
} from '../services';
import { getLogger } from '@server/utils';
import { resolveAskOneLanguage } from '@/server/askLanguage';
import { isDataPreviewIntent } from '@/utils/askPreviewIntent';

const logger = getLogger('TextBasedAnswerBackgroundTracker');
logger.level = 'debug';

export class TextBasedAnswerBackgroundTracker {
  // tasks is a kv pair of task id and thread response
  private tasks: Record<number, ThreadResponse> = {};
  private intervalTime: number;
  private wrenAIAdaptor: IWrenAIAdaptor;
  private threadResponseRepository: IThreadResponseRepository;
  private threadRepository: IThreadRepository;
  private projectService: IProjectService;
  private deployService: IDeployService;
  private queryService: IQueryService;
  private runningJobs = new Set();

  constructor({
    wrenAIAdaptor,
    threadResponseRepository,
    threadRepository,
    projectService,
    deployService,
    queryService,
  }: {
    wrenAIAdaptor: IWrenAIAdaptor;
    threadResponseRepository: IThreadResponseRepository;
    threadRepository: IThreadRepository;
    projectService: IProjectService;
    deployService: IDeployService;
    queryService: IQueryService;
  }) {
    this.wrenAIAdaptor = wrenAIAdaptor;
    this.threadResponseRepository = threadResponseRepository;
    this.threadRepository = threadRepository;
    this.projectService = projectService;
    this.deployService = deployService;
    this.queryService = queryService;
    this.intervalTime = 1000;
    this.start();
  }

  private start() {
    setInterval(async () => {
      const jobs = Object.values(this.tasks).map(
        (threadResponse) => async () => {
          if (
            this.runningJobs.has(threadResponse.id) ||
            !threadResponse.answerDetail
          ) {
            return;
          }
          this.runningJobs.add(threadResponse.id);

          // update the status to fetching data
          await this.threadResponseRepository.updateOne(threadResponse.id, {
            answerDetail: {
              ...threadResponse.answerDetail,
              status: ThreadResponseAnswerStatus.FETCHING_DATA,
            },
          });

          // get sql data
          const project = await resolveThreadResponseProject({
            threadResponse,
            threadRepository: this.threadRepository,
            projectService: this.projectService,
          });
          const deployment = await this.deployService.getLastDeployment(
            project.id,
          );
          const mdl = deployment.manifest;
          if (!threadResponse.sql) {
            await this.threadResponseRepository.updateOne(threadResponse.id, {
              answerDetail: {
                ...threadResponse.answerDetail,
                status: ThreadResponseAnswerStatus.FINISHED,
                content:
                  compactThreadAnswer(threadResponse.answerDetail.content) ||
                  buildNoSqlThreadAnswer(),
                numRowsUsedInLLM: 0,
                error: null,
              },
            });
            delete this.tasks[threadResponse.id];
            this.runningJobs.delete(threadResponse.id);
            return;
          }

          let data: PreviewDataResponse;
          try {
            data = (await this.queryService.preview(threadResponse.sql, {
              project,
              manifest: mdl,
              modelingOnly: false,
              limit: 500,
            })) as PreviewDataResponse;
          } catch (error) {
            logger.error(`Error when query sql data: ${error}`);
            await this.threadResponseRepository.updateOne(threadResponse.id, {
              answerDetail: {
                ...threadResponse.answerDetail,
                status: ThreadResponseAnswerStatus.FAILED,
                error: error?.extensions || error,
              },
            });
            throw error;
          }

          if (
            isDataPreviewIntent({
              question: threadResponse.question,
              sql: threadResponse.sql,
            })
          ) {
            await this.threadResponseRepository.updateOne(threadResponse.id, {
              answerDetail: {
                ...threadResponse.answerDetail,
                status: ThreadResponseAnswerStatus.FINISHED,
                content: buildPreviewOnlyAnswer(data),
                numRowsUsedInLLM: 0,
                error: null,
              },
            });
            delete this.tasks[threadResponse.id];
            this.runningJobs.delete(threadResponse.id);
            return;
          }

          // request AI service
          const response = await this.wrenAIAdaptor.createTextBasedAnswer({
            query: threadResponse.question,
            sql: threadResponse.sql,
            sqlData: data,
            threadId: threadResponse.threadId.toString(),
            configurations: {
              language: resolveAskOneLanguage(project.language),
            },
          });

          // update the status to preprocessing
          await this.threadResponseRepository.updateOne(threadResponse.id, {
            answerDetail: {
              ...threadResponse.answerDetail,
              status: ThreadResponseAnswerStatus.PREPROCESSING,
            },
          });

          // polling query id to check the status
          let result: TextBasedAnswerResult;
          do {
            result = await this.wrenAIAdaptor.getTextBasedAnswerResult(
              response.queryId,
            );
            if (result.status === TextBasedAnswerStatus.PREPROCESSING) {
              await new Promise((resolve) => setTimeout(resolve, 500));
            }
          } while (result.status === TextBasedAnswerStatus.PREPROCESSING);

          // update the status to final
          const updatedAnswerDetail = {
            queryId: response.queryId,
            status:
              result.status === TextBasedAnswerStatus.SUCCEEDED
                ? ThreadResponseAnswerStatus.STREAMING
                : ThreadResponseAnswerStatus.FAILED,
            numRowsUsedInLLM: result.numRowsUsedInLLM,
            error: result.error,
          };
          await this.threadResponseRepository.updateOne(threadResponse.id, {
            answerDetail: updatedAnswerDetail,
          });

          delete this.tasks[threadResponse.id];

          // Mark the job as finished
          this.runningJobs.delete(threadResponse.id);
        },
      );

      // Run the jobs
      Promise.allSettled(jobs.map((job) => job())).then((results) => {
        // Show reason of rejection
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

export const buildPreviewOnlyAnswer = (data: any) => {
  const columns = Array.isArray(data?.columns) ? data.columns : [];
  const rows = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data?.records)
      ? data.records
      : [];
  const columnNames = columns
    .map((column: any) => column?.name || column)
    .filter(Boolean)
    .slice(0, 12);
  return [
    `已完成数据预览：本次返回 ${rows.length} 行、${columns.length} 个字段。`,
    columnNames.length
      ? `主要字段：${columnNames.join('、')}${columns.length > columnNames.length ? ' 等' : ''}。`
      : '',
    '这是明细预览结果，我不会额外生成趋势结论或图表；如需统计、排行、趋势或异常分析，可以继续提出具体分析口径。',
  ]
    .filter(Boolean)
    .join('\n');
};

export async function resolveThreadResponseProject({
  threadResponse,
  threadRepository,
  projectService,
}: {
  threadResponse: ThreadResponse;
  threadRepository: IThreadRepository;
  projectService: IProjectService;
}) {
  const thread = await threadRepository.findOneBy({
    id: threadResponse.threadId,
  });
  if (!thread) {
    throw new Error(`Thread ${threadResponse.threadId} not found`);
  }

  const project = await projectService.getProjectById(thread.projectId);
  if (!project) {
    throw new Error(`Project ${thread.projectId} not found`);
  }

  return project;
}

const compactThreadAnswer = (value: any) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim();

export function buildNoSqlThreadAnswer() {
  return '这轮没有生成可执行 SQL。请继续补充想查询的指标、时间范围、维度或筛选条件。';
}
