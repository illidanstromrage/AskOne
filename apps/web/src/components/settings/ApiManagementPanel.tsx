import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Radio, Space, Tag, Typography } from 'antd';
import styled from 'styled-components';
import ApiOutlined from '@ant-design/icons/ApiOutlined';
import ReloadOutlined from '@ant-design/icons/ReloadOutlined';
import BarChartOutlined from '@ant-design/icons/BarChartOutlined';
import { Path } from '@/utils/enum';
import {
  buildUsageAnalyticsUrl,
  formatAnalyticsNumber,
  formatAnalyticsPercent,
  formatAnalyticsTokens,
  getApiSuccessRate,
} from '@/components/pages/apiManagement/usageAnalyticsViewModel';
import UsageCoverageBar from '@/components/pages/apiManagement/UsageCoverageBar';

const { Paragraph, Title } = Typography;

export default function ApiManagementPanel() {
  const [range, setRange] = useState('30d');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(buildUsageAnalyticsUrl({ range }));
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '读取 API 管理统计失败');
      setData(body);
    } catch (err: any) {
      setError(err.message || '读取 API 管理统计失败');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  const totals = data?.totals || {};
  const tokens = totals.tokens || {};
  const topProjects = data?.byProject || [];
  const modes = data?.modes || [];
  const health = data?.health || {};

  return (
    <PanelRoot>
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <HeaderCard>
          <div className="api-panel-header">
            <div>
              <Title level={4} className="mb-1">
                运营统计
              </Title>
              <Paragraph type="secondary" className="mb-0">
                问题、Token、项目和工具调用。
              </Paragraph>
            </div>
            <Space size={8} wrap>
              <Radio.Group
                size="small"
                value={range}
                onChange={(event) => setRange(event.target.value)}
              >
                <Radio.Button value="7d">7 天</Radio.Button>
                <Radio.Button value="30d">30 天</Radio.Button>
                <Radio.Button value="90d">90 天</Radio.Button>
              </Radio.Group>
              <Button
                icon={<ReloadOutlined />}
                loading={loading}
                onClick={load}
              >
                刷新
              </Button>
            </Space>
          </div>
        </HeaderCard>

        {error && <Alert type="warning" showIcon message={error} />}
        {!error && Boolean(health.notes?.length) && (
          <Alert
            type={health.isTruncated ? 'warning' : 'info'}
            showIcon
            message={health.notes.join(' ')}
          />
        )}

        <MetricGrid>
          <MetricCard>
            <MetricLabel>问题总量</MetricLabel>
            <MetricValue>{formatAnalyticsNumber(totals.questions)}</MetricValue>
            <Tag className="mt-2">
              通用 {formatAnalyticsNumber(totals.askLiteQuestions)} / 深度{' '}
              {formatAnalyticsNumber(totals.deepAnalysisQuestions)}
            </Tag>
          </MetricCard>
          <MetricCard>
            <MetricLabel>Token</MetricLabel>
            <MetricValue>{formatAnalyticsTokens(tokens.total)}</MetricValue>
            <UsageCoverageBar
              className="compact-progress"
              percent={Number(tokens.coverageRate || 0)}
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
        </MetricGrid>

        <InsightGrid>
          <Card
            size="small"
            title={
              <span>
                <BarChartOutlined className="mr-2" />
                模式分布
              </span>
            }
            loading={loading}
          >
            <ModeList>
              {modes.map((item: any) => (
                <ModeRow key={item.key}>
                  <span>{item.label}</span>
                  <strong>
                    {formatAnalyticsNumber(item.questions || item.apiCalls)}
                  </strong>
                  <Tag>{formatAnalyticsPercent(item.successRate)}</Tag>
                </ModeRow>
              ))}
            </ModeList>
          </Card>
          <Card size="small" title="项目热度" loading={loading}>
            <ProjectList>
              {topProjects.slice(0, 6).map((item: any) => (
                <ProjectRow key={item.projectId}>
                  <span title={item.projectName}>{item.projectName}</span>
                  <Tag>{formatAnalyticsNumber(item.questions)} 问</Tag>
                  <Tag>{formatAnalyticsTokens(item.tokens)} Token</Tag>
                </ProjectRow>
              ))}
              {!topProjects.length && <EmptyText>暂无项目活动</EmptyText>}
            </ProjectList>
          </Card>
        </InsightGrid>

        <Space wrap>
          <Button type="primary" href={Path.APIManagementHistory}>
            <ApiOutlined className="mr-1" />
            打开 API 管理
          </Button>
        </Space>
      </Space>
    </PanelRoot>
  );
}

const PanelRoot = styled.div`
  padding: 24px;
`;

const HeaderCard = styled.div`
  padding: 18px;
  background: #fff;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;

  .api-panel-header {
    display: flex;
    justify-content: space-between;
    gap: 16px;
  }

  @media (max-width: 900px) {
    .api-panel-header {
      align-items: flex-start;
      flex-direction: column;
    }
  }
`;

const MetricGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 1100px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 640px) {
    grid-template-columns: 1fr;
  }
`;

const MetricCard = styled.div`
  min-height: 92px;
  padding: 12px;
  background: #fff;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;

  .compact-progress {
    margin-top: 8px;
    line-height: 1;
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
  font-size: 18px;
  font-weight: 700;
  line-height: 24px;
`;

const InsightGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 12px;

  .ant-card {
    border-color: var(--askone-border-subtle);
    border-radius: 8px;
    box-shadow: none;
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

  @media (max-width: 900px) {
    grid-template-columns: 1fr;
  }
`;

const ModeList = styled.div`
  display: grid;
  gap: 8px;
`;

const ModeRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 72px 60px;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  color: var(--askone-text-secondary);
  font-size: 13px;

  strong {
    color: var(--askone-text-primary);
    text-align: right;
  }
`;

const ProjectList = styled.div`
  display: grid;
  gap: 8px;
`;

const ProjectRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  color: var(--askone-text-secondary);
  font-size: 13px;

  span {
    overflow: hidden;
    color: var(--askone-text-primary);
    font-weight: 650;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const EmptyText = styled.div`
  min-height: 40px;
  color: var(--askone-text-muted);
  font-size: 13px;
  line-height: 40px;
`;
