import { Space } from 'antd';
import CopyOutlined from '@ant-design/icons/CopyOutlined';
import DownloadOutlined from '@ant-design/icons/DownloadOutlined';
import ResultActionBar from '@/components/pages/home/result/ResultActionBar';
import ResultDataAccessAlert from '@/components/pages/home/result/ResultDataAccessAlert';
import ResultDataPreview from '@/components/pages/home/result/ResultDataPreview';
import ResultToolbar from '@/components/pages/home/result/ResultToolbar';
import { copyText, downloadCsv, downloadExcel } from './AskOneResultUtils';

export type AskOneDataResultTabProps = {
  resultLabel: string;
  data: any;
  resultError?: any;
  records: any[];
  resultColumnKeys: string[];
  previewRecords: any[];
  previewData: any;
  totalRows?: number;
  returnedRows: number;
  columnMasksApplied: any[];
  rowFiltersConfigured: number;
  rowFiltersApplied: any[];
  variant?: 'default' | 'goose';
};

export default function AskOneDataResultTab(props: AskOneDataResultTabProps) {
  const {
    resultLabel,
    data,
    resultError,
    records,
    resultColumnKeys,
    previewRecords,
    previewData,
    totalRows,
    returnedRows,
    columnMasksApplied,
    rowFiltersConfigured,
    rowFiltersApplied,
    variant = 'default',
  } = props;
  const hasRecords = records.length > 0;

  return (
    <Space
      data-askone-data-tab-variant={variant}
      direction="vertical"
      size={10}
      style={{ width: '100%' }}
    >
      <ResultToolbar
        meta={[
          { key: 'label', label: resultLabel, color: 'blue' },
          resultError && {
            key: 'result-error',
            label: '预览失败',
            color: 'red',
          },
          !resultError &&
            data && {
              key: 'result-status',
              label: hasRecords ? '预览成功' : '空结果',
              color: hasRecords ? 'green' : 'default',
            },
          !resultError && {
            key: 'preview-rows',
            label: `展示前 ${previewRecords.length} 行`,
          },
          returnedRows > 0 && {
            key: 'returned-rows',
            label: `返回 ${returnedRows} 行`,
          },
          typeof totalRows === 'number' &&
            totalRows !== returnedRows && {
              key: 'total-rows',
              label: `总数 ${totalRows} 行`,
            },
          data?.normalized && {
            key: 'normalized',
            label: '已规范化数据名',
            color: 'geekblue',
          },
          columnMasksApplied.length > 0 && {
            key: 'column-masks',
            label: `已脱敏 ${columnMasksApplied.length} 列`,
            color: 'orange',
          },
          rowFiltersApplied.length > 0 && {
            key: 'row-filters',
            label: `已执行行级过滤 ${rowFiltersApplied.length} 条`,
            color: 'green',
          },
        ]}
        actions={
          <ResultActionBar
            actions={[
              {
                key: 'copy-result',
                label: '复制结果',
                icon: <CopyOutlined />,
                disabled: !hasRecords,
                onClick: () =>
                  copyText(JSON.stringify(previewRecords, null, 2), '结果数据'),
              },
              {
                key: 'download-csv',
                label: '下载 CSV',
                icon: <DownloadOutlined />,
                disabled: !hasRecords,
                onClick: () => downloadCsv(records, resultColumnKeys),
              },
              {
                key: 'download-excel',
                label: '下载 Excel',
                icon: <DownloadOutlined />,
                disabled: !hasRecords,
                onClick: () => downloadExcel(records, resultColumnKeys),
              },
            ]}
          />
        }
      />
      <ResultDataAccessAlert
        columnMasksApplied={columnMasksApplied}
        rowFiltersConfigured={rowFiltersConfigured}
        rowFiltersApplied={rowFiltersApplied}
      />
      <ResultDataPreview
        loading={false}
        error={resultError}
        previewData={previewData}
        emptyDescription="查询已完成，但没有返回符合条件的数据。"
        maxRowsText={
          records.length > previewRecords.length
            ? `已展示前 ${previewRecords.length} 行，可下载 CSV 查看完整结果`
            : undefined
        }
      />
    </Space>
  );
}
