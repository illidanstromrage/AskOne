import dynamic from 'next/dynamic';
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  createRef,
  forwardRef,
  useImperativeHandle,
} from 'react';
import { Button, Form, Modal, Select, message } from 'antd';
import CopyOutlined from '@ant-design/icons/CopyOutlined';
import SwapOutlined from '@ant-design/icons/SwapOutlined';
import styled from 'styled-components';
import GridLayout, { Layout } from 'react-grid-layout';
import { MoreIcon } from '@/utils/icons';
import { MORE_ACTION } from '@/utils/enum';
import { getCompactTime, nextTick } from '@/utils/time';
import { LoadingWrapper } from '@/components/PageLoading';
import { DashboardItemDropdown } from '@/components/diagram/CustomDropdown';
import EditableWrapper, { EditableContext } from '@/components/EditableWrapper';
import { useMutation } from '@apollo/client';
import {
  DashboardItem,
  ItemLayoutInput,
} from '@/apollo/client/graphql/__types__';
import {
  useDashboardsQuery,
  usePreviewItemSqlMutation,
  useUpdateDashboardItemMutation,
} from '@/apollo/client/graphql/dashboard.generated';
import {
  COPY_DASHBOARD_ITEM,
  MOVE_DASHBOARD_ITEM,
} from '@/apollo/client/graphql/dashboard';

import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';

const Chart = dynamic(() => import('@/components/chart'), {
  ssr: false,
});

const StyledDashboardGrid = styled.div`
  flex: 1;
  padding: 16px;

  .react-grid-layout {
    width: 100%;
    height: 100%;
  }

  .adm-pinned-item {
    cursor: grab;
    background-color: white;
    height: 100%;
    border-radius: 4px;
    border: 2px solid transparent;
    box-shadow: rgba(45, 62, 80, 0.12) 0px 1px 5px 0px;
    transition: border-color 0.2s ease;

    &:hover {
      border-color: var(--geekblue-6);
    }
  }

  .adm-pinned-item-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 16px 8px 0 16px;
    * {
      min-width: 0;
    }
  }

  .adm-pinned-item-title {
    font-size: 14px;
    font-weight: 700;
    flex-grow: 1;
  }

  .adm-pinned-actions {
    display: flex;
    gap: 4px;
    align-items: center;
    flex-shrink: 0;
  }

  .adm-pinned-content {
    height: calc(100% - 40px);
    padding: 16px 12px 16px;

    &-overflow {
      overflow: auto;
      height: calc(100% - 18px);
      padding: 8px 12px;
    }

    &-info {
      font-size: 12px;
      color: var(--gray-6);
      text-align: right;
      user-select: none;
    }
  }

  .adm-pinned-item-chart {
    height: 100%;
  }

  .react-grid-placeholder {
    background-color: var(--blue-6);
  }
`;

const TransferModalContent = styled.div`
  .transfer-hero {
    display: flex;
    gap: 12px;
    padding: 12px;
    margin-bottom: 14px;
    background: linear-gradient(135deg, #f4f8ff 0%, #eefaf8 100%);
    border: 1px solid var(--askone-border-subtle);
    border-radius: var(--askone-radius-panel);
  }

  .transfer-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    flex: 0 0 36px;
    color: var(--askone-accent);
    background: #fff;
    border: 1px solid var(--askone-border-subtle);
    border-radius: var(--askone-radius-control);
  }

  .transfer-title {
    color: var(--askone-text-primary);
    font-weight: 650;
  }

  .transfer-desc {
    margin-top: 2px;
    color: var(--askone-text-secondary);
    font-size: 12px;
    line-height: 1.5;
  }

  .transfer-label {
    margin-bottom: 6px;
    color: var(--askone-text-primary);
    font-size: 12px;
    font-weight: 650;
  }

  .transfer-empty {
    margin-top: 8px;
    color: var(--askone-text-muted);
    font-size: 12px;
  }
`;

const GUTTER = 8;
const COLUMN_COUNT = 6;

