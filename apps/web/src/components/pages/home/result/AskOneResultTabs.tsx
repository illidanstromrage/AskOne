import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Input, Modal, Select, Space, Tabs, message } from 'antd';
import AppstoreFilled from '@ant-design/icons/AppstoreFilled';
import CheckCircleFilled from '@ant-design/icons/CheckCircleFilled';
import CodeFilled from '@ant-design/icons/CodeFilled';
import styled, { css } from 'styled-components';
import ResultTabTitle from '@/components/pages/home/result/ResultTabTitle';
import ResultTabsShell from '@/components/pages/home/result/ResultTabsShell';
import {
  buildDefaultChartSchema,
  collectAskOneArtifacts,
  getDefaultViewName,
  normalizeSqlText,
} from '@/components/pages/home/result/AskOneResultUtils';
import { buildPreviewDataFromRecords } from '@/components/pages/home/result/ResultDataUtils';
import { getAskPlusResultSavedState } from '@/utils/askPlusResultArtifacts';
import { isDataPreviewIntent } from '@/utils/askPreviewIntent';
import { getDefaultResultTabKey } from '@/utils/askResultTabSelection';

export { collectAskOneArtifacts } from '@/components/pages/home/result/AskOneResultUtils';

export type AskOneResultDisplayVariant = 'default' | 'goose';

const ResultTabLoading = () => (
  <div style={{ padding: 12, color: '#7a828d' }}>加载结果组件...</div>
);

const AskOneAdjustSqlModal = dynamic(
  () => import('@/components/pages/home/result/AskOneAdjustSqlModal'),
  { ssr: false },
);

const AskOneChartEditModal = dynamic(
  () => import('@/components/pages/home/result/AskOneChartEditModal'),
  { ssr: false },
);

const AskOneChartResultTab = dynamic(
  () => import('@/components/pages/home/result/AskOneChartResultTab'),
  { ssr: false, loading: ResultTabLoading },
);

const AskOneDataResultTab = dynamic(
  () => import('@/components/pages/home/result/AskOneDataResultTab'),
  { ssr: false, loading: ResultTabLoading },
);

const AskOneSqlResultTab = dynamic(
  () => import('@/components/pages/home/result/AskOneSqlResultTab'),
  { ssr: false, loading: ResultTabLoading },
);

const ResultSqlPanel = dynamic(
  () => import('@/components/pages/home/result/ResultSqlPanel'),
  { ssr: false },
);

const InsightTabs = styled(ResultTabsShell)<{
  $variant?: AskOneResultDisplayVariant;
}>`
  margin-top: 12px;
  white-space: normal;

  .ant-tabs-content-holder {
    background: #fff;
    border: 1px solid var(--portal-border);
    border-top: 0;
    border-radius: 0 0 8px 8px;
  }

  .ant-tabs-tabpane {
    padding: 16px;
  }

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      overflow: hidden;
      margin-top: 14px;
      background: #ffffff;
      border: 1px solid #e3e6ea;
      border-radius: 8px;

      .ant-tabs-nav {
        min-height: 42px;
        margin: 0;
        padding: 0 12px;
        background: #fbfbfa;
        border-bottom: 1px solid #e3e6ea;
      }

      .ant-tabs-nav::before {
        border-bottom: 0;
      }

      .ant-tabs-tab {
        margin: 0 16px 0 0;
        padding: 10px 0;
        color: #606c7a;
        font-size: 12px;
      }

      .ant-tabs-tab + .ant-tabs-tab {
        margin-left: 0;
      }

      .ant-tabs-tab-active .ant-typography {
        color: #2f343b;
      }

      .ant-tabs-ink-bar {
        height: 2px;
        background: #2f343b;
        border-radius: 999px;
      }

      .ant-tabs-content-holder {
        background: #ffffff;
        border: 0;
        border-radius: 0 0 8px 8px;
      }

      .ant-tabs-tabpane {
        padding: 12px;
      }

      .ant-tag {
        margin-inline-end: 0;
        border-radius: 999px;
        font-size: 11px;
        line-height: 18px;
      }

      .ant-btn {
        border-radius: 6px;
      }

      .ant-btn-link,
      .ant-btn-text {
        color: #3f434b;
      }

      [data-askone-sql-tab-variant='goose'] .text-family-base {
        min-height: 34px;
        background: #fbfbfa;
        border-color: #e3e6ea;
        border-radius: 8px 8px 0 0;
      }

      [data-askone-sql-tab-variant='goose'] .adm_code-block {
        border-color: #e3e6ea;
        border-radius: 0 0 8px 8px;
      }

      [data-askone-data-tab-variant='goose'] .askone-result-table {
        border: 1px solid #e3e6ea;
        border-radius: 8px;
      }

      [data-askone-data-tab-variant='goose'] .askone-result-table .ant-table {
        border-radius: 8px;
      }

      [data-askone-data-tab-variant='goose']
        .askone-result-table
        .ant-table-container {
        border-radius: 8px;
      }

      [data-askone-data-tab-variant='goose']
        .askone-result-table
        .ant-table-thead
        > tr
        > th {
        color: #606c7a;
        font-weight: 600;
        background: #fbfbfa;
        border-bottom-color: #e3e6ea;
      }

      [data-askone-data-tab-variant='goose']
        .askone-result-table
        .ant-table-tbody
        > tr
        > td {
        border-bottom-color: #eef0f2;
      }

      [data-askone-chart-tab-variant='goose'] {
        min-width: 0;
      }
    `}
