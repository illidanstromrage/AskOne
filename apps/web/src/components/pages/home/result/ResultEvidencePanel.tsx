import { Tag, Typography } from 'antd';
import styled from 'styled-components';

const { Text } = Typography;

const Panel = styled.div`
  display: grid;
  gap: 12px;
  padding: 14px;
  background: #fff;
  border: 1px solid rgba(15, 23, 42, 0.1);
  border-radius: 8px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
`;

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

const Header = styled(Row)`
  justify-content: space-between;
`;

const TitleGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const EvidenceGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 8px;
`;

const EvidenceItem = styled.div`
  min-width: 0;
  padding: 10px;
  background: #f8fafc;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 7px;
`;

const Label = styled.div`
  color: #64748b;
  font-size: 12px;
`;

const Value = styled.div`
  margin-top: 3px;
  overflow: hidden;
  color: #111827;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const kindLabel = (kind: string) => {
  const normalized = String(kind || '').toLowerCase();
  if (normalized.startsWith('mcp:')) {
    return `MCP ${String(kind).slice(4)}`;
  }
  if (normalized.startsWith('tool:')) {
    return `Tool ${String(kind).slice(5)}`;
  }
  const map: Record<string, string> = {
    ppt: 'PPT',
    pptx: 'PPTX',
    xlsx: 'Excel',
    xls: 'Excel',
    csv: 'CSV',
    docx: 'Word',
    doc: 'Word',
    image: 'Image',
    png: 'Image',
    jpg: 'Image',
    jpeg: 'Image',
    svg: 'Image',
  };
  return map[normalized] || normalized.toUpperCase();
};

export default function ResultEvidencePanel({
  evidence,
}: {
  evidence?: {
    runtimeStatus?: string;
    runtimeKey?: string;
    executionId?: string;
    traceId?: string;
    artifactKinds?: string[];
    failedToolCallCount?: number;
  };
}) {
  if (!evidence) return null;
  const artifactKinds = evidence.artifactKinds || [];
  return (
    <Panel>
      <Header>
        <TitleGroup>
          <Text strong>执行证据</Text>
          <Text type="secondary" className="text-xs">
            Runtime、执行记录、Trace、工具与产物统一归档
          </Text>
        </TitleGroup>
        {Number(evidence.failedToolCallCount || 0) > 0 && (
          <Tag color="red">工具失败 {evidence.failedToolCallCount}</Tag>
        )}
        {evidence.runtimeStatus && (
          <Tag color="blue">{evidence.runtimeStatus}</Tag>
        )}
      </Header>
      <EvidenceGrid>
        <EvidenceItem>
          <Label>Runtime</Label>
          <Value title={evidence.runtimeKey || '-'}>
            {evidence.runtimeKey || '-'}
          </Value>
        </EvidenceItem>
        <EvidenceItem>
          <Label>Execution</Label>
          <Value title={evidence.executionId || '-'}>
            {evidence.executionId || '-'}
          </Value>
        </EvidenceItem>
        <EvidenceItem>
          <Label>Trace</Label>
          <Value title={evidence.traceId || '-'}>
            {evidence.traceId || '-'}
          </Value>
        </EvidenceItem>
      </EvidenceGrid>
      {!!artifactKinds.length && (
        <Row>
          {artifactKinds.map((kind) => (
            <Tag key={kind}>{kindLabel(kind)}</Tag>
          ))}
        </Row>
      )}
      {!artifactKinds.length && (
        <Text type="secondary" className="text-xs">
          暂无文件产物
        </Text>
      )}
    </Panel>
  );
}
