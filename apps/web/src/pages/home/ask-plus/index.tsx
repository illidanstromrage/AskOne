import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { message } from 'antd';
import SiderLayout from '@/components/layouts/SiderLayout';
import useHomeSidebar from '@/hooks/useHomeSidebar';
import { Path } from '@/utils/enum';
import AskingWorkbenchModeBar, {
  AskingWorkbenchMode,
} from '@/components/pages/home/askingWorkbench/ModeBar';
import PromptInput, {
  AttachmentPayload,
} from '@/components/pages/home/prompt/Input';
import {
  CapabilityAction,
  defaultAskPlusPptEngine,
} from '@/components/pages/home/prompt/CapabilityMenuModel';
import { stashAskPlusPendingInitial } from '@/utils/askPlusPendingInitial';
import {
  GooseLikeComposerDock,
  GooseLikeEmptyState,
  GooseLikeThreadSurface,
} from '@/components/pages/home/gooseLike/GooseLikeThread';

const ACTIVE_ASK_THREAD_STORAGE_KEY = 'askone:last-active-ask-thread';
const ACTIVE_ASK_THREAD_TTL_MS = 2 * 60 * 60 * 1000;

const readLastAskThreadPath = () => {
  if (typeof window === 'undefined') return Path.Home;
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(ACTIVE_ASK_THREAD_STORAGE_KEY) || '{}',
    );
    const threadId = Number(saved.threadId);
    const updatedAt = Number(saved.updatedAt);
    if (
      Number.isFinite(threadId) &&
      Number.isFinite(updatedAt) &&
      Date.now() - updatedAt < ACTIVE_ASK_THREAD_TTL_MS
    ) {
      return `${Path.Home}/${threadId}`;
    }
  } catch {
    window.localStorage.removeItem(ACTIVE_ASK_THREAD_STORAGE_KEY);
  }
  return Path.Home;
};

export default function AskPlusLandingPage() {
  const router = useRouter();
  const homeSidebar = useHomeSidebar();
  const [sending, setSending] = useState(false);
  const [pptEngine, setPptEngine] = useState(defaultAskPlusPptEngine);

  useEffect(() => {
    if (!router.isReady || router.query.new) return;
    let cancelled = false;
    try {
      const lastSessionId = window.localStorage.getItem(
        'askPlus:lastSessionId',
      );
      if (lastSessionId) {
        fetch(`/api/ask-plus/sessions/${encodeURIComponent(lastSessionId)}`)
          .then((response) => {
            if (cancelled) return;
            if (response.ok) {
              router.replace(
                `${Path.HomeAskPlus}/${lastSessionId}`,
                undefined,
                {
                  scroll: false,
                },
              );
              return;
            }
            window.localStorage.removeItem('askPlus:lastSessionId');
          })
          .catch(() => {
            if (!cancelled) {
              window.localStorage.removeItem('askPlus:lastSessionId');
            }
          });
      }
    } catch {
      window.localStorage.removeItem('askPlus:lastSessionId');
    }
    return () => {
      cancelled = true;
    };
  }, [router]);

  const onModeChange = (mode: AskingWorkbenchMode) => {
    if (mode === 'fast') router.push(readLastAskThreadPath());
  };

  const ask = async (
    content: string,
    attachments: AttachmentPayload[] = [],
  ) => {
    if (sending) return;
    setSending(true);
    try {
      const response = await fetch('/api/ask-plus/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: content.slice(0, 50) || '新的深度分析会话',
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '创建深度分析会话失败');
      const sessionId = body.item.id;
      stashAskPlusPendingInitial({
        sessionId,
        content,
        attachments,
        pptEngine,
      });
      window.localStorage.setItem('askPlus:lastSessionId', sessionId);
      router.replace(`${Path.HomeAskPlus}/${sessionId}`, undefined, {
        scroll: false,
      });
    } catch (error: any) {
      message.error(error.message || '创建深度分析会话失败');
      setSending(false);
    }
  };

  const selectCapability = (action: CapabilityAction) => {
    if (action.pptEngine) setPptEngine(action.pptEngine);
  };

  return (
    <SiderLayout
      loading={false}
      sidebar={homeSidebar}
      mobileSidebarMode="hidden"
    >
      <AskingWorkbenchModeBar
        mode="analyst"
        title="新的深度分析"
        onModeChange={onModeChange}
        variant="goose"
      />
      <GooseLikeThreadSurface>
        <GooseLikeEmptyState aria-label="深度分析就绪" showMark={false} />
      </GooseLikeThreadSurface>
      <GooseLikeComposerDock
        processing={sending}
        processingLabel="正在创建会话"
      >
        <PromptInput
          question=""
          isProcessing={sending}
          onAsk={ask}
          inputProps={{
            placeholder: '使用当前项目的大模型、文件和工具进行深度分析',
          }}
          enableAttachments
          enableCapabilityMenu
          onSelectCapability={selectCapability}
          variant="goose"
        />
      </GooseLikeComposerDock>
    </SiderLayout>
  );
}
