import { Drawer, Typography, Tag } from 'antd';
import styled from 'styled-components';
import { getAbsoluteTime } from '@/utils/time';
import { DrawerAction } from '@/hooks/useDrawerAction';
import CheckCircleOutlined from '@ant-design/icons/CheckCircleOutlined';
import CloseCircleOutlined from '@ant-design/icons/CloseCircleOutlined';
import JsonCodeBlock from '@/components/code/JsonCodeBlock';
import { ApiHistoryResponse } from '@/apollo/client/graphql/__types__';

type Props = DrawerAction<ApiHistoryResponse> & {
  loading?: boolean;
};

export default function DetailsDrawer(props: Props) {
  const { visible, onClose, defaultValue } = props;

  const {
    threadId,
    apiType,
    createdAt,
    durationMs,
    statusCode,
    headers,
    requestPayload,
    responsePayload,
  } = defaultValue || {};

  const getStatusTag = (status?: number) => {
    if (!status) return <Tag>-</Tag>;
    const isSuccess = status >= 200 && status < 300;
    return (
      <Tag
        icon={isSuccess ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
        color={isSuccess ? 'success' : 'error'}
      >
        {status}
      </Tag>
    );
  };

  return (
    <StyledDrawer
      visible={visible}
      title="API 详情"
      width={760}
      closable
      destroyOnClose
      onClose={onClose}
      footer={null}
    >
      <DetailMetricGrid>
        <DetailMetric>
          <DetailLabel>API 类型</DetailLabel>
          <DetailValue>
            <Tag>{apiType?.toLowerCase() || '-'}</Tag>
          </DetailValue>
        </DetailMetric>
        <DetailMetric>
          <DetailLabel>状态码</DetailLabel>
          <DetailValue>{getStatusTag(statusCode)}</DetailValue>
        </DetailMetric>
        <DetailMetric>
          <DetailLabel>耗时</DetailLabel>
          <DetailValue>{durationMs ?? '-'} ms</DetailValue>
        </DetailMetric>
        <DetailMetric>
          <DetailLabel>创建时间</DetailLabel>
          <DetailValue>{getAbsoluteTime(createdAt)}</DetailValue>
        </DetailMetric>
      </DetailMetricGrid>

      <DetailPanel>
        <DetailLabel>会话 ID</DetailLabel>
        <Typography.Paragraph copyable={{ text: threadId }} className="mb-0">
          {threadId || '-'}
        </Typography.Paragraph>
      </DetailPanel>

      <DetailPanel>
        <DetailLabel>请求头</DetailLabel>
        <JsonCodeBlock
          code={headers}
          backgroundColor="var(--gray-2)"
          maxHeight="400"
          copyable
        />
      </DetailPanel>

      <DetailPanel>
        <DetailLabel>请求内容</DetailLabel>
        <JsonCodeBlock
          code={requestPayload}
          backgroundColor="var(--gray-2)"
          maxHeight="400"
          copyable
        />
      </DetailPanel>

      <DetailPanel>
        <DetailLabel>响应内容</DetailLabel>
        <JsonCodeBlock
          code={responsePayload}
          backgroundColor="var(--gray-2)"
          maxHeight="400"
          copyable
        />
      </DetailPanel>
    </StyledDrawer>
  );
}

const StyledDrawer = styled(Drawer)`
  .ant-drawer-header {
    padding: 14px 16px;
    border-bottom-color: var(--askone-border-subtle);
  }

  .ant-drawer-title {
    color: var(--askone-text-primary);
    font-size: 16px;
    font-weight: 700;
    line-height: 22px;
  }

  .ant-drawer-body {
    padding: 16px;
    color: var(--askone-text-primary);
    background: linear-gradient(180deg, rgba(248, 252, 255, 0.92), #f4f7fb);
    font-size: 13px;
    line-height: 1.6;
  }

  .ant-tag {
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    line-height: 20px;
  }

  .ant-typography {
    color: var(--askone-text-primary);
    font-size: 13px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
`;

const DetailMetricGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;

  @media (max-width: 640px) {
    grid-template-columns: 1fr;
  }
`;

const DetailMetric = styled.div`
  min-height: 74px;
  padding: 12px;
  background: #fff;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;
`;

const DetailPanel = styled.div`
  padding: 12px;
  margin-bottom: 12px;
  background: #fff;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;
`;

const DetailLabel = styled.div`
  margin-bottom: 6px;
  color: var(--askone-text-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
`;

const DetailValue = styled.div`
  color: var(--askone-text-primary);
  font-size: 14px;
  font-weight: 650;
  line-height: 22px;
  overflow-wrap: anywhere;
`;
