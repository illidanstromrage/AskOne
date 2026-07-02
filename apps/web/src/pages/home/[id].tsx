import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import {
  ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { message, Skeleton } from 'antd';
import styled from 'styled-components';
import { Path } from '@/utils/enum';
import useHomeSidebar from '@/hooks/useHomeSidebar';
import SiderLayout from '@/components/layouts/SiderLayout';
import Prompt from '@/components/pages/home/prompt';
import AskingWorkbenchModeBar, {
  AskingWorkbenchMode,
} from '@/components/pages/home/askingWorkbench/ModeBar';
import useAskPrompt, {
  getIsFinished,
  canFetchThreadResponse,
  isRecommendedFinished,
} from '@/hooks/useAskPrompt';
import useAdjustAnswer from '@/hooks/useAdjustAnswer';
import useModalAction from '@/hooks/useModalAction';
import PromptThread from '@/components/pages/home/promptThread';
import { PromptThreadProvider } from '@/components/pages/home/promptThread/store';
import {
  useCreateThreadMutation,
  useCreateThreadResponseMutation,
  useThreadQuery,
  useThreadResponseLazyQuery,
  useUpdateThreadResponseMutation,
  useGenerateThreadRecommendationQuestionsMutation,
  useGetThreadRecommendationQuestionsLazyQuery,
  useGenerateThreadResponseAnswerMutation,
  useGenerateThreadResponseChartMutation,
  useAdjustThreadResponseChartMutation,
} from '@/apollo/client/graphql/home.generated';
import { useCreateViewMutation } from '@/apollo/client/graphql/view.generated';
import { usePreviewSqlMutation } from '@/apollo/client/graphql/sql.generated';
import {
  AdjustThreadResponseChartInput,
  CreateThreadResponseInput,
  ThreadResponse,
  CreateSqlPairInput,
} from '@/apollo/client/graphql/__types__';
import { useCreateSqlPairMutation } from '@/apollo/client/graphql/sqlPairs.generated';
import {
  getThreadResponseIsFinished,
  shouldRefreshThreadForResponse,
  shouldCreateNewThreadForPayload,
} from '@/utils/askExecutionChain';
import { isTransientNetworkError } from '@/utils/transientNetworkError';

const ACTIVE_ASK_THREAD_STORAGE_KEY = 'askone:last-active-ask-thread';
const ASK_THREAD_SIDEBAR_REFRESH_MS = 6000;

const SaveAsViewModal = dynamic(
  () => import('@/components/modals/SaveAsViewModal'),
  { ssr: false },
);
const QuestionSQLPairModal = dynamic(
  () => import('@/components/modals/QuestionSQLPairModal'),
  { ssr: false },
);
const AdjustReasoningStepsModal = dynamic(
  () => import('@/components/modals/AdjustReasoningStepsModal'),
  { ssr: false },
);
const AdjustSQLModal = dynamic(
  () => import('@/components/modals/AdjustSQLModal'),
  { ssr: false },
);

const ThreadSkeletonWrap = styled.div`
  width: min(1040px, calc(100vw - 328px));
  margin: 48px auto 128px;

  @media (max-width: 920px) {
    width: calc(100vw - 32px);
  }
`;

const sortThreadResponses = (responses: ThreadResponse[] = []) =>
  [...responses].sort((left, right) => Number(left.id) - Number(right.id));

export default function HomeThread() {
  const $prompt = useRef<ComponentRef<typeof Prompt>>(null);
  const router = useRouter();
  const homeSidebar = useHomeSidebar();
  const homeSidebarRef = useRef(homeSidebar);
  const lastSidebarRefreshAtRef = useRef(0);
  const threadId = useMemo(
    () => (router.isReady ? Number(router.query.id) || null : null),
    [router.isReady, router.query.id],
  );
  const askPrompt = useAskPrompt(threadId);
  const adjustAnswer = useAdjustAnswer(threadId);
  const saveAsViewModal = useModalAction();
  const questionSqlPairModal = useModalAction();
  const adjustReasoningStepsModal = useModalAction();
  const adjustSqlModal = useModalAction();

  const [showRecommendedQuestions, setShowRecommendedQuestions] =
    useState<boolean>(false);
  const [creatingAnalystSession, setCreatingAnalystSession] = useState(false);
  const [executionItems, setExecutionItems] = useState<any[]>([]);
  const [projectSwitching, setProjectSwitching] = useState(false);

  useEffect(() => {
    homeSidebarRef.current = homeSidebar;
  }, [homeSidebar]);

  const [createViewMutation, { loading: creating }] = useCreateViewMutation({
    onError: (error) => message.error(error.message || '保存为视图失败'),
    onCompleted: () => message.success('视图已创建'),
  });

  const {
    data,
    previousData,
    refetch: refetchThread,
    updateQuery: updateThreadQuery,
  } = useThreadQuery({
    variables: { threadId },
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
    returnPartialData: true,
    skip: threadId === null,
    onError: (error) => {
      console.error(error);
      const errorMessage = String(error.message || '');
      if (
        errorMessage.includes('该会话属于其他项目') ||
        /Thread \d+ not found/i.test(errorMessage)
      ) {
        window.localStorage.removeItem(ACTIVE_ASK_THREAD_STORAGE_KEY);
        message.info('当前问数会话已不存在，请重新开始。');
        router.replace(Path.Home);
        return;
      }
      message.error(error.message || '当前会话暂时加载失败，稍后会自动重试');
    },
  });
  const [createThread] = useCreateThreadMutation({
    onError: (error) => message.error(error.message || '创建对话失败'),
    onCompleted: () => homeSidebar.refetchAskThreads(),
  });
  const [previewSqlMutation] = usePreviewSqlMutation();
  const [createThreadResponse] = useCreateThreadResponseMutation({
    onError: (error) => message.error(error.message || '创建对话回答失败'),
    onCompleted(next) {
      homeSidebar.refetchAskThreads();
      const nextResponse = next.createThreadResponse;
      updateThreadQuery((prev) => {
        if (!prev?.thread) return prev;
        const existingResponses = prev.thread.responses || [];
        if (
          existingResponses.some((response) => response.id === nextResponse.id)
        ) {
          return {
            ...prev,
            thread: {
              ...prev.thread,
              responses: sortThreadResponses(
                existingResponses.map((response) =>
                  response.id === nextResponse.id ? nextResponse : response,
                ),
              ),
            },
          };
        }
        return {
          ...prev,
          thread: {
            ...prev.thread,
            responses: sortThreadResponses([
              ...existingResponses,
              nextResponse,
            ]),
          },
        };
      });
    },
  });
  const [updateThreadResponse, { loading: threadResponseUpdating }] =
    useUpdateThreadResponseMutation({
      onError: (error) => message.error(error.message || '更新 SQL 失败'),
      onCompleted: (data) => {
        message.success('SQL 已更新');
        // trigger generate answer after sql statement updated
        onGenerateThreadResponseAnswer(data.updateThreadResponse.id);
      },
    });
  const [fetchThreadResponse, threadResponseResult] =
    useThreadResponseLazyQuery({
      pollInterval: 1000,
      onCompleted(next) {
        const nextResponse = next.threadResponse;
        updateThreadQuery((prev) => {
          if (!prev?.thread) return prev;
          return {
            ...prev,
            thread: {
              ...prev.thread,
              responses: sortThreadResponses(
                prev.thread.responses.map((response) =>
                  response.id === nextResponse.id ? nextResponse : response,
                ),
              ),
            },
          };
        });
      },
    });

  const [generateThreadRecommendationQuestions] =
    useGenerateThreadRecommendationQuestionsMutation({
      onError: (error) => message.error(error.message || '生成推荐问题失败'),
    });

  const [
    fetchThreadRecommendationQuestions,
    threadRecommendationQuestionsResult,
  ] = useGetThreadRecommendationQuestionsLazyQuery({
    pollInterval: 1000,
    onError: (error) => {
      console.error(error);
    },
  });

  const [generateThreadResponseAnswer] =
    useGenerateThreadResponseAnswerMutation({
      onError: (error) => message.error(error.message || '生成文字回答失败'),
    });

  const [generateThreadResponseChart] = useGenerateThreadResponseChartMutation({
    onError: (error) => message.error(error.message || '生成图表失败'),
  });
  const [adjustThreadResponseChart] = useAdjustThreadResponseChartMutation({
    onError: (error) => message.error(error.message || '调整图表失败'),
  });

  const [createSqlPairMutation, { loading: createSqlPairLoading }] =
    useCreateSqlPairMutation({
      refetchQueries: ['SqlPairs'],
      awaitRefetchQueries: true,
      onError: (error) => message.error(error.message || '保存到知识库失败'),
      onCompleted: () => {
        message.success('已保存到知识库');
      },
    });

  const onPreviewAskSql = useCallback(
    async (sql: string, limit = 50) => {
      const result = await previewSqlMutation({
        variables: {
          data: {
            sql,
            limit,
          },
        },
      });
      return result.data?.previewSql;
    },
    [previewSqlMutation],
  );

  const onCreateAskSqlPair = useCallback(
    async (data: { sql: string; question: string; responseId?: number }) => {
      await createSqlPairMutation({
        variables: { data },
      });
    },
    [createSqlPairMutation],
  );

  const onCreateAskView = useCallback(
    async (data: {
      name: string;
      responseId: number;
      rephrasedQuestion: string;
    }) => {
      await createViewMutation({
        variables: { data },
      });
    },
    [createViewMutation],
  );

  const thread = useMemo(() => {
    if (projectSwitching) return null;
    const candidate = data?.thread || previousData?.thread || null;
    return candidate?.id === threadId ? candidate : null;
  }, [data?.thread, previousData?.thread, projectSwitching, threadId]);
  const responses = useMemo(() => thread?.responses || [], [thread]);
  const latestResponse = responses[responses.length - 1] || null;
  const threadTitle = useMemo(
    () =>
      responses[0]?.question ||
      (threadId ? `通用问数 ${threadId}` : '新的通用问数'),
    [responses, threadId],
  );
  const pollingResponse = useMemo(
    () => threadResponseResult.data?.threadResponse || null,
    [threadResponseResult.data],
  );
  const latestExecution = useMemo(
    () => executionItems[0] || null,
    [executionItems],
  );
  const executionRefreshSignature = useMemo(
    () =>
      [
        threadId,
        responses.length,
        latestResponse?.id,
        latestResponse?.askingTask?.status,
        latestResponse?.answerDetail?.status,
        latestResponse?.breakdownDetail?.status,
        latestResponse?.chartDetail?.status,
      ].join('|'),
    [
      threadId,
      responses.length,
      latestResponse?.id,
      latestResponse?.askingTask?.status,
      latestResponse?.answerDetail?.status,
      latestResponse?.breakdownDetail?.status,
      latestResponse?.chartDetail?.status,
    ],
  );
  const isPollingResponseFinished = useMemo(
    () => getThreadResponseIsFinished(pollingResponse),
    [pollingResponse],
  );
  const hasUnfinishedWork = useMemo(
    () =>
      responses.some(
        (response) =>
          (response?.askingTask &&
            !getIsFinished(response.askingTask.status)) ||
          !getThreadResponseIsFinished(response),
      ),
    [responses],
  );
  const shouldRefreshThread = useMemo(
    () => responses.some(shouldRefreshThreadForResponse),
    [responses],
  );

  const onFixSQLStatement = async (responseId: number, sql: string) => {
    await updateThreadResponse({
      variables: { where: { id: responseId }, data: { sql } },
    });
  };

  const onGenerateThreadResponseAnswer = async (responseId: number) => {
    await generateThreadResponseAnswer({ variables: { responseId } });
    fetchThreadResponse({ variables: { responseId } });
  };

  const onGenerateThreadResponseChart = async (responseId: number) => {
    await generateThreadResponseChart({ variables: { responseId } });
    fetchThreadResponse({ variables: { responseId } });
  };

  const onAdjustThreadResponseChart = async (
    responseId: number,
    data: AdjustThreadResponseChartInput,
  ) => {
    await adjustThreadResponseChart({
      variables: { responseId, data },
    });
    fetchThreadResponse({ variables: { responseId } });
  };

  const onGenerateThreadRecommendedQuestions = async () => {
    try {
      await generateThreadRecommendationQuestions({ variables: { threadId } });
      fetchThreadRecommendationQuestions({ variables: { threadId } });
    } catch (error) {
      console.error(error);
      threadRecommendationQuestionsResult.stopPolling();
    }
  };

  const handleUnfinishedTasks = useCallback(
    (responses: ThreadResponse[]) => {
      // unfinished asking task
      const latestResponses = [...(responses || [])].reverse();
      const unfinishedAskingResponse = latestResponses.find(
        (response) =>
          response?.askingTask && !getIsFinished(response?.askingTask?.status),
      );
      if (unfinishedAskingResponse) {
        askPrompt.onFetching(unfinishedAskingResponse?.askingTask?.queryId);
        return;
      }

      // unfinished thread response
      const unfinishedThreadResponse = latestResponses.find(
        (response) => !getThreadResponseIsFinished(response),
      );

      if (
        canFetchThreadResponse(unfinishedThreadResponse?.askingTask) &&
        unfinishedThreadResponse
      ) {
        fetchThreadResponse({
          variables: { responseId: unfinishedThreadResponse.id },
        });
      }
    },
    [askPrompt, fetchThreadResponse],
  );

  // store thread questions for instant recommended questions
  const storeQuestionsToAskPrompt = useCallback(
    (responses: ThreadResponse[]) => {
      const questions = responses.flatMap((res) => res.question || []);
      if (questions) askPrompt.onStoreThreadQuestions(questions);
    },
    [askPrompt],
  );

  // stop all requests when change thread
  useEffect(() => {
    if (threadId !== null) {
      setProjectSwitching(false);
      fetchThreadRecommendationQuestions({ variables: { threadId } });
      setShowRecommendedQuestions(true);
      window.localStorage.setItem(
        ACTIVE_ASK_THREAD_STORAGE_KEY,
        JSON.stringify({
          threadId,
          active: true,
          updatedAt: Date.now(),
        }),
      );
    }
    return () => {
      askPrompt.onStopPolling();
      threadResponseResult.stopPolling();
      threadRecommendationQuestionsResult.stopPolling();
      $prompt.current?.close();
    };
  }, [threadId]);

  useEffect(() => {
    const onProjectSwitched = () => {
      setProjectSwitching(true);
      setExecutionItems([]);
      setShowRecommendedQuestions(false);
      askPrompt.onStopPolling();
      threadResponseResult.stopPolling();
      threadRecommendationQuestionsResult.stopPolling();
      $prompt.current?.close();
      window.localStorage.removeItem(ACTIVE_ASK_THREAD_STORAGE_KEY);
      router.replace(Path.Home, undefined, { scroll: false });
    };
    window.addEventListener('askone:project-switched', onProjectSwitched);
    return () => {
      window.removeEventListener('askone:project-switched', onProjectSwitched);
    };
  }, [
    askPrompt,
    router,
    threadRecommendationQuestionsResult,
    threadResponseResult,
  ]);

  useEffect(() => {
    if (!threadId || !responses.length) return;
    window.localStorage.setItem(
      ACTIVE_ASK_THREAD_STORAGE_KEY,
      JSON.stringify({
        threadId,
        active: hasUnfinishedWork,
        updatedAt: Date.now(),
      }),
    );
  }, [hasUnfinishedWork, responses.length, threadId]);

  // initialize asking task
  useEffect(() => {
    if (!responses) return;
    handleUnfinishedTasks(responses);
    storeQuestionsToAskPrompt(responses);
  }, [responses]);

  useEffect(() => {
    if (!threadId || !shouldRefreshThread) return undefined;
    let cancelled = false;
    const refreshThread = () => {
      refetchThread({ threadId })
        .then((result) => {
          if (cancelled) return;
          const nextResponses = result.data?.thread?.responses || [];
          const stillRefreshing = nextResponses.some(
            shouldRefreshThreadForResponse,
          );
          const now = Date.now();
          if (
            !stillRefreshing ||
            now - lastSidebarRefreshAtRef.current >=
              ASK_THREAD_SIDEBAR_REFRESH_MS
          ) {
            lastSidebarRefreshAtRef.current = now;
            homeSidebarRef.current.refetchAskThreads();
          }
        })
        .catch((error) => console.error(error));
    };
    refreshThread();
    const timer = window.setInterval(refreshThread, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [refetchThread, shouldRefreshThread, threadId]);

  useEffect(() => {
    if (isPollingResponseFinished) {
      threadResponseResult.stopPolling();
      setShowRecommendedQuestions(true);
    }
  }, [isPollingResponseFinished]);

  const recommendedQuestions = useMemo(
    () =>
      threadRecommendationQuestionsResult.data
        ?.getThreadRecommendationQuestions || null,
    [threadRecommendationQuestionsResult.data],
  );

  useEffect(() => {
    if (isRecommendedFinished(recommendedQuestions?.status)) {
      threadRecommendationQuestionsResult.stopPolling();
    }
  }, [recommendedQuestions]);

  const onCreateResponse = async (payload: CreateThreadResponseInput) => {
    try {
      askPrompt.onStopPolling();
      const currentThreadId = thread?.id;
      if (shouldCreateNewThreadForPayload(payload, Boolean(currentThreadId))) {
        const response = await createThread({
          variables: { data: payload },
        });
        router.push(Path.Home + `/${response.data.createThread.id}`);
        return;
      }
      if (!currentThreadId) return;

      await createThreadResponse({
        variables: { threadId: currentThreadId, data: payload },
      });
      setShowRecommendedQuestions(false);
    } catch (error: any) {
      console.error(error);
      if (isTransientNetworkError(error)) {
        await refetchThread().catch(() => null);
        homeSidebar.refetchAskThreads();
        message.info('请求短暂中断，已刷新当前会话状态。');
        return;
      }
      message.error(error.message || '创建对话回答失败');
    }
  };

  const openAnalystMode = async () => {
    if (!threadId || creatingAnalystSession) return;
    try {
      setCreatingAnalystSession(true);
      const response = await fetch('/api/ask-plus/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: '新的深度分析会话',
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '创建深度分析会话失败');
      await homeSidebar.refetch();
      router.push(`${Path.HomeAskPlus}/${body.item.id}`);
    } catch (error: any) {
      message.error(error.message || '创建深度分析会话失败');
    } finally {
      setCreatingAnalystSession(false);
    }
  };

  const onModeChange = (mode: AskingWorkbenchMode) => {
    if (mode === 'analyst') openAnalystMode();
  };

  const loadExecutions = useCallback(async () => {
    if (!threadId) {
      setExecutionItems([]);
      return;
    }
    try {
      const response = await fetch(
        `/api/ask/executions?threadId=${encodeURIComponent(threadId)}&limit=50`,
      );
      const body = await response.json().catch(() => ({}));
      if (response.ok) setExecutionItems(body.items || []);
    } catch {
      setExecutionItems([]);
    }
  }, [threadId]);

  useEffect(() => {
    const timer = window.setTimeout(loadExecutions, 250);
    return () => window.clearTimeout(timer);
  }, [loadExecutions, executionRefreshSignature]);

  useEffect(() => {
    if (!threadId || !hasUnfinishedWork) return undefined;
    let cancelled = false;
    const refreshExecutions = () => {
      if (!cancelled) void loadExecutions();
    };
    refreshExecutions();
    const timer = window.setInterval(refreshExecutions, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasUnfinishedWork, loadExecutions, threadId]);

  const providerValue = {
    data: thread as any,
    executions: executionItems,
    recommendedQuestions,
    showRecommendedQuestions,
    preparation: {
      askingStreamTask: askPrompt.data?.askingStreamTask,
      onStopAskingTask: askPrompt.onStop,
      onReRunAskingTask: askPrompt.onReRun,
      onStopAdjustTask: adjustAnswer.onStop,
      onReRunAdjustTask: adjustAnswer.onReRun,
      onFixSQLStatement,
      fixStatementLoading: threadResponseUpdating,
    },
    onOpenSaveAsViewModal: saveAsViewModal.openModal,
    onSelectRecommendedQuestion: onCreateResponse,
    onGenerateThreadRecommendedQuestions: onGenerateThreadRecommendedQuestions,
    onGenerateTextBasedAnswer: onGenerateThreadResponseAnswer,
    onGenerateChartAnswer: onGenerateThreadResponseChart,
    onAdjustChartAnswer: onAdjustThreadResponseChart,
    onOpenSaveToKnowledgeModal: questionSqlPairModal.openModal,
    onPreviewAskSql,
    onCreateAskSqlPair,
    onCreateAskView,
    onOpenAdjustReasoningStepsModal: adjustReasoningStepsModal.openModal,
    onOpenAdjustSQLModal: adjustSqlModal.openModal,
  };

  return (
    <SiderLayout
      loading={false}
      sidebar={homeSidebar}
      mobileSidebarMode="hidden"
    >
      <AskingWorkbenchModeBar
        mode="fast"
        title={threadTitle}
        executionStatus={latestExecution?.status}
        executionLatencyMs={latestExecution?.latencyMs}
        onModeChange={onModeChange}
        variant="goose"
      />
      {!thread ? (
        <ThreadSkeletonWrap>
          <Skeleton active paragraph={{ rows: 6 }} title />
          <div className="mt-6">
            <Skeleton active paragraph={{ rows: 4 }} title={false} />
          </div>
        </ThreadSkeletonWrap>
      ) : (
        <PromptThreadProvider value={providerValue}>
          <PromptThread />
        </PromptThreadProvider>
      )}

      <div className="py-12" />
      <Prompt
        ref={$prompt}
        {...askPrompt}
        threadId={thread?.id}
        conversationOnly
        externalProcessing={hasUnfinishedWork}
        onCreateResponse={onCreateResponse}
      />
      {saveAsViewModal.state.visible && (
        <SaveAsViewModal
          {...saveAsViewModal.state}
          loading={creating}
          onClose={saveAsViewModal.closeModal}
          onSubmit={async (values) => {
            await createViewMutation({
              variables: { data: values },
            });
          }}
        />
      )}
      {questionSqlPairModal.state.visible && (
        <QuestionSQLPairModal
          {...questionSqlPairModal.state}
          onClose={questionSqlPairModal.closeModal}
          loading={createSqlPairLoading}
          onSubmit={async ({ data }: { data: CreateSqlPairInput }) => {
            const responseId =
              questionSqlPairModal.state.defaultValue?.responseId;
            await createSqlPairMutation({
              variables: {
                data: {
                  ...data,
                  responseId,
                },
              },
            });
          }}
        />
      )}

      {adjustReasoningStepsModal.state.visible && (
        <AdjustReasoningStepsModal
          {...adjustReasoningStepsModal.state}
          onClose={adjustReasoningStepsModal.closeModal}
          loading={adjustAnswer.loading}
          onSubmit={async (values) => {
            await adjustAnswer.onAdjustReasoningSteps(
              values.responseId,
              values.data,
            );
          }}
        />
      )}

      {adjustSqlModal.state.visible && (
        <AdjustSQLModal
          {...adjustSqlModal.state}
          onClose={adjustSqlModal.closeModal}
          loading={adjustAnswer.loading}
          onSubmit={async (values) =>
            await adjustAnswer.onAdjustSQL(values.responseId, values.sql)
          }
        />
      )}
    </SiderLayout>
  );
}
