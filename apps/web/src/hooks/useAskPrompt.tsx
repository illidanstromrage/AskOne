import { useCallback, useEffect, useMemo, useState } from 'react';
import { cloneDeep, uniq } from 'lodash';
import {
  AdjustmentTask,
  AskingTask,
  AskingTaskStatus,
  AskingTaskType,
  DetailedThread,
  Error as AskingError,
  RecommendedQuestionsTask,
  ThreadResponse,
} from '@/apollo/client/graphql/__types__';
import {
  useAskingTaskLazyQuery,
  useCancelAskingTaskMutation,
  useCreateAskingTaskMutation,
  useRerunAskingTaskMutation,
  useCreateInstantRecommendedQuestionsMutation,
  useInstantRecommendedQuestionsLazyQuery,
} from '@/apollo/client/graphql/home.generated';
import { THREAD } from '@/apollo/client/graphql/home';
import { ApolloClient, NormalizedCacheObject } from '@apollo/client';
import { nextTick } from '@/utils/time';
import {
  buildQuickAskMode,
  QuickAskModelContext,
} from '@/utils/quickAskContext';
export {
  canFetchThreadResponse,
  getIsFinished,
  isReadyToThreadResponse,
  isRecommendedFinished,
} from '@/utils/askExecutionChain';
import {
  buildAskRerunThreadResponseCache,
  getIsFinished,
  isRecommendedFinished,
} from '@/utils/askExecutionChain';

export interface AskPromptData {
  originalQuestion: string;
  historyQuestions?: string[];
  askingTask?: AskingTask;
  askingStreamTask?: string;
  recommendedQuestions?: RecommendedQuestionsTask;
}

export const canGenerateAnswer = (
  askingTask: AskingTask,
  adjustmentTask: AdjustmentTask,
) =>
  (askingTask === null && adjustmentTask === null) ||
  askingTask?.status === AskingTaskStatus.FINISHED ||
  adjustmentTask?.status === AskingTaskStatus.FINISHED;

const isImmediateFinishedGeneralAnswer = (askingTask: AskingTask) =>
  askingTask?.type === AskingTaskType.GENERAL &&
  askingTask?.status === AskingTaskStatus.FINISHED &&
  askingTask?.isImmediateAnswer === true;

export const isNeedRecommendedQuestions = (askingTask: AskingTask) => {
  if (isImmediateFinishedGeneralAnswer(askingTask)) return false;
  const isGeneralOrMisleadingQuery = [
    AskingTaskType.GENERAL,
    AskingTaskType.MISLEADING_QUERY,
  ].includes(askingTask?.type);
  const isFailed =
    askingTask?.type !== AskingTaskType.TEXT_TO_SQL &&
    askingTask?.status === AskingTaskStatus.FAILED;
  return isGeneralOrMisleadingQuery || isFailed;
};

export const shouldFetchAskingTaskAfterCreate = (task?: {
  askingTask?: Pick<AskingTask, 'status'> | null;
}) => !task?.askingTask || !getIsFinished(task.askingTask.status);

export const resolveAskingTaskIdForStop = ({
  explicitTaskId,
  createdTask,
  fetchedTask,
}: {
  explicitTaskId?: string | null;
  createdTask?: any;
  fetchedTask?: any;
}) =>
  explicitTaskId ||
  createdTask?.id ||
  createdTask?.queryId ||
  fetchedTask?.queryId ||
  fetchedTask?.id ||
  '';

const getTaskRuntimeId = (task?: any) => task?.queryId || task?.id || '';

const taskMatchesActiveId = (task: any, activeTaskId?: string | null) =>
  Boolean(activeTaskId && getTaskRuntimeId(task) === activeTaskId);

const normalizeThreadScopeId = (value?: number | null) => value ?? null;

export const resolveScopedAskingTask = ({
  activeTaskId,
  createdTask,
  fetchedTask,
  fallbackError,
}: {
  activeTaskId?: string | null;
  createdTask?: any;
  fetchedTask?: any;
  fallbackError?: AskingError | null;
}) => {
  if (fallbackError) {
    return {
      status: AskingTaskStatus.FINISHED,
      type: AskingTaskType.GENERAL,
      error: null,
      candidates: [],
    } as AskingTask;
  }
  if (!activeTaskId) return null;
  if (taskMatchesActiveId(fetchedTask, activeTaskId)) return fetchedTask;
  const createdAskingTask = createdTask?.askingTask;
  if (taskMatchesActiveId(createdAskingTask, activeTaskId)) {
    return createdAskingTask;
  }
  if (taskMatchesActiveId(createdTask, activeTaskId)) {
    return createdAskingTask || null;
  }
  return null;
};

const isNeedPreparing = (askingTask: AskingTask) =>
  askingTask?.type === AskingTaskType.TEXT_TO_SQL;

