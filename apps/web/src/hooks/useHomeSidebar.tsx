import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { Path } from '@/utils/enum';
import useAppContext from '@/hooks/useAppContext';
import { hasFunctionalModule } from '@/lib/functionalModules';
import {
  getAskPlusSessionWorkStatus,
  isAskPlusSessionRunning,
} from '@/utils/askPlusSessionStatus';
import { isQuickAskThreadRunning } from '@/utils/quickAskThreadListState';
import { shouldPollAskPlusSessionsSoon } from '@/utils/askPlusSessionRefresh';
import {
  useDeleteThreadMutation,
  useThreadsQuery,
  useUpdateThreadMutation,
} from '@/apollo/client/graphql/home.generated';
import {
  AskPlusSidebarSession,
  mergeAskPlusSidebarSession,
} from '@/utils/askPlusSidebarSessions';

type SidebarThread = AskPlusSidebarSession;

let cachedThreads: SidebarThread[] = [];
let cachedAskPlusSessions: SidebarThread[] = [];
let askPlusSessionsLoaded = false;
let askPlusSessionsLoadedAt = 0;
let askPlusSessionsRequest: Promise<void> | null = null;
let askPlusSessionsRequestVersion = 0;
let sidebarCacheVersion = 0;
const askPlusSessionSubscribers = new Set<
  (sessions: SidebarThread[]) => void
>();

const ASK_PLUS_SESSION_CACHE_TTL_MS = 20_000;

const publishAskPlusSessions = (sessions: SidebarThread[]) => {
  cachedAskPlusSessions = sessions;
  askPlusSessionsLoaded = true;
  askPlusSessionsLoadedAt = Date.now();
  askPlusSessionSubscribers.forEach((subscriber) => subscriber(sessions));
};

const clearSidebarCaches = () => {
  sidebarCacheVersion += 1;
  cachedThreads = [];
  cachedAskPlusSessions = [];
  askPlusSessionsLoaded = false;
  askPlusSessionsLoadedAt = 0;
  askPlusSessionsRequest = null;
  askPlusSessionsRequestVersion = sidebarCacheVersion;
  askPlusSessionSubscribers.forEach((subscriber) => subscriber([]));
};

const normalizeAskPlusTitle = (value: string) =>
  value === '新的分析助手会话' ? '新的深度分析会话' : value;

