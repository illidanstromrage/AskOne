import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import {
  Alert,
  Button,
  Card,
  Empty,
  Radio,
  Space,
  Table,
  TableColumnsType,
  Tag,
  Typography,
} from 'antd';
import styled from 'styled-components';
import { getAbsoluteTime } from '@/utils/time';
import useDrawerAction from '@/hooks/useDrawerAction';
import { getColumnSearchProps } from '@/utils/table';
import SiderLayout from '@/components/layouts/SiderLayout';
import ApiOutlined from '@ant-design/icons/ApiOutlined';
import EyeOutlined from '@ant-design/icons/EyeOutlined';
import CheckCircleOutlined from '@ant-design/icons/CheckCircleOutlined';
import CloseCircleOutlined from '@ant-design/icons/CloseCircleOutlined';
import ReloadOutlined from '@ant-design/icons/ReloadOutlined';
import SQLCodeBlock from '@/components/code/SQLCodeBlock';
import DetailsDrawer from '@/components/pages/apiManagement/DetailsDrawer';
import UsageCoverageBar from '@/components/pages/apiManagement/UsageCoverageBar';
import {
  buildUsageAnalyticsUrl,
  formatAnalyticsBytes,
  formatAnalyticsLatency,
  formatAnalyticsNumber,
  formatAnalyticsPercent,
  formatAnalyticsTokens,
  getApiSuccessRate,
} from '@/components/pages/apiManagement/usageAnalyticsViewModel';
import { useApiHistoryQuery } from '@/apollo/client/graphql/apiManagement.generated';
import { ApiType, ApiHistoryResponse } from '@/apollo/client/graphql/__types__';

const PAGE_SIZE = 10;

