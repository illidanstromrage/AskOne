import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useParams } from 'next/navigation';
import styled from 'styled-components';
import { Button, Input, Modal, message } from 'antd';
import { Path } from '@/utils/enum';
import useAppContext from '@/hooks/useAppContext';
import { hasFunctionalModule } from '@/lib/functionalModules';
import FundViewOutlined from '@ant-design/icons/FundViewOutlined';
import FunctionOutlined from '@ant-design/icons/FunctionOutlined';
import ApartmentOutlined from '@ant-design/icons/ApartmentOutlined';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import EditOutlined from '@ant-design/icons/EditOutlined';
import BarChartOutlined from '@ant-design/icons/BarChartOutlined';
import { InstructionsSVG } from '@/utils/svgs';
import {
  useCreateDashboardMutation,
  useDashboardsQuery,
  useUpdateDashboardMutation,
} from '@/apollo/client/graphql/dashboard.generated';
import SidebarTree, {
  StyledTreeNodeLink,
  useSidebarTreeState,
} from './SidebarTree';
import ThreadTree, { ThreadData } from './home/ThreadTree';

type ThreadGroupKey = 'ask' | 'askPlus';

type ThreadGroupCollapsedState = Record<ThreadGroupKey, boolean>;

const THREAD_GROUP_COLLAPSED_STORAGE_KEY =
  'askone:home-sidebar-thread-groups-collapsed';

const defaultThreadGroupCollapsed: ThreadGroupCollapsedState = {
  ask: false,
  askPlus: false,
};

const readThreadGroupCollapsedState = (): ThreadGroupCollapsedState => {
  if (typeof window === 'undefined') return defaultThreadGroupCollapsed;
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(THREAD_GROUP_COLLAPSED_STORAGE_KEY) || '{}',
    );
    return {
      ask: Boolean(saved.ask),
      askPlus: Boolean(saved.askPlus),
    };
  } catch {
    window.localStorage.removeItem(THREAD_GROUP_COLLAPSED_STORAGE_KEY);
    return defaultThreadGroupCollapsed;
  }
};

const writeThreadGroupCollapsedState = (state: ThreadGroupCollapsedState) => {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(
    THREAD_GROUP_COLLAPSED_STORAGE_KEY,
    JSON.stringify(state),
  );
};

export interface Props {
  data: {
    threads: ThreadData[];
    askPlusSessions?: ThreadData[];
  };
  onSelect: (selectKeys) => void;
  onDelete: (id: string) => Promise<void>;
  onRename: (id: string, newName: string) => Promise<void>;
  onCreate?: () => void;
  onCreateAskPlus?: () => Promise<void>;
  onSelectAskPlus?: (id: string) => void;
  onDeleteAskPlus?: (id: string) => Promise<void>;
  onRenameAskPlus?: (id: string, newName: string) => Promise<void>;
}

export const StyledSidebarTree = styled(SidebarTree)`
  .adm-treeNode {
    &.adm-treeNode__thread {
      padding: 0px 16px 0px 4px !important;

      .ant-tree-title {
        flex-grow: 1;
        display: inline-flex;
        align-items: center;
        span:first-child,
        .adm-treeTitle__title {
          flex-grow: 1;
        }
      }
    }
  }
`;