export default function useHomeSidebar() {
  const router = useRouter();
  const isAskPlusRoute = router.pathname.startsWith(Path.HomeAskPlus);
  const { data: appContext } = useAppContext();
  const canUseAsk = hasFunctionalModule(
    appContext?.permissions?.modules || [],
    'ask',
  );
  const [askPlusSessions, setAskPlusSessions] = useState<SidebarThread[]>(
    cachedAskPlusSessions,
  );
  const { data, previousData, refetch } = useThreadsQuery({
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first',
    returnPartialData: true,
    skip: !canUseAsk,
  });
  const [updateThread] = useUpdateThreadMutation({
    onError: (error) => console.error(error),
  });
  const [deleteThread] = useDeleteThreadMutation({
    onError: (error) => console.error(error),
  });

  const threadSource = data?.threads || previousData?.threads || null;

  const threads = useMemo(() => {
    if (!canUseAsk) return [];
    if (!threadSource) return cachedThreads;
    return threadSource.map((thread) => ({
      id: thread.id.toString(),
      name: thread.summary,
      workStatus: thread.workStatus,
      isRunning: Boolean(thread.isRunning),
    }));
  }, [canUseAsk, threadSource]);

  useEffect(() => {
    if (threadSource) cachedThreads = threads;
  }, [threadSource, threads]);

  const refetchAskPlusSessions = async (force = false) => {
    if (!canUseAsk) {
      setAskPlusSessions([]);
      return;
    }
    if (
      !force &&
      askPlusSessionsLoaded &&
      Date.now() - askPlusSessionsLoadedAt < ASK_PLUS_SESSION_CACHE_TTL_MS
    ) {
      setAskPlusSessions(cachedAskPlusSessions);
      return;
    }
    if (
      askPlusSessionsRequest &&
      askPlusSessionsRequestVersion === sidebarCacheVersion
    ) {
      await askPlusSessionsRequest;
      setAskPlusSessions(cachedAskPlusSessions);
      return;
    }
    const requestVersion = sidebarCacheVersion;
    const request = (async () => {
      try {
        const response = await fetch('/api/ask-plus/sessions');
        const body = await response.json().catch(() => ({}));
        if (requestVersion === sidebarCacheVersion) {
          publishAskPlusSessions(
            (body.items || []).map((session) => ({
              id: session.id,
              name: normalizeAskPlusTitle(session.title),
              status: session.status,
              runtimeStatus: session.runtime_status,
              workStatus: getAskPlusSessionWorkStatus(session),
              isRunning: isAskPlusSessionRunning(session),
              sessionKind:
                String(session.sessionKind || session.session_kind || '') ||
                null,
            })),
          );
        }
      } finally {
        if (askPlusSessionsRequest === request) {
          askPlusSessionsRequest = null;
        }
      }
    })();
    askPlusSessionsRequest = request;
    askPlusSessionsRequestVersion = requestVersion;
    await askPlusSessionsRequest;
  };

  const refreshAskPlusSessionsForRoute = async (force = false) => {
    if (!force && !isAskPlusRoute && askPlusSessionsLoaded) {
      setAskPlusSessions(cachedAskPlusSessions);
      return;
    }
    await refetchAskPlusSessions(force);
  };

  useEffect(() => {
    if (!canUseAsk) {
      setAskPlusSessions([]);
      return undefined;
    }
    const subscriber = (sessions: SidebarThread[]) => {
      setAskPlusSessions(sessions);
    };
    const onProjectSwitched = () => {
      clearSidebarCaches();
      setAskPlusSessions([]);
      refetchAskPlusSessions(true).catch((error) => console.error(error));
      refetch();
    };
    askPlusSessionSubscribers.add(subscriber);
    if (askPlusSessionsLoaded) setAskPlusSessions(cachedAskPlusSessions);
    refreshAskPlusSessionsForRoute().catch((error) => console.error(error));
    window.addEventListener('askone:project-switched', onProjectSwitched);
    return () => {
      askPlusSessionSubscribers.delete(subscriber);
      window.removeEventListener('askone:project-switched', onProjectSwitched);
    };
  }, [canUseAsk, isAskPlusRoute, refetch]);

  useEffect(() => {
    if (!canUseAsk) return undefined;
    if (!shouldPollAskPlusSessionsSoon(askPlusSessions)) return undefined;
    const timer = window.setInterval(() => {
      refetchAskPlusSessions(true).catch((error) => console.error(error));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [canUseAsk, askPlusSessions]);

  useEffect(() => {
    if (!canUseAsk) return undefined;
    if (!threads.some(isQuickAskThreadRunning)) return undefined;
    const timer = window.setInterval(() => {
      refetch().catch((error) => console.error(error));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [canUseAsk, threads, refetch]);

  const onSelect = (selectKeys: string[]) => {
    const nextPath = `${Path.Home}/${selectKeys[0]}`;
    if (router.asPath === nextPath) return;
    router.push(nextPath, undefined, { scroll: false });
  };

  const onRename = async (id: string, newName: string) => {
    await updateThread({
      variables: { where: { id: Number(id) }, data: { summary: newName } },
    });
    refetch();
  };

  const onDelete = async (id) => {
    await deleteThread({ variables: { where: { id: Number(id) } } });
    refetch();
  };

  const onCreate = () => {
    const nextPath = `${Path.Home}?new=${Date.now()}`;
    if (router.asPath === nextPath) return;
    router.push(nextPath, undefined, { scroll: false });
  };

  const onCreateAskPlus = async () => {
    router.push(`${Path.HomeAskPlus}?new=${Date.now()}`, undefined, {
      scroll: false,
    });
  };

  const onSelectAskPlus = (id: string) => {
    const nextPath = `${Path.HomeAskPlus}/${id}`;
    if (router.asPath === nextPath) return;
    router.push(nextPath, undefined, { scroll: false });
  };

  const onDeleteAskPlus = async (id: string) => {
    const response = await fetch(`/api/ask-plus/sessions/${id}`, {
      method: 'DELETE',
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(body.error || '深度分析会话删除失败');
    }
    publishAskPlusSessions(
      cachedAskPlusSessions.filter((session) => session.id !== id),
    );
    await refetchAskPlusSessions(true);
  };

  const onRenameAskPlus = async (id: string, newName: string) => {
    const title = newName.trim();
    if (!title) return;
    const response = await fetch(`/api/ask-plus/sessions/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || '深度分析会话重命名失败');
    await refetchAskPlusSessions(true);
  };

  const markAskPlusSessionRunning = (id: string, name?: string) => {
    const sessionName =
      normalizeAskPlusTitle(name || '') ||
      cachedAskPlusSessions.find((session) => session.id === id)?.name ||
      '深度分析会话';
    publishAskPlusSessions(
      mergeAskPlusSidebarSession(cachedAskPlusSessions, {
        id,
        name: sessionName,
        workStatus: 'RUNNING',
        isRunning: true,
      }),
    );
  };

  const refetchAskThreads = async () => {
    if (!canUseAsk) return;
    await refetch();
  };

  return {
    data: {
      threads: canUseAsk ? threads : [],
      askPlusSessions: canUseAsk ? askPlusSessions : [],
    },
    onSelect,
    onRename,
    onDelete,
    onCreate,
    onCreateAskPlus,
    onSelectAskPlus,
    onDeleteAskPlus,
    onRenameAskPlus,
    markAskPlusSessionRunning,
    refetchAskThreads,
    refetch: async () => {
      if (!canUseAsk) return;
      await refetchAskThreads();
      await refetchAskPlusSessions(true);
    },
  };
}