`;

export type AskOneResultTabsProps = {
  message: any;
  resultLabel?: string;
  onSaveSqlPair?: (message: any) => any | Promise<any>;
  onPinToDashboard?: (message: any, options?: any) => any | Promise<any>;
  onSaveAsView?: (message: any, name: string) => any | Promise<any>;
  onAdjustSql?: (message: any, sql: string) => any | Promise<any>;
  onPreviewDraftSql?: (message: any, sql: string) => any | Promise<any>;
  onPreviewSql?: (message: any, sql: string) => any | Promise<any>;
  onUpdateChart?: (message: any, chartSchema: any) => any | Promise<any>;
  variant?: AskOneResultDisplayVariant;
};

const ARTIFACT_REQUEST_RE =
  /(ppt|pptx|powerpoint|演示文稿|幻灯片|word|docx|文档|报告|研报|excel|xlsx|工作簿|csv|文件|下载|导出|产物)/i;

const getOutputRouteIntent = (answer: any) =>
  String(answer?.trace?.route?.intent || answer?.route?.intent || '').trim();

const shouldRenderArtifactOnly = (item: any, answer: any, files: any[]) => {
  if (!files.length) return false;
  const intent = getOutputRouteIntent(answer);
  if (intent === 'artifact') return true;
  if (intent && intent !== 'artifact') return false;
  const question = String(answer?.question || item?.content || '');
  return ARTIFACT_REQUEST_RE.test(question);
};

export default function AskOneResultTabs(props: AskOneResultTabsProps) {
  const {
    message: originalMessage,
    resultLabel = '查询结果',
    onSaveSqlPair,
    onPinToDashboard,
    onSaveAsView,
    onAdjustSql,
    onPreviewDraftSql,
    onPreviewSql,
    onUpdateChart,
    variant = 'default',
  } = props;
  const [messageOverride, setMessageOverride] = useState<any>(null);
  const [savingSqlPair, setSavingSqlPair] = useState(false);
  const [pinningDashboard, setPinningDashboard] = useState(false);
  const [savingView, setSavingView] = useState(false);
  const [adjustingSql, setAdjustingSql] = useState(false);
  const [previewingSql, setPreviewingSql] = useState(false);
  const [updatingChart, setUpdatingChart] = useState(false);
  const [sqlPairSaved, setSqlPairSaved] = useState(false);
  const [dashboardPinned, setDashboardPinned] = useState(false);
  const [viewSaved, setViewSaved] = useState(false);
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [dashboardOptions, setDashboardOptions] = useState<any[]>([]);
  const [loadingDashboards, setLoadingDashboards] = useState(false);
  const [targetDashboardId, setTargetDashboardId] = useState<number | null>(
    null,
  );
  const [dashboardItemName, setDashboardItemName] = useState('');
  const [viewName, setViewName] = useState('');
  const [sqlModalOpen, setSqlModalOpen] = useState(false);
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [localChartSchema, setLocalChartSchema] = useState<any>(null);
  const autoChartMessageIds = useRef<Set<string>>(new Set());
  const item = messageOverride || originalMessage;
  const rawAnswer = item?.artifacts || {};
  const answer =
    localChartSchema && !rawAnswer.chartSchema
      ? { ...rawAnswer, chartSchema: localChartSchema }
      : rawAnswer;
  const files = collectAskOneArtifacts(answer, item?.storedArtifacts);
  const data = answer?.sqlResult?.data;
  const resultError = answer?.sqlResultError;
  const records = data?.records || [];
  const columnMasksApplied = data?.dataAccess?.columnMasksApplied || [];
  const rowFiltersConfigured = Number(
    data?.dataAccess?.rowFiltersConfigured || 0,
  );
  const rowFiltersApplied = data?.dataAccess?.rowFiltersApplied || [];
  const hasSql = Boolean(answer.sql);
  const hasSqlResult = Boolean(data) || Boolean(resultError);
  const hasResult = records.length > 0;
  const hasChart = records.length > 0 && Boolean(answer.chartSchema);
  const artifactOnly = shouldRenderArtifactOnly(item, answer, files);
  const visibleHasSql = !artifactOnly && hasSql;
  const visibleHasSqlResult = !artifactOnly && hasSqlResult;
  const visibleHasChart = !artifactOnly && hasChart;
  const resultColumnKeys = hasResult ? Object.keys(records[0]) : [];
  const previewRecords = records.slice(0, 500);
  const previewData = hasSqlResult
    ? buildPreviewDataFromRecords(previewRecords)
    : undefined;
  const totalRows =
    data?.rowCount?.total !== undefined
      ? Number(data.rowCount.total)
      : data?.totalRows !== undefined
        ? Number(data.totalRows)
        : undefined;
  const returnedRows =
    data?.rowCount?.returned !== undefined
      ? Number(data.rowCount.returned)
      : data?.returnedRows !== undefined
        ? Number(data.returnedRows)
        : records.length;
  const executedSql = String(data?.executedSql || '').trim();
  const hasExecutedSql =
    Boolean(executedSql) &&
    normalizeSqlText(executedSql) !== normalizeSqlText(answer.sql);
  const canPersistSql = hasSql && Boolean(onSaveSqlPair);
  const canPinResult = hasSql && Boolean(onPinToDashboard);
  const canSaveAsView = hasSql && Boolean(onSaveAsView);
  const canAdjustSql = hasSql && Boolean(onAdjustSql);
  const canPreviewSql = hasSql && Boolean(onPreviewSql);
  const canUpdateChart = hasResult;
  const isPreviewOnlyResult = isDataPreviewIntent({
    question: answer?.question || item?.content,
    sql: answer?.sql,
  });

  useEffect(() => {
    const state = getAskPlusResultSavedState(answer);
    setSqlPairSaved(state.sqlPairSaved);
    setViewSaved(state.viewSaved);
    setDashboardPinned(state.dashboardPinned);
  }, [
    item?.id,
    answer?.savedSqlPair?.id,
    answer?.savedView?.id,
    answer?.pinnedDashboardItem?.id,
  ]);

  useEffect(() => {
    setLocalChartSchema(null);
  }, [item?.id, rawAnswer?.chartSchema, rawAnswer?.sql]);

  const applyUpdatedMessage = (updated: any) => {
    if (updated?.id) setMessageOverride(updated);
  };

  const handleSaveSqlPair = async () => {
    if (!onSaveSqlPair) return;
    setSavingSqlPair(true);
    try {
      const updated = await onSaveSqlPair(item);
      applyUpdatedMessage(updated);
      if (updated !== false) setSqlPairSaved(true);
    } catch {
      // The page-level handler owns the user-facing error message.
    } finally {
      setSavingSqlPair(false);
    }
  };

  const openPinModal = async () => {
    setDashboardItemName(getDefaultViewName(item, answer));
    setPinModalOpen(true);
    if (dashboardOptions.length) return;
    setLoadingDashboards(true);
    try {
      const response = await fetch(
        `/api/ask-plus/sessions/${encodeURIComponent(
          item.session_id,
        )}/dashboard-items`,
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '获取看板列表失败');
      const dashboards = Array.isArray(body.dashboards) ? body.dashboards : [];
      setDashboardOptions(dashboards);
      setTargetDashboardId(dashboards[0]?.id || null);
    } catch (error: any) {
      message.error(error.message || '获取看板列表失败');
    } finally {
      setLoadingDashboards(false);
    }
  };

  const handlePinToDashboard = async () => {
    if (!onPinToDashboard) return;
    if (!targetDashboardId) {
      message.warning('请选择目标看板');
      return;
    }
    setPinningDashboard(true);
    try {
      applyUpdatedMessage(
        await onPinToDashboard(item, {
          dashboardId: targetDashboardId,
          displayName:
            dashboardItemName.trim() || getDefaultViewName(item, answer),
        }),
      );
      setDashboardPinned(true);
      setPinModalOpen(false);
    } catch {
      // The page-level handler owns the user-facing error message.
    } finally {
      setPinningDashboard(false);
    }
  };

  const openSaveViewModal = () => {
    setViewName(getDefaultViewName(item, answer));
    setViewModalOpen(true);
  };

  const handleSaveAsView = async () => {
    if (!onSaveAsView) return;
    const name = viewName.trim();
    if (!name) {
      message.warning('请输入视图名称');
      return;
    }
    setSavingView(true);
    try {
      const updated = await onSaveAsView(item, name);
      applyUpdatedMessage(updated);
      if (updated !== false) {
        setViewSaved(true);
        setViewModalOpen(false);
      }
    } catch {
      // The page-level handler owns the user-facing error message.
    } finally {
      setSavingView(false);
    }
  };

  const handleAdjustSql = async (sql: string) => {
    if (!onAdjustSql) return;
    setAdjustingSql(true);
    try {
      applyUpdatedMessage(await onAdjustSql(item, sql));
      setSqlModalOpen(false);
    } catch (error: any) {
      applyUpdatedMessage(error?.item);
    } finally {
      setAdjustingSql(false);
    }
  };

  const handlePreviewDraftSql = async (sql: string) => {
    if (!onPreviewDraftSql) return null;
    setPreviewingSql(true);
    try {
      return await onPreviewDraftSql(item, sql);
    } catch (error: any) {
      return { error: error?.message || '预览 SQL 失败' };
    } finally {
      setPreviewingSql(false);
    }
  };

  const handlePreviewSql = async () => {
    if (!onPreviewSql) return;
    setPreviewingSql(true);
    try {
      applyUpdatedMessage(await onPreviewSql(item, answer.sql));
    } catch (error: any) {
      applyUpdatedMessage(error?.item);
    } finally {
      setPreviewingSql(false);
    }
  };

  const handleUpdateChart = async (chartSchema: any) => {
    setUpdatingChart(true);
    try {
      if (onUpdateChart) {
        applyUpdatedMessage(await onUpdateChart(item, chartSchema));
      } else {
        setLocalChartSchema(chartSchema);
      }
      setChartModalOpen(false);
    } catch {
      // The page-level handler owns the user-facing error message.
    } finally {
      setUpdatingChart(false);
    }
  };

  const handleRegenerateChart = async () => {
    const chartSchema = buildDefaultChartSchema(records, {
      intentText: answer?.question || item?.content,
    });
    if (!chartSchema) {
      message.warning('当前结果没有足够的维度和指标生成结果卡片');
      return;
    }
    setUpdatingChart(true);
    try {
      if (onUpdateChart) {
        applyUpdatedMessage(await onUpdateChart(item, chartSchema));
      } else {
        setLocalChartSchema(chartSchema);
      }
    } catch {
      // The page-level handler owns the user-facing error message.
    } finally {
      setUpdatingChart(false);
    }
  };

  useEffect(() => {
    const messageId = String(item?.id || '');
    if (
      !messageId ||
      artifactOnly ||
      !canUpdateChart ||
      isPreviewOnlyResult ||
      !hasResult ||
      answer.chartSchema ||
      updatingChart ||
      autoChartMessageIds.current.has(messageId)
    ) {
      return;
    }
    const chartSchema = buildDefaultChartSchema(records, {
      intentText: answer?.question || item?.content,
    });
    if (!chartSchema) return;
    autoChartMessageIds.current.add(messageId);
    handleUpdateChart(chartSchema);
  }, [
    item?.id,
    artifactOnly,
    canUpdateChart,
    isPreviewOnlyResult,
    hasResult,
    answer.chartSchema,
    updatingChart,
    records,
  ]);

  if (
    item?.role !== 'assistant' ||
    (!visibleHasSql && !visibleHasSqlResult && !visibleHasChart)
  ) {
    return null;
  }

  return (
    <>
      <InsightTabs
        data-askone-result-variant={variant}
        $variant={variant}
        type={variant === 'goose' ? 'line' : 'card'}
        size="small"
        destroyInactiveTabPane
        defaultActiveKey={getDefaultResultTabKey({
          question: answer?.question || item?.content,
          visibleHasSqlResult,
          visibleHasSql,
          visibleHasChart,
        })}
      >
        {visibleHasSqlResult && (
          <Tabs.TabPane
            tab={
              <ResultTabTitle icon={<CheckCircleFilled className="mr-2" />}>
                结果
              </ResultTabTitle>
            }
            key="data"
          >
            <AskOneDataResultTab
              resultLabel={resultLabel}
              data={data}
              resultError={resultError}
              records={records}
              resultColumnKeys={resultColumnKeys}
              previewRecords={previewRecords}
              previewData={previewData}
              totalRows={totalRows}
              returnedRows={returnedRows}
              columnMasksApplied={columnMasksApplied}
              rowFiltersConfigured={rowFiltersConfigured}
              rowFiltersApplied={rowFiltersApplied}
              variant={variant}
            />
          </Tabs.TabPane>
        )}
        {visibleHasSql && (
          <Tabs.TabPane
            tab={
              <ResultTabTitle icon={<CodeFilled className="mr-2" />}>
                查询 SQL
              </ResultTabTitle>
            }
            key="sql"
          >
            <AskOneSqlResultTab
              answer={answer}
              resultError={resultError}
              executedSql={executedSql}
              hasExecutedSql={hasExecutedSql}
              canPreviewSql={canPreviewSql}
              canAdjustSql={canAdjustSql}
              canPersistSql={canPersistSql}
              canSaveAsView={canSaveAsView}
              canPinResult={canPinResult}
              previewingSql={previewingSql}
              adjustingSql={adjustingSql}
              savingSqlPair={savingSqlPair}
              savingView={savingView}
              pinningDashboard={pinningDashboard}
              sqlPairSaved={sqlPairSaved}
              viewSaved={viewSaved}
              dashboardPinned={dashboardPinned}
              onPreviewSql={handlePreviewSql}
              onOpenSqlModal={() => setSqlModalOpen(true)}
              onSaveSqlPair={handleSaveSqlPair}
              onOpenSaveViewModal={openSaveViewModal}
              onPinToDashboard={openPinModal}
              variant={variant}
            />
          </Tabs.TabPane>
        )}
        {visibleHasChart && (
          <Tabs.TabPane
            tab={
              <ResultTabTitle icon={<AppstoreFilled className="mr-2" />}>
                结果卡片
              </ResultTabTitle>
            }
            key="chart"
          >
            <AskOneChartResultTab
              answer={answer}
              records={records}
              canUpdateChart={canUpdateChart}
              canPinResult={canPinResult}
              updatingChart={updatingChart}
              dashboardPinned={dashboardPinned}
              pinningDashboard={pinningDashboard}
              onRegenerateChart={handleRegenerateChart}
              onOpenChartModal={() => setChartModalOpen(true)}
              onPinToDashboard={openPinModal}
              variant={variant}
            />
          </Tabs.TabPane>
        )}
      </InsightTabs>
      {canSaveAsView && viewModalOpen && (
        <Modal
          title="保存为视图"
          centered
          destroyOnClose
          visible={viewModalOpen}
          confirmLoading={savingView}
          okText="保存"
          cancelText="取消"
          onOk={handleSaveAsView}
          onCancel={() => setViewModalOpen(false)}
          width={620}
        >
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Input
              value={viewName}
              placeholder="输入视图名称"
              onChange={(event) => setViewName(event.target.value)}
            />
            <ResultSqlPanel code={answer.sql} maxHeight="260" />
          </Space>
        </Modal>
      )}
      {canPinResult && pinModalOpen && (
        <Modal
          title="固定到看板"
          centered
          destroyOnClose
          visible={pinModalOpen}
          confirmLoading={pinningDashboard}
          okText="固定"
          cancelText="取消"
          onOk={handlePinToDashboard}
          onCancel={() => setPinModalOpen(false)}
          width={560}
        >
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Select
              loading={loadingDashboards}
              value={targetDashboardId || undefined}
              placeholder="选择目标看板"
              options={dashboardOptions.map((dashboard) => ({
                label: dashboard.name,
                value: dashboard.id,
              }))}
              onChange={(value) => setTargetDashboardId(Number(value))}
              style={{ width: '100%' }}
            />
            <Input
              value={dashboardItemName}
              placeholder="输入报表卡片名称"
              onChange={(event) => setDashboardItemName(event.target.value)}
            />
          </Space>
        </Modal>
      )}
      {canAdjustSql && sqlModalOpen && (
        <AskOneAdjustSqlModal
          visible={sqlModalOpen}
          sql={answer.sql || ''}
          loading={adjustingSql}
          previewLoading={previewingSql}
          onPreview={onPreviewDraftSql ? handlePreviewDraftSql : undefined}
          onSubmit={handleAdjustSql}
          onCancel={() => setSqlModalOpen(false)}
        />
      )}
      {canUpdateChart && chartModalOpen && (
        <AskOneChartEditModal
          visible={chartModalOpen}
          records={records}
          chartSchema={answer.chartSchema}
          loading={updatingChart}
          onSubmit={handleUpdateChart}
          onCancel={() => setChartModalOpen(false)}
        />
      )}
    </>
  );
}
