import { Button, Table, Typography } from 'antd';
import DownloadOutlined from '@ant-design/icons/DownloadOutlined';
import FileExcelOutlined from '@ant-design/icons/FileExcelOutlined';
import FileImageOutlined from '@ant-design/icons/FileImageOutlined';
import FileOutlined from '@ant-design/icons/FileOutlined';
import FilePdfOutlined from '@ant-design/icons/FilePdfOutlined';
import FilePptOutlined from '@ant-design/icons/FilePptOutlined';
import FileWordOutlined from '@ant-design/icons/FileWordOutlined';
import styled from 'styled-components';
import { askOneArtifactDataUrl } from './AskOneResultUtils';
import {
  getInlineArtifactPreviewKind,
  splitInlineArtifacts,
} from './AskOneInlineArtifactsModel';
import { getArtifactCardViewModels } from './ResultArtifactCardsModel';

const { Text } = Typography;

const InlineArtifacts = styled.div`
  display: grid;
  gap: 12px;
  margin-top: 12px;
  white-space: normal;
`;

const InlineTitle = styled.div`
  color: #334155;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
`;

const PreviewStack = styled.div`
  display: grid;
  gap: 12px;
`;

const PreviewPanel = styled.figure`
  display: grid;
  gap: 8px;
  margin: 0;
  padding-top: 10px;
  border-top: 1px solid #edf1f7;
`;

const PreviewCaption = styled.figcaption`
  color: #64748b;
  font-size: 12px;
  line-height: 1.5;
`;

const PreviewImage = styled.img`
  display: block;
  max-width: 100%;
  max-height: 440px;
  object-fit: contain;
  background: #fff;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 6px;
`;

const CsvPreview = styled.div`
  overflow: hidden;
  background: #fff;
  border: 1px solid #edf1f7;
  border-radius: 6px;
`;

const FileList = styled.div`
  display: grid;
  gap: 0;
  border-top: 1px solid #edf1f7;
`;

const FileRow = styled.div`
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  min-height: 44px;
  padding: 9px 0;
  border-bottom: 1px solid #edf1f7;
`;

const FileIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #3b82f6;
  font-size: 17px;
`;

const FileText = styled.div`
  min-width: 0;
`;

const FileMeta = styled.div`
  overflow: hidden;
  color: #64748b;
  font-size: 12px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const decodeBase64Text = (value: string) => {
  if (typeof atob !== 'function') return '';
  try {
    return decodeURIComponent(
      Array.from(atob(value || ''))
        .map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    ).replace(/^\uFEFF/, '');
  } catch {
    return '';
  }
};

const parseCsvPreview = (artifact: any) => {
  if (!artifact.contentBase64) return null;
  const text = decodeBase64Text(artifact.contentBase64);
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  const headers = lines[0].split(',').map((item) => item.trim());
  const rows = lines.slice(1, 21).map((line, index) => {
    const values = line.split(',');
    return headers.reduce(
      (record, header, columnIndex) => ({
        ...record,
        key: index,
        [header]: values[columnIndex] || '',
      }),
      { key: index },
    );
  });
  return {
    columns: headers.map((header) => ({
      title: header,
      dataIndex: header,
      key: header,
      ellipsis: true,
    })),
    rows,
  };
};

const iconByKind = (kind: string) => {
  if (['ppt', 'pptx'].includes(kind)) return <FilePptOutlined />;
  if (['xls', 'xlsx', 'csv'].includes(kind)) return <FileExcelOutlined />;
  if (['doc', 'docx'].includes(kind)) return <FileWordOutlined />;
  if (['pdf'].includes(kind)) return <FilePdfOutlined />;
  if (
    ['png', 'jpg', 'jpeg', 'svg', 'gif', 'webp', 'image', 'chart'].includes(
      kind,
    )
  ) {
    return <FileImageOutlined />;
  }
  return <FileOutlined />;
};

const renderPreview = (file: any, index: number) => {
  const previewKind = getInlineArtifactPreviewKind(file);
  const src = file.downloadUrl || askOneArtifactDataUrl(file);
  const csv = previewKind === 'csv' ? parseCsvPreview(file) : null;

  if (previewKind === 'image' && src) {
    return (
      <PreviewPanel
        key={`${file.filename || file.artifactId}-preview-${index}`}
      >
        <PreviewCaption>{file.filename || '生成图片'}</PreviewCaption>
        <PreviewImage src={src} alt={file.filename || '生成图片'} />
      </PreviewPanel>
    );
  }

  if (csv) {
    return (
      <PreviewPanel
        key={`${file.filename || file.artifactId}-preview-${index}`}
      >
        <PreviewCaption>{file.filename || '生成数据'}</PreviewCaption>
        <CsvPreview>
          <Table
            size="small"
            pagination={false}
            scroll={{ x: true }}
            columns={csv.columns}
            dataSource={csv.rows}
          />
        </CsvPreview>
      </PreviewPanel>
    );
  }

  return null;
};

export default function AskOneInlineArtifacts({ files }: { files: any[] }) {
  const { previewable, downloadable } = splitInlineArtifacts(files);
  if (!downloadable.length) return null;

  const fileRows = getArtifactCardViewModels(downloadable);

  return (
    <InlineArtifacts>
      <InlineTitle>生成结果</InlineTitle>
      {previewable.length > 0 && (
        <PreviewStack>
          {previewable.map(renderPreview).filter(Boolean)}
        </PreviewStack>
      )}
      <FileList>
        {fileRows.map((file) => (
          <FileRow key={file.key}>
            <FileIcon>{iconByKind(file.kind)}</FileIcon>
            <FileText>
              <Text strong ellipsis title={file.filename}>
                {file.filename}
              </Text>
              <FileMeta title={`${file.kindLabel} · ${file.subtitle}`}>
                {file.kindLabel} · {file.subtitle}
              </FileMeta>
            </FileText>
            <Button
              size="small"
              type="link"
              icon={<DownloadOutlined />}
              href={file.href}
              download={file.filename}
              disabled={!file.downloadable}
            >
              下载
            </Button>
          </FileRow>
        ))}
      </FileList>
    </InlineArtifacts>
  );
}
