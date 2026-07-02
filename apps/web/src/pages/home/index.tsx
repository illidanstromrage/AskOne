import { ComponentRef, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/router';
import { Button, Card, Typography } from 'antd';
import ApartmentOutlined from '@ant-design/icons/ApartmentOutlined';
import styled from 'styled-components';
import { Path } from '@/utils/enum';
import SiderLayout from '@/components/layouts/SiderLayout';
import Prompt from '@/components/pages/home/prompt';
import DemoPrompt from '@/components/pages/home/prompt/DemoPrompt';
import AskingWorkbenchModeBar, {
  AskingWorkbenchMode,
} from '@/components/pages/home/askingWorkbench/ModeBar';
import { LoadingWrapper } from '@/components/PageLoading';
import useHomeSidebar from '@/hooks/useHomeSidebar';
import useAskPrompt from '@/hooks/useAskPrompt';
import type { QuickAskModelContext } from '@/utils/quickAskContext';
import {
  useSuggestedQuestionsQuery,
  useCreateThreadMutation,
  useThreadLazyQuery,
} from '@/apollo/client/graphql/home.generated';
import { useGetSettingsQuery } from '@/apollo/client/graphql/settings.generated';
import {
  CreateThreadInput,
  OnboardingStatus,
} from '@/apollo/client/graphql/__types__';
import { useOnboardingStatusQuery } from '@/apollo/client/graphql/onboarding.generated';
import {
  ACTIVE_ASK_THREAD_STORAGE_KEY,
  readRestorableActiveAskThreadId,
} from '@/utils/activeAskThread';

const { Text } = Typography;

const Wrapper = styled.div`
  max-width: 920px;
  margin: 56px auto 148px;
  padding: 0 24px;
`;

const SetupGlyph = styled.div`
  width: 48px;
  height: 48px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--portal-ink);
  background: var(--portal-surface);
  border: 1px solid var(--portal-border);
  font-size: 26px;
`;

const featureCards = [
  {
    title: '连接数据源',
    description: '集中管理数据库连接，完成后即可进入语义建模。',
  },
  {
    title: '构建语义模型',
    description: '把表、字段和关系整理成业务可理解的数据语义。',
  },
  {
    title: '自然语言问数',
    description: '用中文提问，自动生成 SQL、解释口径并返回结果。',
  },
];

const SampleQuestionsInstruction = (props) => {
  const { sampleQuestions, onSelect } = props;

  return (
    <Wrapper>
      <DemoPrompt demo={sampleQuestions} onSelect={onSelect} />
    </Wrapper>
  );
};

export default function Home() {
  const $prompt = useRef<ComponentRef<typeof Prompt>>(null);
  const pendingAskThreadIdRef = useRef<number | null>(null);
  const restoringAskThreadIdRef = useRef<number | null>(null);
  const router = useRouter();
  const homeSidebar = useHomeSidebar();
  const askPrompt = useAskPrompt();
  const { data: onboardingStatusData, loading: onboardingStatusLoading } =
    useOnboardingStatusQuery();
  const onboardingStatus = onboardingStatusData?.onboardingStatus?.status;
  const hasProject =
    onboardingStatus && onboardingStatus !== OnboardingStatus.NOT_STARTED;

  const [preloadThread] = useThreadLazyQuery({
    fetchPolicy: 'network-only',
  });

  useEffect(() => {
    if (!router.isReady) return;
    if (onboardingStatusLoading || !onboardingStatus) return;
    if (!hasProject) {
      window.localStorage.removeItem(ACTIVE_ASK_THREAD_STORAGE_KEY);
      return;
    }
    let cancelled = false;
    try {
      const threadId = readRestorableActiveAskThreadId({
        isReady: router.isReady,
        query: router.query,
        storageValue: window.localStorage.getItem(
          ACTIVE_ASK_THREAD_STORAGE_KEY,
        ),
      });
      if (threadId) {
        if (restoringAskThreadIdRef.current === threadId) return;
        restoringAskThreadIdRef.current = threadId;
        preloadThread({ variables: { threadId } })
          .then((result) => {
            if (cancelled) return;
            if (!result?.data?.thread?.id) {
              window.localStorage.removeItem(ACTIVE_ASK_THREAD_STORAGE_KEY);
              restoringAskThreadIdRef.current = null;
              return;
            }
            router.replace(`${Path.Home}/${threadId}`, undefined, {
              scroll: false,
            });
          })
          .catch(() => {
            if (cancelled) return;
            window.localStorage.removeItem(ACTIVE_ASK_THREAD_STORAGE_KEY);
            restoringAskThreadIdRef.current = null;
          });
      }
    } catch {
      window.localStorage.removeItem(ACTIVE_ASK_THREAD_STORAGE_KEY);
      restoringAskThreadIdRef.current = null;
    }
    return () => {
      cancelled = true;
    };
  }, [
    hasProject,
    onboardingStatus,
    onboardingStatusLoading,
    preloadThread,
    router,
  ]);

  const { data: suggestedQuestionsData } = useSuggestedQuestionsQuery({
    fetchPolicy: 'cache-and-network',
    skip: !hasProject,
  });
  const [createThread] = useCreateThreadMutation({
    onError: (error) => console.error(error),
    onCompleted: () => homeSidebar.refetchAskThreads(),
  });
  const { data: settingsResult, loading: settingsLoading } =
    useGetSettingsQuery({
      skip: !hasProject,
    });
  const settings = settingsResult?.settings;
  const isSampleDataset = useMemo(
    () => Boolean(settings?.dataSource?.sampleDataset),
    [settings],
  );
  const sampleQuestions = useMemo(
    () => suggestedQuestionsData?.suggestedQuestions.questions || [],
    [suggestedQuestionsData],
  );

  const onSelectQuestion = async ({ question }) => {
    $prompt.current.submit(question);
  };

  const onCreateResponse = async (payload: CreateThreadInput) => {
    try {
      if (pendingAskThreadIdRef.current) {
        return;
      }
      askPrompt.onStopPolling();
      const response = await createThread({ variables: { data: payload } });
      const threadId = response.data.createThread.id;
      await preloadThread({ variables: { threadId } });
      router.push(Path.Home + `/${threadId}`);
    } catch (error) {
      console.error(error);
    }
  };

  const onSubmitAsk = async (
    value: string,
    options?: {
      quickAskModel?: QuickAskModelContext | null;
      threadId?: number | null;
    },
  ) => {
    if (isSampleDataset) {
      await askPrompt.onSubmit(value, options);
      return;
    }
    const response = await createThread({
      variables: {
        data: {
          question: value,
        },
      },
    });
    const threadId = response.data.createThread.id;
    pendingAskThreadIdRef.current = threadId;
    try {
      const askingTask = askPrompt.onSubmit(value, {
        ...options,
        threadId,
      });
      router.push(Path.Home + `/${threadId}`);
      await askingTask;
      await preloadThread({ variables: { threadId } });
      homeSidebar.refetchAskThreads();
    } catch (error) {
      pendingAskThreadIdRef.current = null;
      throw error;
    } finally {
      pendingAskThreadIdRef.current = null;
    }
  };

  const onModeChange = (mode: AskingWorkbenchMode) => {
    if (mode === 'analyst') {
      const lastSessionId = window.localStorage.getItem(
        'askPlus:lastSessionId',
      );
      router.push(
        lastSessionId
          ? `${Path.HomeAskPlus}/${lastSessionId}`
          : `${Path.HomeAskPlus}?new=${Date.now()}`,
        undefined,
        {
          scroll: false,
        },
      );
    }
  };

  if (onboardingStatusLoading || !onboardingStatus) {
    return (
      <SiderLayout
        loading={false}
        sidebar={homeSidebar}
        mobileSidebarMode="hidden"
      >
        <LoadingWrapper loading tip="正在准备项目上下文...">
          <div />
        </LoadingWrapper>
      </SiderLayout>
    );
  }

  if (!hasProject) {
    return (
      <SiderLayout
        loading={false}
        sidebar={homeSidebar}
        mobileSidebarMode="hidden"
      >
        <div
          className="app-ocean-shell d-flex align-center justify-center flex-column"
          style={{ height: '100%', padding: 24 }}
        >
          <Card
            style={{
              maxWidth: 880,
              width: '100%',
              borderRadius: 24,
              borderColor: 'var(--portal-border)',
              boxShadow: 'var(--portal-card-shadow)',
            }}
            bodyStyle={{ padding: 36 }}
          >
            <SetupGlyph>
              <ApartmentOutlined />
            </SetupGlyph>
            <Typography.Title level={2} className="mt-4 mb-2">
              欢迎使用 AskOne
            </Typography.Title>
            <Typography.Paragraph type="secondary" className="text-md">
              这里将数据源接入、语义建模、自然语言问数和系统配置收敛到一个工作台。管理员完成基础配置后，团队即可用中文问题探索业务数据。
            </Typography.Paragraph>
            <div className="d-grid grid-columns-3 g-4 my-6">
              {featureCards.map((item) => (
                <Card
                  key={item.title}
                  size="small"
                  style={{
                    borderRadius: 16,
                    background: 'var(--portal-primary-soft)',
                  }}
                >
                  <Text strong>{item.title}</Text>
                  <Typography.Paragraph
                    type="secondary"
                    className="mb-0 mt-2 text-sm"
                  >
                    {item.description}
                  </Typography.Paragraph>
                </Card>
              ))}
            </div>
            <Button
              type="primary"
              size="large"
              onClick={() => router.push(Path.OnboardingConnection)}
            >
              开始连接数据源
            </Button>
          </Card>
        </div>
      </SiderLayout>
    );
  }

  if (settingsLoading) {
    return (
      <SiderLayout
        loading={false}
        sidebar={homeSidebar}
        mobileSidebarMode="hidden"
      >
        <LoadingWrapper loading tip="正在读取当前项目配置...">
          <div />
        </LoadingWrapper>
      </SiderLayout>
    );
  }

  return (
    <SiderLayout
      loading={false}
      sidebar={homeSidebar}
      mobileSidebarMode="hidden"
    >
      <AskingWorkbenchModeBar
        mode="fast"
        title="新的通用问数"
        description=""
        onModeChange={onModeChange}
        variant="goose"
      />
      {isSampleDataset && (
        <SampleQuestionsInstruction
          sampleQuestions={sampleQuestions}
          onSelect={onSelectQuestion}
        />
      )}

      <Prompt
        ref={$prompt}
        {...askPrompt}
        conversationOnly
        onSubmit={onSubmitAsk}
        onCreateResponse={onCreateResponse}
      />
    </SiderLayout>
  );
}
