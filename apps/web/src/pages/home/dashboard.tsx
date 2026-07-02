import { useMemo, useRef } from 'react';
import { message } from 'antd';
import { Path } from '@/utils/enum';
import { useRouter } from 'next/router';
import SiderLayout from '@/components/layouts/SiderLayout';
import useHomeSidebar from '@/hooks/useHomeSidebar';
import useDrawerAction from '@/hooks/useDrawerAction';
import { LoadingWrapper } from '@/components/PageLoading';
import DashboardGrid from '@/components/pages/home/dashboardGrid';
import EmptyDashboard from '@/components/pages/home/dashboardGrid/EmptyDashboard';
import DashboardHeader from '@/components/pages/home/dashboardGrid/DashboardHeader';
import CacheSettingsDrawer, {
  Schedule,
} from '@/components/pages/home/dashboardGrid/CacheSettingsDrawer';
import {
  useDashboardQuery,
  useCreateDashboardMutation,
  useDeleteDashboardItemMutation,
  useUpdateDashboardItemLayoutsMutation,
  useUpdateDashboardMutation,
  useSetDashboardScheduleMutation,
} from '@/apollo/client/graphql/dashboard.generated';
import { useGetSettingsQuery } from '@/apollo/client/graphql/settings.generated';
import {
  DataSource,
  DataSourceName,
  ItemLayoutInput,
} from '@/apollo/client/graphql/__types__';

const isSupportCachedSettings = (dataSource: DataSource) => {
  // DuckDB not supported, sample dataset as well
  return (
    !dataSource?.sampleDataset && dataSource?.type !== DataSourceName.DUCKDB
  );
};

export default function Dashboard() {
  const router = useRouter();
  const dashboardId = Number(router.query.dashboardId);
  const dashboardWhere = Number.isFinite(dashboardId)
    ? { id: dashboardId }
    : undefined;
  const dashboardGridRef = useRef<{ onRefreshAll: () => void }>(null);
  const homeSidebar = useHomeSidebar();
  const cacheSettingsDrawer = useDrawerAction();
  const { data: settingsResult } = useGetSettingsQuery();
  const settings = settingsResult?.settings;
  const isSupportCached = useMemo(
    () => isSupportCachedSettings(settings?.dataSource),
    [settings?.dataSource],
  );

  const {
    data,
    loading,
    refetch,
    updateQuery: updateDashboardQuery,
  } = useDashboardQuery({
    variables: { where: dashboardWhere },
    fetchPolicy: 'cache-and-network',
    onError: (error) => {
      message.error(
        error.message || '运营看板加载失败，请先确认已完成数据源配置。',
      );
      router.push(Path.Home);
    },
  });
  const dashboardItems = useMemo(
    () => data?.dashboard?.items || [],
    [data?.dashboard?.items],
  );

  const [setDashboardSchedule] = useSetDashboardScheduleMutation({
    refetchQueries: ['Dashboard', 'Dashboards'],
    onCompleted: () => {
      message.success('看板缓存刷新计划已更新');
    },
    onError: (error) => message.error(error.message || '更新看板刷新计划失败'),
  });

  const [createDashboard] = useCreateDashboardMutation({
    refetchQueries: ['Dashboards'],
    onCompleted: (result) => {
      message.success('运营看板已创建');
      const id = result.createDashboard.id;
      router.push(
        { pathname: Path.HomeDashboard, query: { dashboardId: id } },
        undefined,
        { scroll: false, shallow: true },
      );
    },
    onError: (error) => message.error(error.message || '创建运营看板失败'),
  });

  const [updateDashboard] = useUpdateDashboardMutation({
    refetchQueries: ['Dashboard', 'Dashboards'],
    onCompleted: () => message.success('运营看板标题已更新'),
    onError: (error) => message.error(error.message || '更新运营看板失败'),
  });

  const [updateDashboardItemLayouts] = useUpdateDashboardItemLayoutsMutation({
    onError: () => {
      message.error('保存看板布局失败');
    },
  });
  const [deleteDashboardItem] = useDeleteDashboardItemMutation({
    onError: (error) => message.error(error.message || '删除看板项失败'),
    onCompleted: (_, query) => {
      message.success('看板项已删除');
      onRemoveDashboardItemFromQueryCache(query.variables.where.id);
    },
  });

  const onRemoveDashboardItemFromQueryCache = (id: number) => {
    updateDashboardQuery((prev) => {
      return {
        ...prev,
        dashboard: {
          ...prev.dashboard,
          items: prev?.dashboard?.items?.filter((item) => item.id !== id) || [],
        },
      };
    });
  };

  const onUpdateChange = async (layouts: ItemLayoutInput[]) => {
    if (layouts && layouts.length > 0) {
      await updateDashboardItemLayouts({ variables: { data: { layouts } } });
    }
  };

  const onDelete = async (id: number) => {
    await deleteDashboardItem({ variables: { where: { id } } });
  };

  return (
    <SiderLayout loading={false} color="gray-3" sidebar={homeSidebar}>
      <LoadingWrapper loading={loading}>
        <>
          <EmptyDashboard show={dashboardItems.length === 0}>
            <DashboardHeader
              title={data?.dashboard?.name}
              isSupportCached={isSupportCached}
              schedule={data?.dashboard?.schedule as Schedule}
              nextScheduleTime={data?.dashboard?.nextScheduledAt}
              onCreateDashboard={async () => {
                await createDashboard({
                  variables: {
                    data: {
                      name: `运营看板 ${Date.now().toString().slice(-4)}`,
                    },
                  },
                });
              }}
              onRenameDashboard={async (name) => {
                if (!data?.dashboard?.id) return;
                await updateDashboard({
                  variables: {
                    where: { id: data.dashboard.id },
                    data: { name },
                  },
                });
              }}
              onCacheSettings={() => {
                cacheSettingsDrawer.openDrawer({
                  cacheEnabled: data?.dashboard?.cacheEnabled,
                  schedule: data?.dashboard?.schedule,
                });
              }}
              onRefreshAll={() => {
                dashboardGridRef?.current?.onRefreshAll();
              }}
            />
            <DashboardGrid
              ref={dashboardGridRef}
              items={dashboardItems}
              isSupportCached={isSupportCached}
              onUpdateChange={onUpdateChange}
              onDelete={onDelete}
              onTransferred={() => {
                refetch();
                homeSidebar.refetch();
              }}
            />
          </EmptyDashboard>
          {isSupportCached && (
            <CacheSettingsDrawer
              {...cacheSettingsDrawer.state}
              onClose={cacheSettingsDrawer.closeDrawer}
              onSubmit={async (values) => {
                await setDashboardSchedule({
                  variables: {
                    data: {
                      ...values,
                      dashboardId: data?.dashboard?.id,
                    },
                  },
                });
              }}
            />
          )}
        </>
      </LoadingWrapper>
    </SiderLayout>
  );
}
