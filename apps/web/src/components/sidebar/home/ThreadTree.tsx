import { useMemo } from 'react';
import styled from 'styled-components';
import { DataNode } from 'antd/lib/tree';
import { Path } from '@/utils/enum';
import { useRouter } from 'next/navigation';
import DownOutlined from '@ant-design/icons/DownOutlined';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import RightOutlined from '@ant-design/icons/RightOutlined';
import SidebarTree, {
  sidebarCommonStyle,
} from '@/components/sidebar/SidebarTree';
import {
  createTreeGroupNode,
  GroupActionButton,
} from '@/components/sidebar/utils';
import TreeTitle from './TreeTitle';

const StyledSidebarTree = styled(SidebarTree)`
  ${sidebarCommonStyle}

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

      .adm-sessionRunningIndicator {
        flex: 0 0 auto;
        width: 7px;
        height: 7px;
        margin-left: 6px;
        background: #1677ff;
        border-radius: 50%;
        box-shadow: 0 0 0 4px rgba(22, 119, 255, 0.12);
        animation: askone-session-pulse 1.6s ease-in-out infinite;
        vertical-align: middle;
      }

      .adm-sessionQueuedIndicator {
        flex: 0 0 auto;
        margin-left: 4px;
        color: var(--gray-7);
        font-size: 10px;
        line-height: 14px;
      }

      .adm-sessionFeatureBadge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 18px;
        margin-left: 6px;
        padding: 0 6px;
        color: #0958d9;
        background: #e6f4ff;
        border: 1px solid #bae0ff;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 600;
        line-height: 16px;
      }

      .adm-threadGroupToggle.ant-btn {
        width: 18px;
        min-width: 18px;
        height: 18px;
        padding: 0;
        border-radius: 5px;
      }

      .adm-threadGroupToggle .anticon {
        font-size: 10px;
      }
    }
  }

  @keyframes askone-session-pulse {
    0%,
    100% {
      opacity: 0.58;
      transform: scale(0.92);
    }
    50% {
      opacity: 1;
      transform: scale(1);
    }
  }
`;

export interface ThreadData {
  id: string;
  name: string;
  workStatus?: string | null;
  isRunning?: boolean;
  sessionKind?: string | null;
}

interface Props {
  threads: ThreadData[];
  selectedKeys: React.Key[];
  onSelect: (selectKeys: React.Key[], info: any) => void;
  onRename: (id: string, newName: string) => Promise<void>;
  onDeleteThread: (id: string) => Promise<void>;
  groupName?: string;
  newLabel?: string;
  onCreate?: () => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

export default function ThreadTree(props: Props) {
  const router = useRouter();
  const {
    threads = [],
    selectedKeys,
    onSelect,
    onRename,
    onDeleteThread,
    groupName = '对话',
    newLabel = '新建',
    onCreate = () => router.push(Path.Home),
    collapsed = false,
    onToggleCollapsed,
  } = props;

  const getThreadGroupNode = createTreeGroupNode({
    groupName,
    groupKey: 'threads',
    actions: [
      {
        key: 'toggle-thread-group',
        render: () => (
          <GroupActionButton
            className="adm-threadGroupToggle"
            aria-label={collapsed ? `展开${groupName}` : `收起${groupName}`}
            size="small"
            icon={collapsed ? <RightOutlined /> : <DownOutlined />}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onToggleCollapsed?.();
            }}
          />
        ),
      },
      {
        key: 'new-thread',
        render: () => (
          <GroupActionButton
            size="small"
            icon={<PlusOutlined />}
            onClick={onCreate}
          >
            {newLabel}
          </GroupActionButton>
        ),
      },
    ],
  });

  const tree = useMemo<DataNode[]>(() => {
    const nextTree = getThreadGroupNode({
      quotaUsage: threads.length,
      children: threads.map((thread) => {
        const nodeKey = thread.id;

        return {
          className: 'adm-treeNode adm-treeNode__thread',
          id: nodeKey,
          isLeaf: true,
          key: nodeKey,
          title: (
            <TreeTitle
              id={nodeKey}
              title={thread.name}
              suffix={
                <>
                  {thread.sessionKind === 'intelligent_report' ? (
                    <span
                      className="adm-sessionFeatureBadge"
                      title="智能报表会话"
                    >
                      报表
                    </span>
                  ) : null}
                  {thread.workStatus === 'QUEUED' ? (
                    <span className="adm-sessionQueuedIndicator">排队中</span>
                  ) : thread.isRunning ? (
                    <span
                      className="adm-sessionRunningIndicator"
                      title="运行中"
                    />
                  ) : null}
                </>
              }
              onRename={onRename}
              onDelete={onDeleteThread}
            />
          ),
        };
      }),
    });

    return collapsed ? nextTree.slice(0, 1) : nextTree;
  }, [collapsed, getThreadGroupNode, onDeleteThread, onRename, threads]);

  return (
    <StyledSidebarTree
      treeData={tree}
      selectedKeys={selectedKeys}
      onSelect={onSelect}
    />
  );
}