const handleUpdateThreadCache = (
  threadId: number,
  askingTask: AskingTask,
  client: ApolloClient<NormalizedCacheObject>,
) => {
  if (!askingTask) return;

  const result = client.cache.readQuery<{ thread: DetailedThread }>({
    query: THREAD,
    variables: { threadId },
  });

  if (result?.thread) {
    client.cache.updateQuery(
      {
        query: THREAD,
        variables: { threadId },
      },
      (existingData) => {
        return {
          thread: {
            ...existingData.thread,
            responses: existingData.thread.responses.map((response) => {
              if (response.askingTask?.queryId === askingTask?.queryId) {
                return {
                  ...response,
                  askingTask: cloneDeep(askingTask),
                };
              }
              return response;
            }),
          },
        };
      },
    );
  }
};

const handleUpdateRerunAskingTaskCache = (
  threadId: number | null | undefined,
  threadResponseId: number,
  askingTask: AskingTask,
  client: ApolloClient<NormalizedCacheObject>,
) => {
  if (!threadId || !askingTask) return;

  const result = client.cache.readQuery<{ thread: DetailedThread }>({
    query: THREAD,
    variables: { threadId },
  });

  if (result?.thread) {
    const task = cloneDeep(askingTask);
    // bypass understanding status to thread response
    if (task.status === AskingTaskStatus.UNDERSTANDING) {
      task.status = AskingTaskStatus.SEARCHING;
      task.type = AskingTaskType.TEXT_TO_SQL;
    }
    client.cache.updateQuery(
      {
        query: THREAD,
        variables: { threadId },
      },
      (existingData) => {
        return {
          thread: {
            ...existingData.thread,
            responses: existingData.thread.responses.map((response) => {
              if (response.id === threadResponseId) {
                return buildAskRerunThreadResponseCache(response, task);
              }
              return response;
            }),
          },
        };
      },
    );
  }
};

