import type { ReactNode } from 'react';
import { useMemo } from 'react';
import DownloadOutlined from '@ant-design/icons/DownloadOutlined';
import { BinocularsIcon } from '@/utils/icons';
import ResultActionBar from './ResultActionBar';
import ResultDataPreview from './ResultDataPreview';
import {
  buildRecordsFromPreviewData,
  getPreviewDataColumns,
} from './ResultDataUtils';
import { downloadCsv, downloadExcel } from './AskOneResultUtils';

type Props = {
  className?: string;
  previewClassName?: string;
  buttonLabel?: ReactNode;
  loading: boolean;
  previewData?: any;
  error?: any;
  note?: string;
  maxRowsText?: string;
  captureName?: string;
  dataGuideId?: string;
  renderPreview?: boolean;
  copyable?: boolean;
  downloadable?: boolean;
  disabled?: boolean;
  onPreview: () => void | Promise<void>;
};

export default function ResultPreviewTrigger(props: Props) {
  const {
    className,
    previewClassName = 'mt-2 mb-3',
    buttonLabel = '查看结果',
    loading,
    previewData,
    error,
    note,
    maxRowsText,
    captureName,
    dataGuideId,
    renderPreview = Boolean(previewData || error),
    copyable,
    downloadable,
    disabled,
    onPreview,
  } = props;
  const records = useMemo(
    () => buildRecordsFromPreviewData(previewData),
    [previewData],
  );
  const columns = useMemo(
    () => getPreviewDataColumns(previewData).map((column) => column.name),
    [previewData],
  );
  const hasDownloadData = Boolean(
    downloadable && records.length && columns.length,
  );

  return (
    <div className={className}>
      <ResultActionBar
        actions={[
          {
            key: 'preview-data',
            label: buttonLabel,
            icon: (
              <BinocularsIcon
                style={{
                  paddingBottom: 2,
                  marginRight: 8,
                }}
              />
            ),
            loading,
            disabled,
            captureName,
            onClick: onPreview,
          },
          hasDownloadData && {
            key: 'download-csv',
            label: '下载 CSV',
            icon: <DownloadOutlined />,
            onClick: () => downloadCsv(records, columns),
          },
          hasDownloadData && {
            key: 'download-excel',
            label: '下载 Excel',
            icon: <DownloadOutlined />,
            onClick: () => downloadExcel(records, columns),
          },
        ]}
      />
      {renderPreview && (
        <ResultDataPreview
          className={previewClassName}
          error={error}
          loading={loading}
          previewData={previewData}
          note={note}
          maxRowsText={maxRowsText}
          copyable={copyable}
          data-guideid={dataGuideId}
        />
      )}
    </div>
  );
}