export default function APIHistory() {
  const detailsDrawer = useDrawerAction();
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [filters, setFilters] = useState<Record<string, any>>({});
  const [analyticsRange, setAnalyticsRange] = useState('30d');
  const [analytics, setAnalytics] = useState<any>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const router = useRouter();
  const activeSection =
    router.query.section === 'details' ? 'details' : 'overview';

  const {
    data,
    loading,
    refetch,
    error: historyError,
  } = useApiHistoryQuery({
    fetchPolicy: 'cache-and-network',
    variables: {
      pagination: {
        offset: (currentPage - 1) * PAGE_SIZE,
        limit: PAGE_SIZE,
      },
      filter: {
        apiType: filters['apiType']?.[0],
        statusCode: filters['statusCode']?.[0],
        threadId: filters['threadId']?.[0],
      },
    },
  });

  const historyItems = data?.apiHistory.items || [];
  const totalCount = data?.apiHistory.total || 0;
  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    setAnalyticsError('');
    try {
      const response = await fetch(
        buildUsageAnalyticsUrl({ scope: 'system', range: analyticsRange }),
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '读取问数统计失败');
      setAnalytics(body);
    } catch (error: any) {
      setAnalytics(null);
      setAnalyticsError(error.message || '读取问数统计失败');
    } finally {
      setAnalyticsLoading(false);
    }
  }, [analyticsRange]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const pageStats = useMemo(() => {
    const successCount = historyItems.filter(
      (item) => item.statusCode >= 200 && item.statusCode < 300,
    ).length;
    const failedCount = historyItems.filter(
      (item) => item.statusCode < 200 || item.statusCode >= 300,
    ).length;
    const averageDuration = historyItems.length
      ? Math.round(
          historyItems.reduce(
            (total, item) => total + (item.durationMs || 0),
            0,
          ) / historyItems.length,
        )
      : 0;
    return { successCount, failedCount, averageDuration };
  }, [historyItems]);

  const totals = analytics?.totals || {};
  const tokenStats = totals.tokens || {};
  const modeItems = analytics?.modes || [];
  const projectItems = analytics?.byProject || [];
  const userItems = analytics?.byUser || [];
  const toolItems = analytics?.topTools || [];
  const apiTypeItems = analytics?.apiTypes || [];
  const trendItems = analytics?.trends || [];
  const analyticsHealth = analytics?.health || {};
  const maxTrendQuestions = Math.max(
    1,
    ...trendItems.map((item: any) => Number(item.questions || 0)),
  );

  const columns: TableColumnsType<ApiHistoryResponse> = [
    {
      title: '时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: (timestamp: string) => (
        <div className="gray-7">{getAbsoluteTime(timestamp)}</div>
      ),
    },
    {
      title: 'API 类型',
      dataIndex: 'apiType',
      key: 'apiType',
      width: 180,
      render: (type: ApiHistoryResponse['apiType']) => (
        <Tag className="gray-8">{type.toLowerCase()}</Tag>
      ),
      filters: Object.keys(ApiType).map((type) => ({
        text: type.toLowerCase(),
        value: type,
      })),
      filteredValue: filters['apiType'],
      filterMultiple: false,
    },
    {
      title: '状态',
      dataIndex: 'statusCode',
      key: 'statusCode',
      width: 100,
      render: (status: number) => {
        const icon =
          status >= 200 && status < 300 ? (
            <CheckCircleOutlined />
          ) : (
            <CloseCircleOutlined />
          );
        const color = status >= 200 && status < 300 ? 'success' : 'error';
        return (
          <Tag icon={icon} color={color}>
            {status}
          </Tag>
        );
      },
      filters: [
        { text: '成功（2xx）', value: 200 },
        { text: '客户端错误（4xx）', value: 400 },
        { text: '服务端错误（5xx）', value: 500 },
      ],
      filteredValue: filters['statusCode'],
      filterMultiple: false,
    },
    {
      title: '问题 / SQL',
      dataIndex: 'requestPayload',
      key: 'requestPayload',
      render: (payload: Record<string, any>, record: ApiHistoryResponse) => {
        if (record.apiType === ApiType.RUN_SQL && payload.sql) {
          return (
            <div style={{ width: '100%' }}>
              <SQLCodeBlock code={payload.sql} maxHeight="130" />
            </div>
          );
        }
        return (
          <div className="gray-8">
            {payload?.question || payload?.sql || '-'}
          </div>
        );
      },
    },
    {
      title: '会话 ID',
      dataIndex: 'threadId',
      key: 'threadId',
      width: 200,
      render: (threadId: string) => {
        if (!threadId) return <div className="gray-7">-</div>;
        return (
          <Typography.Text
            ellipsis
            className="gray-7"
            copyable={{ text: threadId }}
          >
            {threadId}
          </Typography.Text>
        );
      },
      ...getColumnSearchProps({
        dataIndex: 'threadId',
        placeholder: '会话 ID',
        filteredValue: filters['threadId'],
      }),
    },
    {
      title: '耗时（ms）',
      dataIndex: 'durationMs',
      key: 'durationMs',
      width: 124,
      render: (durationMs: number) => (
        <div className="gray-7 text-right">{durationMs || '-'}</div>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 110,
      align: 'center',
      fixed: 'right',
      render: (record) => (
        <Button
          className="api-table-action"
          type="text"
          size="small"
          onClick={() => detailsDrawer.openDrawer(record)}
          icon={<EyeOutlined />}
        >
          详情
        </Button>
      ),
    },
  ];

  return (
    <SiderLayout loading={false} sidebar={null}>
      <ApiManagementPage>
        <ApiManagementHeader>
          <div className="d-flex align-center justify-space-between">
            <div>
              <div className="d-flex align-center mb-1">
                <ApiOutlined className="mr-2 text-md" />
                <Typography.Title level={4} className="mb-0">
                  API 管理
                </Typography.Title>
              </div>
              <Typography.Text type="secondary" className="text-sm">
                问数与接口调用统计。
              </Typography.Text>
            </div>
            <Button
              icon={<ReloadOutlined />}
              loading={loading || analyticsLoading}
              onClick={() => {
                refetch();
                loadAnalytics();
              }}
            >
              刷新
            </Button>
          </div>
        </ApiManagementHeader>

        <ApiManagementContent>
          <ApiManagementMain>
            {activeSection === 'overview' && (
              <>
                <AnalyticsToolbar>
                  <Space size={8} wrap>
                    <Tag color="blue">
                      {analytics?.meta?.range?.label || '近 30 天'}
                    </Tag>
                    <Tag>
                      {analytics?.meta?.scope === 'system'
                        ? '全局'
                        : '可访问项目'}
                    </Tag>
                    <Tag>
                      Token 覆盖{' '}
                      {formatAnalyticsPercent(tokenStats.coverageRate)}
                    </Tag>
                  </Space>
                  <Radio.Group
                    size="small"
                    value={analyticsRange}
                    onChange={(event) => setAnalyticsRange(event.target.value)}
                  >
                    <Radio.Button value="7d">7 天</Radio.Button>
                    <Radio.Button value="30d">30 天</Radio.Button>
                    <Radio.Button value="90d">90 天</Radio.Button>
                    <Radio.Button value="all">全部</Radio.Button>
                  </Radio.Group>
                </AnalyticsToolbar>
                {analyticsError && (
                  <Alert
                    className="mb-3"
                    type="warning"
                    showIcon
                    message={analyticsError}
                  />
                )}
                {!analyticsError && Boolean(analyticsHealth.notes?.length) && (
                  <Alert
                    className="mb-3"
                    type={analyticsHealth.isTruncated ? 'warning' : 'info'}
                    showIcon
                    message={analyticsHealth.notes.join(' ')}
                  />
                )}
                <ApiMetricGrid>
                  <MetricCard>
                    <MetricLabel>问题总量</MetricLabel>
                    <MetricValue>
                      {formatAnalyticsNumber(totals.questions)}
                    </MetricValue>
                    <Tag className="mt-2">
                      通用 {formatAnalyticsNumber(totals.askLiteQuestions)} /
                      深度 {formatAnalyticsNumber(totals.deepAnalysisQuestions)}
                    </Tag>
                  </MetricCard>
                  <MetricCard>
                    <MetricLabel>Token</MetricLabel>
                    <MetricValue>
                      {formatAnalyticsTokens(tokenStats.total)}
                    </MetricValue>
                    <UsageCoverageBar
                      className="compact-progress"
                      percent={Number(tokenStats.coverageRate || 0)}
                    />
                  </MetricCard>
                  <MetricCard>
                    <MetricLabel>活跃项目 / 人员</MetricLabel>
                    <MetricValue>
                      {formatAnalyticsNumber(totals.activeProjects)} /{' '}
                      {formatAnalyticsNumber(totals.activeUsers)}
                    </MetricValue>
                    <Tag className="mt-2">
                      项目总数 {formatAnalyticsNumber(totals.projects)}
                    </Tag>
                  </MetricCard>
                  <MetricCard>
                    <MetricLabel>API 成功率</MetricLabel>
                    <MetricValue>
                      {formatAnalyticsPercent(getApiSuccessRate(totals))}
                    </MetricValue>
                    <Tag className="mt-2">
                      {formatAnalyticsNumber(totals.apiCalls)} 次调用
                    </Tag>
                  </MetricCard>
                  <MetricCard>
                    <MetricLabel>问数成功率</MetricLabel>
                    <MetricValue>
                      {formatAnalyticsPercent(totals.successRate)}
                    </MetricValue>
                    <Space size={4} wrap className="mt-2">
                      <Tag color={totals.failedExecutions ? 'red' : 'default'}>
                        失败 {formatAnalyticsNumber(totals.failedExecutions)}
                      </Tag>
                      <Tag
                        color={totals.runningExecutions ? 'gold' : 'default'}
                      >
                        运行中 {formatAnalyticsNumber(totals.runningExecutions)}
                      </Tag>
                    </Space>
                  </MetricCard>
                  <MetricCard>
                    <MetricLabel>平均问数耗时</MetricLabel>
                    <MetricValue>
                      {formatAnalyticsLatency(totals.avgLatencyMs)}
                    </MetricValue>
                    <Tag className="mt-2">
                      执行 {formatAnalyticsNumber(totals.executions)}
                    </Tag>
                  </MetricCard>
                  <MetricCard>
                    <MetricLabel>工具调用</MetricLabel>
                    <MetricValue>
                      {formatAnalyticsNumber(totals.toolCalls)}
                    </MetricValue>
                    <Tag
                      color={totals.failedToolCalls ? 'red' : 'default'}
                      className="mt-2"
                    >
                      异常 {formatAnalyticsNumber(totals.failedToolCalls)}
                    </Tag>
                  </MetricCard>
                  <MetricCard>
                    <MetricLabel>结果产物</MetricLabel>
                    <MetricValue>
                      {formatAnalyticsNumber(totals.artifacts)}
                    </MetricValue>
                    <Space size={4} wrap className="mt-2">
                      <Tag>{formatAnalyticsBytes(totals.artifactBytes)}</Tag>
                      <Tag>
                        上传 {formatAnalyticsNumber(totals.uploadedArtifacts)}
                      </Tag>
                      <Tag color={totals.failedArtifacts ? 'red' : 'default'}>
                        异常 {formatAnalyticsNumber(totals.failedArtifacts)}
                      </Tag>
                    </Space>
                  </MetricCard>
                </ApiMetricGrid>

                <AnalyticsGrid>
                  <Card
                    size="small"
                    title="模式分布"
                    loading={analyticsLoading}
                  >
                    <ModeGrid>
                      {modeItems.map((item: any) => (
                        <ModeItem key={item.key}>
                          <div>
                            <MetricLabel>{item.label}</MetricLabel>
                            <MetricValue>
                              {formatAnalyticsNumber(
                                item.questions || item.apiCalls,
                              )}
                            </MetricValue>
                          </div>
                          <div className="mode-meta">
                            <Tag>
                              {formatAnalyticsPercent(item.successRate)}
                            </Tag>
                            <Tag>
                              {formatAnalyticsLatency(item.avgLatencyMs)}
                            </Tag>
                            <Tag>{formatAnalyticsTokens(item.tokens)}</Tag>
                          </div>
                        </ModeItem>
                      ))}
                    </ModeGrid>
                  </Card>
                  <Card size="small" title="趋势" loading={analyticsLoading}>
                    {trendItems.length ? (
                      <TrendList>
                        {trendItems.slice(-14).map((item: any) => (
                          <TrendRow key={item.date}>
                            <span className="trend-date">
                              {item.date.slice(5)}
                            </span>
                            <span className="trend-bar">
                              <span
                                style={{
                                  width: `${Math.max(
                                    4,
                                    Math.round(
                                      (Number(item.questions || 0) /
                                        maxTrendQuestions) *
                                        100,
                                    ),
                                  )}%`,
                                }}
                              />
                            </span>
                            <span className="trend-value">
                              {formatAnalyticsNumber(item.questions)} 问
                            </span>
                          </TrendRow>
                        ))}
                      </TrendList>
                    ) : (
                      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
                    )}
                  </Card>
                </AnalyticsGrid>

                <AnalyticsTablesGrid>
                  <Card
                    size="small"
                    title="项目排行"
                    loading={analyticsLoading}
                  >
                    <Table
                      size="small"
                      rowKey="projectId"
                      pagination={false}
                      dataSource={projectItems.slice(0, 8)}
                      columns={[
                        {
                          title: '项目',
                          dataIndex: 'projectName',
                          render: (value: string, row: any) => (
                            <Typography.Text ellipsis title={value}>
                              {value || `项目 ${row.projectId}`}
                            </Typography.Text>
                          ),
                        },
                        {
                          title: '问题',
                          dataIndex: 'questions',
                          width: 84,
                          align: 'right',
                          render: formatAnalyticsNumber,
                        },
                        {
                          title: 'Token',
                          dataIndex: 'tokens',
                          width: 96,
                          align: 'right',
                          render: formatAnalyticsTokens,
                        },
                      ]}
                    />
                  </Card>
                  <Card
                    size="small"
                    title="人员排行"
                    loading={analyticsLoading}
                  >
                    <Table
                      size="small"
                      rowKey="userEmail"
                      pagination={false}
                      dataSource={userItems.slice(0, 8)}
                      columns={[
                        {
                          title: '人员',
                          dataIndex: 'userEmail',
                          render: (value: string) => (
                            <Typography.Text ellipsis title={value}>
                              {value || '-'}
                            </Typography.Text>
                          ),
                        },
                        {
                          title: '问题',
                          dataIndex: 'questions',
                          width: 84,
                          align: 'right',
                          render: formatAnalyticsNumber,
                        },
                        {
                          title: '项目',
                          dataIndex: 'projects',
                          width: 72,
                          align: 'right',
                          render: formatAnalyticsNumber,
                        },
                      ]}
                    />
                  </Card>
                  <Card
                    size="small"
                    title="工具排行"
                    loading={analyticsLoading}
                  >
                    <Table
                      size="small"
                      rowKey={(row: any) => `${row.providerId}:${row.toolId}`}
                      pagination={false}
                      dataSource={toolItems.slice(0, 8)}
                      columns={[
                        {
                          title: '工具',
                          dataIndex: 'toolName',
                          render: (value: string) => (
                            <Typography.Text ellipsis title={value}>
                              {value || '-'}
                            </Typography.Text>
                          ),
                        },
                        {
                          title: '调用',
                          dataIndex: 'calls',
                          width: 72,
                          align: 'right',
                          render: formatAnalyticsNumber,
                        },
                        {
                          title: '成功率',
                          dataIndex: 'successRate',
                          width: 84,
                          align: 'right',
                          render: formatAnalyticsPercent,
                        },
                      ]}
                    />
                  </Card>
                  <Card
                    size="small"
                    title="API 类型"
                    loading={analyticsLoading}
                  >
                    <Table
                      size="small"
                      rowKey="apiType"
                      pagination={false}
                      dataSource={apiTypeItems.slice(0, 8)}
                      columns={[
                        {
                          title: '类型',
                          dataIndex: 'apiType',
                          render: (value: string) => (
                            <Tag>{String(value).toLowerCase()}</Tag>
                          ),
                        },
                        {
                          title: '调用',
                          dataIndex: 'calls',
                          width: 72,
                          align: 'right',
                          render: formatAnalyticsNumber,
                        },
                        {
                          title: '成功率',
                          dataIndex: 'successRate',
                          width: 84,
                          align: 'right',
                          render: formatAnalyticsPercent,
                        },
                      ]}
                    />
                  </Card>
                </AnalyticsTablesGrid>
              </>
            )}

            {activeSection === 'details' && (
              <>
                {historyError && (
                  <Alert
                    className="mb-3"
                    type="error"
                    showIcon
                    message={historyError.message || '读取调用明细失败'}
                  />
                )}
                <Card
                  size="small"
                  className="api-history-panel"
                  title="调用明细"
                  extra={
                    <Space size={6}>
                      <Tag>{filters['apiType']?.[0] || '全部 API'}</Tag>
                      <Tag>{totalCount} 条</Tag>
                      <Tag>
                        成功 {pageStats.successCount} / 异常{' '}
                        {pageStats.failedCount}
                      </Tag>
                      <Tag>均耗 {pageStats.averageDuration || '-'} ms</Tag>
                    </Space>
                  }
                >
                  <Table
                    size="small"
                    className="ant-table-has-header"
                    dataSource={historyItems}
                    loading={loading}
                    columns={columns}
                    rowKey="id"
                    pagination={{
                      hideOnSinglePage: true,
                      pageSize: PAGE_SIZE,
                      size: 'small',
                      total: totalCount,
                    }}
                    scroll={{ x: 1200 }}
                    onChange={(pagination, filters, _sorter) => {
                      setCurrentPage(pagination.current || 1);
                      setFilters(filters);
                    }}
                  />
                </Card>
              </>
            )}
          </ApiManagementMain>
        </ApiManagementContent>
        <DetailsDrawer
          {...detailsDrawer.state}
          onClose={detailsDrawer.closeDrawer}
        />
      </ApiManagementPage>
    </SiderLayout>
  );
}