const calculateLayoutWidth = (itemWidth: number) => {
  return itemWidth * COLUMN_COUNT + GUTTER * COLUMN_COUNT;
};

const calculateColumnSize = (containerWidth: number) => {
  return (containerWidth - GUTTER * COLUMN_COUNT) / COLUMN_COUNT;
};

const getLayoutToGrid = (item: DashboardItem) => {
  return {
    i: item.id.toString(),
    x: item.layout.x,
    y: item.layout.y,
    w: item.layout.w,
    h: item.layout.h,
  };
};

const getLayoutToUpdateItem = (layout: Layout) => {
  return {
    itemId: Number(layout.i),
    x: layout.x,
    y: layout.y,
    w: layout.w,
    h: layout.h,
  };
};

interface Props {
  items: DashboardItem[];
  isSupportCached: boolean;
  onUpdateChange: (layouts: ItemLayoutInput[]) => void;
  onDelete: (id: number) => Promise<void>;
  onTransferred?: () => void;
}

const DashboardGrid = forwardRef(
  (props: Props, ref: React.RefObject<{ onRefreshAll: () => void }>) => {
    const { items, isSupportCached, onUpdateChange, onDelete, onTransferred } =
      props;
    const itemRefs = useRef<{
      [key: string]: React.RefObject<{ onRefresh: () => void }>;
    }>({});
    const $container = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState(250);

    // set up initial item refs
    useEffect(() => {
      items.forEach((item) => {
        itemRefs.current[item.id] = createRef();
      });
    }, [items]);

    useImperativeHandle(
      ref,
      () => ({
        onRefreshAll: () => {
          Object.values(itemRefs.current).forEach((itemRef) => {
            itemRef.current?.onRefresh();
          });
        },
      }),
      [items],
    );

    const layouts = useMemo(() => {
      return items.map((item) => getLayoutToGrid(item));
    }, [items]);

    const getGridItemLayouts = () =>
      items.map((item) => {
        return (
          <div key={item.id}>
            <PinnedItem
              ref={itemRefs.current[item.id]}
              isSupportCached={isSupportCached}
              item={item}
              onDelete={onDelete}
              onTransferred={onTransferred}
            />
          </div>
        );
      });

    useEffect(() => {
      const renderColumnSize = () => {
        if (!$container.current) return;
        const sidebarWidth = 280;
        const padding = 16 * 2;
        const containerWidth = window.innerWidth - sidebarWidth - padding;

        const minContainerWidth = 1024;
        let calculatedWidth = containerWidth;
        if (containerWidth <= minContainerWidth) {
          calculatedWidth = minContainerWidth;
          $container.current.style.minWidth = `${minContainerWidth + padding}px`;
        } else {
          $container.current.style.minWidth = '100%';
        }

        const columnSize = calculateColumnSize(calculatedWidth);
        setSize(columnSize);
      };
      renderColumnSize();
      window.addEventListener('resize', renderColumnSize);
      return () => {
        window.removeEventListener('resize', renderColumnSize);
      };
    }, [$container]);

    const onLayoutChange = (layouts: Layout[]) => {
      onUpdateChange(layouts.map((layout) => getLayoutToUpdateItem(layout)));
    };

    return (
      <StyledDashboardGrid ref={$container}>
        <GridLayout
          layout={layouts}
          cols={COLUMN_COUNT}
          margin={[GUTTER, GUTTER]}
          containerPadding={[0, 0]}
          rowHeight={size}
          width={calculateLayoutWidth(size)}
          onLayoutChange={onLayoutChange}
        >
          {getGridItemLayouts()}
        </GridLayout>
      </StyledDashboardGrid>
    );
  },
);

export default DashboardGrid;