export default function useAskPrompt(threadId?: number) {
  const [originalQuestion, setOriginalQuestion] = useState<string>('');
  const [threadQuestions, setThreadQuestions] = useState<string[]>([]);
  const [fallbackAnswer, setFallbackAnswer] = useState<string>('');
  const [askFallbackError, setAskFallbackError] = useState<AskingError | null>(
    null,
  );
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [activeTaskThreadId, setActiveTaskThreadId] = useState<number | null>(
    normalizeThreadScopeId(threadId),
  );
  // Handle errors via try/catch blocks rather than onError callback
  const [createAskingTask, createAskingTaskResult] =
    useCreateAskingTaskMutation();
  const [cancelAskingTask] = useCancelAskingTaskMutation({
    onError: (error) => console.error(error),
  });
  const [rerunAskingTask] = useRerunAskingTaskMutation({
    onError: (error) => console.error(error),
  });
  const [fetchAskingTask, askingTaskResult] = useAskingTaskLazyQuery({
    pollInterval: 1000,
  });
  const [createInstantRecommendedQuestions] =
    useCreateInstantRecommendedQuestionsMutation({
      onError: (error) => console.error(error),
    });
  const [fetchInstantRecommendedQuestions, instantRecommendedQuestionsResult] =
    useInstantRecommendedQuestionsLazyQuery({
      pollInterval: 1000,
    });

  const activeTaskIdForCurrentThread =
    activeTaskThreadId === normalizeThreadScopeId(threadId)
      ? activeTaskId
      : null;
  const fallbackErrorForCurrentThread =
    activeTaskThreadId === normalizeThreadScopeId(threadId)
      ? askFallbackError
      : null;

  const askingTask = useMemo(
    () =>
      resolveScopedAskingTask({
        activeTaskId: activeTaskIdForCurrentThread,
        fetchedTask: askingTaskResult.data?.askingTask,
        createdTask: createAskingTaskResult.data?.createAskingTask,
        fallbackError: fallbackErrorForCurrentThread,
      }),
    [
      activeTaskIdForCurrentThread,
      askingTaskResult.data,
      createAskingTaskResult.data,
      fallbackErrorForCurrentThread,
    ],
  );
  const recommendedQuestions = useMemo(
    () =>
      instantRecommendedQuestionsResult.data?.instantRecommendedQuestions ||
      null,
    [instantRecommendedQuestionsResult.data],
  );

  const loading = false;

  useEffect(() => {
    setOriginalQuestion('');
    setThreadQuestions([]);
    setFallbackAnswer('');
    setAskFallbackError(null);
    setActiveTaskId(null);
    setActiveTaskThreadId(normalizeThreadScopeId(threadId));
    askingTaskResult.stopPolling();
    instantRecommendedQuestionsResult.stopPolling();
  }, [threadId]);

  const data = useMemo(
    () => ({
      originalQuestion,
      historyQuestions: threadQuestions,
      askingTask,
      recommendedQuestions,
      askingStreamTask: fallbackAnswer,
    }),
    [
      originalQuestion,
      askingTask,
      recommendedQuestions,
      fallbackAnswer,
      threadQuestions,
    ],
  );

  const startRecommendedQuestions = useCallback(async () => {
    if (!originalQuestion) return;

    const previousQuestions = [
      // slice the last 5 questions in threadQuestions
      ...uniq(threadQuestions).slice(-5),
      originalQuestion,
    ];
    try {
      const response = await createInstantRecommendedQuestions({
        variables: { data: { previousQuestions } },
      });
      const taskId = response.data?.createInstantRecommendedQuestions?.id;
      if (!taskId) return;
      fetchInstantRecommendedQuestions({
        variables: { taskId },
      });
    } catch (error) {
      console.error(error);
      instantRecommendedQuestionsResult.stopPolling();
    }
  }, [originalQuestion, threadQuestions]);

  useEffect(() => {
    const isFinished = getIsFinished(askingTask?.status);
    if (isFinished) askingTaskResult.stopPolling();

    // handle update cache for preparing component
    if (isNeedPreparing(askingTask)) {
      if (threadId) {
        handleUpdateThreadCache(threadId, askingTask, askingTaskResult.client);
      }
    }
  }, [askingTask?.status, threadId]);

  useEffect(() => {
    // handle instant recommended questions
    if (isNeedRecommendedQuestions(askingTask)) {
      startRecommendedQuestions();
    }
  }, [askingTask?.type]);

  useEffect(() => {
    if (isRecommendedFinished(recommendedQuestions?.status))
      instantRecommendedQuestionsResult.stopPolling();
  }, [recommendedQuestions]);

  useEffect(() => {
    if (
      !recommendedQuestions?.status ||
      isRecommendedFinished(recommendedQuestions.status)
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      instantRecommendedQuestionsResult.stopPolling();
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [recommendedQuestions?.status]);

  const onStop = async (queryId?: string) => {
    const taskId = resolveAskingTaskIdForStop({
      explicitTaskId: queryId || activeTaskIdForCurrentThread,
      createdTask: createAskingTaskResult.data?.createAskingTask,
      fetchedTask: askingTaskResult.data?.askingTask,
    });
    if (taskId) {
      await cancelAskingTask({ variables: { taskId } }).catch((error) =>
        console.error(error),
      );
      // waiting for polling fetching stop
      await nextTick(1000);
    }
  };

  const onReRun = async (threadResponse: ThreadResponse) => {
    setFallbackAnswer('');
    setAskFallbackError(null);
    setActiveTaskId(threadResponse.askingTask?.queryId || null);
    setActiveTaskThreadId(normalizeThreadScopeId(threadId));
    setOriginalQuestion(threadResponse.question);
    try {
      const response = await rerunAskingTask({
        variables: { responseId: threadResponse.id },
      });
      setActiveTaskId(response.data.rerunAskingTask.id);
      const { data } = await fetchAskingTask({
        variables: { taskId: response.data.rerunAskingTask.id },
      });
      // update the asking task in cache manually
      handleUpdateRerunAskingTaskCache(
        threadId,
        threadResponse.id,
        data.askingTask,
        askingTaskResult.client,
      );
    } catch (error) {
      console.error(error);
    }
  };

  const onSubmit = async (
    value: string,
    options?: {
      quickAskModel?: QuickAskModelContext | null;
      threadId?: number | null;
    },
  ) => {
    setFallbackAnswer('');
    setAskFallbackError(null);
    setActiveTaskId(null);
    setActiveTaskThreadId(
      normalizeThreadScopeId(options?.threadId || threadId),
    );
    setOriginalQuestion(value);
    try {
      const response = await createAskingTask({
        variables: {
          data: {
            question: value,
            threadId: options?.threadId || threadId,
            mode: buildQuickAskMode(options?.quickAskModel),
          } as any,
        },
      });
      const createdTask = response.data.createAskingTask;
      setActiveTaskId(createdTask.id);
      if (shouldFetchAskingTaskAfterCreate(createdTask)) {
        await fetchAskingTask({
          variables: { taskId: createdTask.id },
        });
      }
    } catch (error: any) {
      console.error(error);
      askingTaskResult.stopPolling();
      instantRecommendedQuestionsResult.stopPolling();
      setActiveTaskId(null);
      setAskFallbackError({
        message: error.message || 'Ask 调用失败',
        shortMessage: 'Ask 暂时不可用',
      });
      setFallbackAnswer(
        [
          '通用问数暂时无法完成这个问题。',
          '',
          `问题：${value}`,
          '',
          '可以补充更明确的表名、字段名或业务口径后重试；需要多轮推理、文件处理或复杂分析时，建议切换到深度分析。',
        ].join('\n'),
      );
      return;
    }
  };

  const onFetching = async (queryId: string) => {
    setActiveTaskId(queryId);
    setActiveTaskThreadId(normalizeThreadScopeId(threadId));
    await fetchAskingTask({
      variables: { taskId: queryId },
    });
  };

  const onStopPolling = () => askingTaskResult.stopPolling();

  const onStopStreaming = () => undefined;

  const onStopRecommend = () => instantRecommendedQuestionsResult.stopPolling();

  const onStoreThreadQuestions = (questions: string[]) =>
    setThreadQuestions(questions);

  return {
    data,
    loading,
    onStop,
    onReRun,
    onSubmit,
    onFetching,
    onStopPolling,
    onStopStreaming,
    onStopRecommend,
    onStoreThreadQuestions,
    inputProps: {
      placeholder: threadId ? 'Ask：继续追问当前数据' : '输入中文问题探索数据',
    },
  };
}