const ApiManagementPage = styled.div`
  min-height: calc(100vh - 64px);
  color: var(--askone-text-primary);
  background: linear-gradient(180deg, rgba(248, 252, 255, 0.92), #f4f7fb);
  font-size: 13px;
  line-height: 1.6;
`;

const ApiManagementHeader = styled.div`
  padding: 12px 16px;
  border-bottom: 1px solid var(--askone-border-subtle);
  background: var(--askone-panel-bg);

  h4.ant-typography {
    color: var(--askone-text-primary);
    font-size: 17px;
    font-weight: 700;
    line-height: 23px;
  }

  .ant-typography-secondary {
    color: var(--askone-text-muted);
    font-size: 13px;
    line-height: 20px;
  }

  .ant-tag {
    margin-inline-end: 0;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    line-height: 20px;
  }

  @media (max-width: 720px) {
    .d-flex.justify-space-between {
      align-items: flex-start;
      flex-direction: column;
      gap: 10px;
    }
  }
`;

const ApiManagementContent = styled.div`
  padding: 16px;

  .api-history-panel,
  .ant-card {
    border-color: var(--askone-border-subtle);
    border-radius: var(--askone-radius-panel);
    box-shadow: none;
  }

  .api-history-panel .ant-card-head {
    min-height: 40px;
    padding: 0 12px;
    border-bottom-color: var(--askone-border-subtle);
  }

  .api-history-panel .ant-card-head-title {
    color: var(--askone-text-primary);
    font-size: 14px;
    font-weight: 650;
    line-height: 20px;
  }

  .api-history-panel .ant-card-body {
    padding: 0;
  }

  .ant-table {
    color: var(--askone-text-primary);
    font-size: 13px;
    line-height: 1.55;
  }

  .ant-table-thead > tr > th {
    color: var(--askone-text-secondary);
    font-size: 12px;
    font-weight: 650;
    line-height: 18px;
    background: #f8fafc;
  }

  .ant-table-small .ant-table-thead > tr > th,
  .ant-table-small .ant-table-tbody > tr > td {
    padding: 8px 10px;
  }

  .ant-btn-sm {
    height: 28px;
    padding-inline: 10px;
    font-size: 12px;
  }

  .ant-tag {
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    line-height: 20px;
  }

  .api-table-action {
    color: var(--askone-text-secondary) !important;
    font-weight: 600;
  }

  .compact-progress {
    margin-top: 8px;
    line-height: 1;
  }

  @media (max-width: 720px) {
    padding: 12px;

    .ant-table-wrapper {
      overflow-x: auto;
    }
  }
`;

