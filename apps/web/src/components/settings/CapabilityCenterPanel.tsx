import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Collapse,
  Empty,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import ReloadOutlined from '@ant-design/icons/ReloadOutlined';
import styled from 'styled-components';
import {
  buildCapabilityTableRows,
  buildManifestTags,
  CapabilityCenterMode,
  CapabilityCenterView,
  CapabilityRow,
} from './capabilityCenterModel';

const { Paragraph, Text, Title } = Typography;

const modeOptions = [
  { label: 'Ask Lite', value: 'ask_lite' },
  { label: 'Deep Analysis', value: 'deep_analysis' },
];

const Shell = styled.div`
  padding: 24px;
`;

const Section = styled.section`
  width: 100%;
  padding: 18px;
  margin-bottom: 16px;
  border: 1px solid var(--portal-border);
  border-radius: 8px;
  background: var(--askone-panel-bg);
`;

const MetricGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
  gap: 10px;
`;

const Metric = styled.div`
  min-height: 78px;
  padding: 12px;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;
  background: #fff;
`;

const MetricLabel = styled.div`
  color: var(--askone-text-secondary);
  font-size: 12px;
`;

const MetricValue = styled.div`
  margin-top: 6px;
  color: var(--askone-text-primary);
  font-size: 24px;
  font-weight: 600;
  line-height: 28px;
`;

const ManifestBlock = styled.pre`
  max-height: 320px;
  padding: 12px;
  overflow: auto;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;
  background: #0f172a;
  color: #e2e8f0;
  font-size: 12px;
  line-height: 18px;
`;

const ResultProductStrip = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-top: 12px;
`;

const stateColor = (state: string) => {
  if (state === 'loadable') return 'green';
  if (state === 'blocked') return 'red';
  return 'default';
};

const kindColor = (kind: string) => {
  if (kind === 'runtime_tool') return 'blue';
  if (kind === 'result_product') return 'gold';
  if (kind === 'skill') return 'purple';
  return 'cyan';
};

const renderJson = (value: unknown) => JSON.stringify(value || {}, null, 2);

export default function CapabilityCenterPanel() {
  const [mode, setMode] = useState<CapabilityCenterMode>('deep_analysis');
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<CapabilityCenterView | null>(null);
  const [error, setError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');
    return fetch(`/api/config-center/capabilities?mode=${mode}`)
      .then((response) => response.json())
      .then((body) => {
        if (body.error) throw new Error(body.error);
        setView(body);
      })
      .catch((err) => {
        setView(null);
        setError(err.message || '能力中心加载失败');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [mode]);

  const rows = useMemo(() => buildCapabilityTableRows(view), [view]);
  const resultProducts = useMemo(
    () => rows.filter((row) => row.kind === 'result_product'),
    [rows],
  );
  const manifestTags = useMemo(
    () => buildManifestTags(view?.manifest),
    [view?.manifest],
  );

  const summary = view?.summary || {
    total: 0,
    loadable: 0,
    blocked: 0,
    notInMode: 0,
  };

  return (
    <Shell>
      <Section>
        <div className="d-flex justify-space-between align-center mb-4">
          <div>
            <Title level={4} className="mb-1">
              能力中心
            </Title>
            <Paragraph type="secondary" className="mb-0">
              Skill、MCP、工具和结果产品的项目级装载清单。
            </Paragraph>
          </div>
          <Space>
            <Select
              value={mode}
              options={modeOptions}
              style={{ width: 180 }}
              onChange={(nextMode: CapabilityCenterMode) => setMode(nextMode)}
            />
            <Button icon={<ReloadOutlined />} onClick={load}>
              刷新
            </Button>
          </Space>
        </div>

        <MetricGrid>
          <Metric>
            <MetricLabel>能力总数</MetricLabel>
            <MetricValue>{summary.total}</MetricValue>
          </Metric>
          <Metric>
            <MetricLabel>本模式加载</MetricLabel>
            <MetricValue>{summary.loadable}</MetricValue>
          </Metric>
          <Metric>
            <MetricLabel>阻断项</MetricLabel>
            <MetricValue>{summary.blocked}</MetricValue>
          </Metric>
          <Metric>
            <MetricLabel>当前模式不加载</MetricLabel>
            <MetricValue>{summary.notInMode}</MetricValue>
          </Metric>
        </MetricGrid>

        {error && (
          <Alert
            className="mt-4"
            type="error"
            showIcon
            message="能力中心加载失败"
            description={error}
          />
        )}
        {summary.blocked > 0 && !error && (
          <Alert
            className="mt-4"
            type="warning"
            showIcon
            message="存在不会进入运行时的能力"
            description="请检查项目策略、外部 MCP 验收状态、凭据引用和 Runtime Provider 状态。"
          />
        )}
      </Section>

      <Section>
        <div className="d-flex justify-space-between align-center mb-3">
          <div>
            <Text strong>运行时 Manifest 预览</Text>
          </div>
          <Space size={[6, 6]} wrap>
            {manifestTags.map((item) => (
              <Tag key={item.label}>
                {item.label} {item.value}
              </Tag>
            ))}
          </Space>
        </div>
        <Collapse ghost>
          <Collapse.Panel header="查看 Manifest JSON" key="manifest">
            <ManifestBlock>{renderJson(view?.manifest)}</ManifestBlock>
          </Collapse.Panel>
        </Collapse>
        {resultProducts.length > 0 && (
          <ResultProductStrip>
            <Text type="secondary">结果产品</Text>
            {resultProducts.map((item) => (
              <Tag color="gold" key={item.id}>
                {item.name}
              </Tag>
            ))}
          </ResultProductStrip>
        )}
      </Section>

      <Section>
        <Table
          loading={loading}
          rowKey="id"
          dataSource={rows}
          pagination={{ pageSize: 20 }}
          locale={{ emptyText: <Empty description="暂无能力数据" /> }}
          scroll={{ x: 1120 }}
          tableLayout="fixed"
          columns={[
            {
              title: '能力',
              width: 260,
              render: (_, row: CapabilityRow) => (
                <div>
                  <Text strong>{row.name}</Text>
                  <div className="gray-6 text-sm">{row.id}</div>
                  <Space size={[4, 4]} wrap className="mt-1">
                    <Tag color={kindColor(row.kind)}>{row.kindLabel}</Tag>
                    <Tag>{row.category}</Tag>
                  </Space>
                </div>
              ),
            },
            {
              title: '运行时状态',
              width: 150,
              render: (_, row: CapabilityRow) => (
                <Tag color={stateColor(row.state)}>{row.stateLabel}</Tag>
              ),
            },
            {
              title: '工具 / Skill',
              width: 300,
              render: (_, row: CapabilityRow) => (
                <Space size={[4, 4]} wrap>
                  {row.toolIds.map((toolId) => (
                    <Tag key={toolId}>{toolId}</Tag>
                  ))}
                  {row.skillIds.map((skillId) => (
                    <Tag color="purple" key={skillId}>
                      {skillId}
                    </Tag>
                  ))}
                  {!row.toolIds.length && !row.skillIds.length && (
                    <Text type="secondary">-</Text>
                  )}
                </Space>
              ),
            },
            {
              title: '说明 / 阻断原因',
              dataIndex: 'detail',
              width: 420,
              render: (value: string) => (
                <Text ellipsis title={value || '-'}>
                  {value || '-'}
                </Text>
              ),
            },
          ]}
        />
      </Section>
    </Shell>
  );
}
