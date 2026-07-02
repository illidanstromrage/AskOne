import { Empty, Typography } from 'antd';
import PreviewData from '@/components/dataPreview/PreviewData';

const { Text } = Typography;

type Props = {
  className?: string;
  'data-guideid'?: string;
  previewData?: any;
  loading: boolean;
  error?: any;
  note?: string;
  maxRowsText?: string;
  emptyDescription?: string;
  copyable?: boolean;
};

export default function ResultDataPreview(props: Props) {
  const {
    className,
    'data-guideid': dataGuideId,
    previewData,
    loading,
    error,
    note,
    maxRowsText,
    emptyDescription = '没有找到符合当前查询条件的数据。',
    copyable,
  } = props;

  return (
    <div className={className} data-guideid={dataGuideId}>
      {note && (
        <Text type="secondary" className="text-sm">
          {note}
        </Text>
      )}
      <PreviewData
        error={error}
        loading={loading}
        previewData={previewData}
        copyable={copyable}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={emptyDescription}
            />
          ),
        }}
      />
      {maxRowsText && (
        <div className="text-right">
          <Text className="text-base gray-6">{maxRowsText}</Text>
        </div>
      )}
    </div>
  );
}
