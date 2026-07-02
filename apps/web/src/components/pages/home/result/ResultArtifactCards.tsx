import { Button, Tag, Tooltip, Typography } from 'antd';
import DownloadOutlined from '@ant-design/icons/DownloadOutlined';
import FileExcelOutlined from '@ant-design/icons/FileExcelOutlined';
import FileImageOutlined from '@ant-design/icons/FileImageOutlined';
import FileOutlined from '@ant-design/icons/FileOutlined';
import FilePptOutlined from '@ant-design/icons/FilePptOutlined';
import FileWordOutlined from '@ant-design/icons/FileWordOutlined';
import styled from 'styled-components';
import { getArtifactCardViewModels } from './ResultArtifactCardsModel';

const { Text } = Typography;

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
`;

const Card = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 154px;
  padding: 14px;
  background: #fff;
  border: 1px solid rgba(15, 23, 42, 0.1);
  border-radius: 8px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
`;

const Header = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
`;

const TitleGroup = styled.div`
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  gap: 10px;
  min-width: 0;
`;

const FileIcon = styled.div`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  color: #1677ff;
  background: #eaf3ff;
  border-radius: 8px;
  font-size: 18px;
`;

const FileTitle = styled.div`
  min-width: 0;
`;

const MetaLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.45;
`;

const ArtifactId = styled.code`
  display: inline-block;
  max-width: 100%;
  padding: 2px 6px;
  overflow: hidden;
  color: #475569;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: #f8fafc;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 5px;
`;

const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
`;

const KindTag = styled(Tag)`
  flex-shrink: 0;
  margin-right: 0;
  color: #1677ff;
  background: #eaf3ff;
  border-color: #cfe4ff;
  border-radius: 999px;
`;

const iconByKind = (kind: string) => {
  if (['ppt', 'pptx'].includes(kind)) return <FilePptOutlined />;
  if (['xls', 'xlsx', 'csv'].includes(kind)) return <FileExcelOutlined />;
  if (['doc', 'docx'].includes(kind)) return <FileWordOutlined />;
  if (['png', 'jpg', 'jpeg', 'svg', 'image', 'chart'].includes(kind)) {
    return <FileImageOutlined />;
  }
  return <FileOutlined />;
};

export default function ResultArtifactCards({ files }: { files: any[] }) {
  if (!files?.length) return null;
  const viewModels = getArtifactCardViewModels(files);
  return (
    <Grid>
      {viewModels.map((file) => {
        return (
          <Card key={file.key}>
            <Header>
              <TitleGroup>
                <FileIcon>{iconByKind(file.kind)}</FileIcon>
                <FileTitle>
                  <Text strong ellipsis title={file.filename}>
                    {file.filename}
                  </Text>
                  <MetaLine>{file.subtitle}</MetaLine>
                </FileTitle>
              </TitleGroup>
              <KindTag>{file.kindLabel}</KindTag>
            </Header>
            <Tooltip title={file.mimeType}>
              <MetaLine>{file.mimeType}</MetaLine>
            </Tooltip>
            {file.artifactId && (
              <ArtifactId title={file.artifactId}>{file.artifactId}</ArtifactId>
            )}
            <Footer>
              <Text type="secondary">
                {file.registered ? '可追踪产物' : '临时产物'}
              </Text>
              <Button
                size="small"
                type="primary"
                icon={<DownloadOutlined />}
                href={file.href}
                download={file.filename}
                disabled={!file.downloadable}
              >
                下载
              </Button>
            </Footer>
          </Card>
        );
      })}
    </Grid>
  );
}