const ApiManagementMain = styled.div`
  min-width: 0;
`;

const AnalyticsToolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;

  .ant-radio-button-wrapper {
    height: 28px;
    padding-inline: 10px;
    font-size: 12px;
    line-height: 26px;
  }

  @media (max-width: 720px) {
    align-items: flex-start;
    flex-direction: column;
  }
`;

const ApiMetricGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;

  @media (max-width: 1100px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 720px) {
    grid-template-columns: 1fr;
  }
`;

const MetricCard = styled.div`
  min-height: 82px;
  padding: 12px;
  background: #fff;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;

  .compact-progress {
    margin-top: 8px;
  }
`;

const MetricLabel = styled.div`
  margin-bottom: 6px;
  color: var(--askone-text-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
`;

const MetricValue = styled.div`
  color: var(--askone-text-primary);
  font-size: 16px;
  font-weight: 700;
  line-height: 22px;
  word-break: break-word;
`;

const AnalyticsGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(320px, 0.9fr);
  gap: 12px;
  margin-bottom: 12px;

  .ant-card {
    min-width: 0;
  }

  .ant-card-head {
    min-height: 40px;
    padding: 0 12px;
    border-bottom-color: var(--askone-border-subtle);
  }

  .ant-card-head-title {
    color: var(--askone-text-primary);
    font-size: 14px;
    font-weight: 650;
  }

  .ant-card-body {
    padding: 12px;
  }

  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`;

const ModeGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;

  @media (max-width: 720px) {
    grid-template-columns: 1fr;
  }
`;