export default function Home(props: Props) {
  const data =
    props.data && 'threads' in props.data ? props.data : { threads: [] };
  const onSelect = props.onSelect || (() => {});
  const onRename = props.onRename || (async () => {});
  const onDelete = props.onDelete || (async () => {});
  const onCreate = props.onCreate;
  const onCreateAskPlus = props.onCreateAskPlus || (async () => {});
  const onSelectAskPlus = props.onSelectAskPlus || (() => {});
  const onDeleteAskPlus = props.onDeleteAskPlus || (async () => {});
  const onRenameAskPlus = props.onRenameAskPlus || (async () => {});
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const { data: appContext } = useAppContext();
  const functionalModules = appContext?.permissions?.modules || [];
  const canUseDashboard = hasFunctionalModule(functionalModules, 'dashboard');
  const canUseModeling = hasFunctionalModule(functionalModules, 'modeling');
  const canUseKnowledge = hasFunctionalModule(functionalModules, 'knowledge');
  const { threads, askPlusSessions = [] } = data;
  const selectedDashboardId = Number(router.query.dashboardId);
  const { data: dashboardsResult } = useDashboardsQuery({
    skip: !canUseDashboard,
  });
  const dashboards = dashboardsResult?.dashboards || [];
  const [renamingDashboardId, setRenamingDashboardId] = useState<number | null>(
    null,
  );
  const [renamingDashboardName, setRenamingDashboardName] = useState('');
  const [threadGroupCollapsed, setThreadGroupCollapsed] =
    useState<ThreadGroupCollapsedState>(defaultThreadGroupCollapsed);
  const [createDashboard] = useCreateDashboardMutation({
    refetchQueries: ['Dashboards'],
    onCompleted: (result) => {
      const id = result.createDashboard.id;
      message.success('运营看板已创建');
      router.push(
        {
          pathname: Path.HomeDashboard,
          query: { dashboardId: id },
        },
        undefined,
        { scroll: false, shallow: true },
      );
    },
    onError: (error) => message.error(error.message || '创建运营看板失败'),
  });
  const [updateDashboard, { loading: isUpdatingDashboard }] =
    useUpdateDashboardMutation({
      refetchQueries: ['Dashboards'],
      onCompleted: () => {
        message.success('运营看板已重命名');
        setRenamingDashboardId(null);
        setRenamingDashboardName('');
      },
      onError: (error) => message.error(error.message || '重命名运营看板失败'),
    });

  const { treeSelectedKeys, setTreeSelectedKeys } = useSidebarTreeState();
  const isAskPlusRoute = router.pathname.startsWith(Path.HomeAskPlus);
  const isReportsRoute = router.pathname.startsWith(Path.HomeReports);
  const isAskHistoryRoute =
    router.pathname.startsWith(Path.Home) &&
    router.pathname !== Path.HomeDashboard &&
    !isReportsRoute &&
    !isAskPlusRoute;
  const activeHistoryGroup: ThreadGroupKey | null = isAskPlusRoute
    ? 'askPlus'
    : isAskHistoryRoute
      ? 'ask'
      : null;

  useEffect(() => {
    params?.id && setTreeSelectedKeys([params.id] as string[]);
  }, [params?.id]);

  useEffect(() => {
    const saved = { ...readThreadGroupCollapsedState() };
    if (activeHistoryGroup) saved[activeHistoryGroup] = false;
    setThreadGroupCollapsed(saved);
  }, []);

  useEffect(() => {
    if (!activeHistoryGroup) return;
    setThreadGroupCollapsed((previous) =>
      previous[activeHistoryGroup]
        ? { ...previous, [activeHistoryGroup]: false }
        : previous,
    );
  }, [activeHistoryGroup, router.query.id]);

  const toggleThreadGroupCollapsed = (group: ThreadGroupKey) => {
    setThreadGroupCollapsed((previous) => {
      const next = {
        ...previous,
        [group]: !previous[group],
      };
      writeThreadGroupCollapsedState(next);
      return next;
    });
  };

  const onDeleteThread = async (threadId: string) => {
    try {
      await onDelete(threadId);
      if (params?.id == threadId) {
        router.push(Path.Home);
      }
    } catch (error) {
      console.error(error);
    }
  };

  const onDeleteAskPlusSession = async (sessionId: string) => {
    try {
      await onDeleteAskPlus(sessionId);
      if (
        router.pathname.startsWith(Path.HomeAskPlus) &&
        String(router.query.id || '') === sessionId
      ) {
        router.push(Path.Home);
      }
    } catch (error: any) {
      message.error(error?.message || '深度分析会话删除失败');
    }
  };

  const onTreeSelect = (selectedKeys: React.Key[], _info: any) => {
    // prevent deselected
    if (selectedKeys.length === 0) return;

    setTreeSelectedKeys(selectedKeys);
    onSelect(selectedKeys);
  };

  const onCreateDashboard = async () => {
    await createDashboard({
      variables: {
        data: {
          name: `运营看板 ${dashboards.length + 1}`,
        },
      },
    });
  };

  const onOpenRenameDashboard = (dashboard: { id: number; name: string }) => {
    setRenamingDashboardId(dashboard.id);
    setRenamingDashboardName(dashboard.name);
  };

  const onRenameDashboard = async () => {
    const name = renamingDashboardName.trim();
    if (!renamingDashboardId || !name) {
      message.warning('请输入运营看板名称');
      return;
    }
    await updateDashboard({
      variables: {
        where: { id: renamingDashboardId },
        data: { name },
      },
    });
  };

  if (router.pathname === Path.HomeDashboard) {
    return (
      <>
        <DashboardSectionHeader>
          <span>运营看板</span>
          <Button
            type="text"
            size="small"
            icon={<PlusOutlined />}
            onClick={onCreateDashboard}
          />
        </DashboardSectionHeader>
        {dashboards.map((dashboard) => {
          const isSelected = selectedDashboardId
            ? selectedDashboardId === dashboard.id
            : dashboard.id === dashboards[0]?.id;
          return (
            <DashboardTreeNode key={dashboard.id}>
              <StyledTreeNodeLink
                className={clsx({
                  'adm-treeNode--selected': isSelected,
                })}
                href={{
                  pathname: Path.HomeDashboard,
                  query: { dashboardId: dashboard.id },
                }}
                scroll={false}
                shallow
              >
                <FundViewOutlined className="mr-2" />
                <span className="text-medium">{dashboard.name}</span>
              </StyledTreeNodeLink>
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                onClick={() => onOpenRenameDashboard(dashboard)}
              />
            </DashboardTreeNode>
          );
        })}
        <Modal
          title="重命名运营看板"
          visible={!!renamingDashboardId}
          confirmLoading={isUpdatingDashboard}
          okText="保存"
          cancelText="取消"
          onOk={onRenameDashboard}
          onCancel={() => setRenamingDashboardId(null)}
        >
          <Input
            autoFocus
            value={renamingDashboardName}
            maxLength={50}
            placeholder="请输入运营看板名称"
            onChange={(event) => setRenamingDashboardName(event.target.value)}
            onPressEnter={onRenameDashboard}
          />
        </Modal>
      </>
    );
  }

  return (
    <>
      {canUseModeling && (
        <StyledTreeNodeLink
          className={clsx({
            'adm-treeNode--selected': router.pathname === Path.Modeling,
          })}
          href={`${Path.Modeling}?readonly=1`}
        >
          <ApartmentOutlined className="mr-2" />
          <span className="text-medium">数据模型</span>
        </StyledTreeNodeLink>
      )}
      {canUseKnowledge && (
        <>
          <StyledTreeNodeLink
            className={clsx({
              'adm-treeNode--selected':
                router.pathname === Path.KnowledgeInstructions,
            })}
            href={Path.KnowledgeInstructions}
          >
            <InstructionsSVG className="mr-2" />
            <span className="text-medium">业务术语</span>
          </StyledTreeNodeLink>
          <StyledTreeNodeLink
            className={clsx({
              'adm-treeNode--selected':
                router.pathname === Path.KnowledgeQuestionSQLPairs,
            })}
            href={Path.KnowledgeQuestionSQLPairs}
          >
            <FunctionOutlined className="mr-2" />
            <span className="text-medium">问题与 SQL</span>
          </StyledTreeNodeLink>
        </>
      )}
      <StyledTreeNodeLink
        className={clsx({
          'adm-treeNode--selected': isReportsRoute,
        })}
        href={Path.HomeReports}
      >
        <BarChartOutlined className="mr-2" />
        <span className="text-medium">智能报表</span>
      </StyledTreeNodeLink>
      <ThreadTree
        threads={threads}
        groupName="通用问数"
        newLabel="新建"
        selectedKeys={isAskPlusRoute ? [] : treeSelectedKeys}
        onSelect={onTreeSelect}
        onRename={onRename}
        onDeleteThread={onDeleteThread}
        onCreate={onCreate}
        collapsed={threadGroupCollapsed.ask}
        onToggleCollapsed={() => toggleThreadGroupCollapsed('ask')}
      />
      <ThreadTree
        threads={askPlusSessions}
        groupName="深度分析"
        newLabel="新建"
        selectedKeys={isAskPlusRoute ? [String(router.query.id || '')] : []}
        onSelect={(keys) => {
          if (keys[0]) onSelectAskPlus(String(keys[0]));
        }}
        onRename={onRenameAskPlus}
        onDeleteThread={onDeleteAskPlusSession}
        onCreate={onCreateAskPlus}
        collapsed={threadGroupCollapsed.askPlus}
        onToggleCollapsed={() => toggleThreadGroupCollapsed('askPlus')}
      />
    </>
  );
}

const DashboardSectionHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 16px 12px 4px;
  padding: 0 10px;
  color: var(--gray-8);
  font-size: 12px;
  font-weight: 600;
`;

const DashboardTreeNode = styled.div`
  position: relative;

  ${StyledTreeNodeLink} {
    padding-right: 44px;
  }

  .ant-btn {
    position: absolute;
    right: 12px;
    top: 50%;
    transform: translateY(-50%);
    opacity: 0;
  }

  &:hover .ant-btn,
  &:focus-within .ant-btn {
    opacity: 1;
  }
`;