const PinnedItemTitle = (props: { id: number; title: string }) => {
  const { title } = props;
  const [form] = Form.useForm();

  const [updateDashboardItem] = useUpdateDashboardItemMutation({
    onError: (error) => message.error(error.message || '更新看板项标题失败'),
  });

  const handleSave = (dashboardItemId: number, values: { title: string }) => {
    if (values.title === title) return;
    updateDashboardItem({
      variables: {
        where: { id: dashboardItemId },
        data: {
          displayName: values.title.trim(),
        },
      },
    });
  };

  return (
    <EditableContext.Provider value={form}>
      <Form className="d-flex" form={form}>
        <EditableWrapper
          record={props}
          dataIndex="title"
          handleSave={handleSave}
        >
          {title}
        </EditableWrapper>
      </Form>
    </EditableContext.Provider>
  );
};

const PinnedItem = forwardRef(
  (
    props: {
      item: DashboardItem;
      isSupportCached: boolean;
      onDelete: (id: number) => Promise<void>;
      onTransferred?: () => void;
    },
    ref: React.RefObject<{ onRefresh: () => void }>,
  ) => {
    const { item, isSupportCached, onDelete, onTransferred } = props;
    const { detail } = item;
    const [isHideLegend, setIsHideLegend] = useState(true);
    const [forceLoading, setForceLoading] = useState(false);
    const [forceUpdate, setForceUpdate] = useState(0);
    const [transferAction, setTransferAction] = useState<
      'copy' | 'move' | null
    >(null);
    const [targetDashboardId, setTargetDashboardId] = useState<number | null>(
      null,
    );

    useImperativeHandle(
      ref,
      () => ({
        onRefresh: () => {
          previewItemSQL({
            variables: { data: { itemId: item.id, refresh: isSupportCached } },
          });
        },
      }),
      [item.id],
    );

    const [previewItemSQL, previewItemSQLResult] = usePreviewItemSqlMutation({
      onError: (error) => message.error(error.message || '刷新看板项失败'),
    });
    const { data: dashboardsResult } = useDashboardsQuery();
    const [copyDashboardItem, copyDashboardItemResult] = useMutation(
      COPY_DASHBOARD_ITEM,
      {
        refetchQueries: ['Dashboard', 'Dashboards'],
        onCompleted: () => {
          message.success('看板卡片已复制');
          onTransferred?.();
        },
        onError: (error) => message.error(error.message || '复制看板卡片失败'),
      },
    );
    const [moveDashboardItem, moveDashboardItemResult] = useMutation(
      MOVE_DASHBOARD_ITEM,
      {
        refetchQueries: ['Dashboard', 'Dashboards'],
        onCompleted: () => {
          message.success('看板卡片已移动');
          onTransferred?.();
        },
        onError: (error) => message.error(error.message || '移动看板卡片失败'),
      },
    );
    const previewItem = previewItemSQLResult.data?.previewItemSQL;
    const lastRefreshTime =
      previewItem?.cacheOverrodeAt || previewItem?.cacheCreatedAt;

    useEffect(() => {
      previewItemSQL({ variables: { data: { itemId: item.id } } });
    }, [item.id]);

    useEffect(() => {
      setForceLoading(true);
      nextTick(200).then(() => {
        setForceUpdate((prev) => prev + 1);
        setForceLoading(false);
      });
    }, [item.layout]);

    const title = useMemo(() => {
      return item.displayName || item.detail.chartSchema?.title || '';
    }, [item.displayName, item.detail.chartSchema?.title]);

    const onHideLegend = () => {
      setIsHideLegend(!isHideLegend);
      setForceUpdate((prev) => prev + 1);
    };

    const targetDashboardOptions = useMemo(
      () =>
        (dashboardsResult?.dashboards || [])
          .filter((dashboard) => dashboard.id !== item.dashboardId)
          .map((dashboard) => ({
            label: dashboard.name,
            value: dashboard.id,
          })),
      [dashboardsResult?.dashboards, item.dashboardId],
    );

    const openTransferModal = (action: 'copy' | 'move') => {
      setTransferAction(action);
      setTargetDashboardId(targetDashboardOptions[0]?.value || null);
    };

    const closeTransferModal = () => {
      setTransferAction(null);
      setTargetDashboardId(null);
    };

    const submitTransfer = async () => {
      if (!transferAction || !targetDashboardId) {
        message.warning('请选择目标看板');
        return;
      }
      const variables = {
        data: {
          itemId: item.id,
          targetDashboardId,
        },
      };
      if (transferAction === 'copy') {
        await copyDashboardItem({ variables });
      } else {
        await moveDashboardItem({ variables });
      }
      closeTransferModal();
    };

    const onMoreClick = async (action: MORE_ACTION) => {
      if (action === MORE_ACTION.DELETE) {
        await onDelete(item.id);
      } else if (action === MORE_ACTION.REFRESH) {
        previewItemSQL({
          variables: { data: { itemId: item.id, refresh: isSupportCached } },
        });
      } else if (action === MORE_ACTION.HIDE_CATEGORY) {
        onHideLegend();
      } else if (action === MORE_ACTION.COPY_DASHBOARD_ITEM) {
        openTransferModal('copy');
      } else if (action === MORE_ACTION.MOVE_DASHBOARD_ITEM) {
        openTransferModal('move');
      }
    };

    const loading =
      forceLoading ||
      previewItemSQLResult.loading ||
      copyDashboardItemResult.loading ||
      moveDashboardItemResult.loading;

    return (
      <>
        <div className="adm-pinned-item">
          <div className="adm-pinned-item-header">
            <div
              className="adm-pinned-item-title"
              title={title}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <PinnedItemTitle id={item.id} title={title} />
            </div>

            <div className="adm-pinned-actions">
              <DashboardItemDropdown
                onMoreClick={onMoreClick}
                isHideLegend={isHideLegend}
                isSupportCached={isSupportCached}
              >
                <Button
                  className="adm-pinned-more gray-8"
                  type="text"
                  size="small"
                  icon={<MoreIcon />}
                  onMouseDown={(e) => e.stopPropagation()}
                />
              </DashboardItemDropdown>
            </div>
          </div>
          <div className="adm-pinned-content">
            <div className="adm-pinned-content-overflow adm-scrollbar-track">
              <LoadingWrapper loading={loading} tip="加载中...">
                <Chart
                  className="adm-pinned-item-chart"
                  width="100%"
                  height="100%"
                  spec={detail.chartSchema}
                  values={previewItem?.data}
                  forceUpdate={forceUpdate}
                  autoFilter
                  hideActions
                  hideTitle
                  hideLegend={isHideLegend}
                  isPinned
                />
              </LoadingWrapper>
            </div>
            {lastRefreshTime && (
              <div className="adm-pinned-content-info">
                最近刷新：{getCompactTime(lastRefreshTime)}
              </div>
            )}
          </div>
        </div>
        <Modal
          title={transferAction === 'copy' ? '复制卡片' : '移动卡片'}
          visible={Boolean(transferAction)}
          okText={transferAction === 'copy' ? '复制' : '移动'}
          cancelText="取消"
          confirmLoading={loading}
          onOk={submitTransfer}
          onCancel={closeTransferModal}
        >
          <TransferModalContent>
            <div className="transfer-hero">
              <span className="transfer-icon">
                {transferAction === 'copy' ? (
                  <CopyOutlined />
                ) : (
                  <SwapOutlined />
                )}
              </span>
              <div>
                <div className="transfer-title">{title || '看板卡片'}</div>
                <div className="transfer-desc">
                  {transferAction === 'copy'
                    ? '复制会在目标看板生成一张独立卡片，原卡片保持不变。'
                    : '移动会把当前卡片转移到目标看板，原看板不再保留。'}
                </div>
              </div>
            </div>
            <div className="transfer-label">目标运营看板</div>
            <Select
              className="w-100"
              size="large"
              placeholder="选择目标看板"
              value={targetDashboardId}
              options={targetDashboardOptions}
              onChange={setTargetDashboardId}
            />
            {!targetDashboardOptions.length && (
              <div className="transfer-empty">
                你还没有其他运营看板，请先新建看板后再操作。
              </div>
            )}
          </TransferModalContent>
        </Modal>
      </>
    );
  },
);