const ModeItem = styled.div`
  min-height: 112px;
  padding: 12px;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;
  background: #fff;

  .mode-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }

  .ant-tag {
    margin-inline-end: 0;
  }
`;

const TrendList = styled.div`
  display: grid;
  gap: 8px;
`;

const TrendRow = styled.div`
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) 64px;
  align-items: center;
  gap: 8px;
  min-height: 24px;
  color: var(--askone-text-secondary);
  font-size: 12px;
  line-height: 18px;

  .trend-date {
    font-weight: 650;
  }

  .trend-bar {
    height: 8px;
    overflow: hidden;
    background: #eef2f7;
    border-radius: 999px;
  }

  .trend-bar span {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, #2563eb, #14b8a6);
    border-radius: inherit;
  }

  .trend-value {
    text-align: right;
    white-space: nowrap;
  }
`;

const AnalyticsTablesGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;

  .ant-card {
    min-width: 0;
  }

  .ant-card-head {
    min-height: 40px;
    padding: 0 12px;
    border-bottom-color: var(--askone-border-subtle);
  }

  .ant-card-head-title {
    color: var(--askone-text-primary);
    font-size: 14px;
    font-weight: 650;
  }

  .ant-card-body {
    padding: 0;
  }

  @media (max-width: 1100px) {
    grid-template-columns: 1fr;
  }
`;
