import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { Alert, Modal, Space, Typography, message } from 'antd';
import ResultPreviewTrigger from '@/components/pages/home/result/ResultPreviewTrigger';
import { buildPreviewDataFromRecords } from './ResultDataUtils';

const SQLEditor = dynamic(() => import('@/components/editor/SQLEditor'), {
  ssr: false,
});

const { Text } = Typography;

export type AskOneAdjustSqlModalProps = {
  visible: boolean;
  sql: string;
  loading: boolean;
  previewLoading: boolean;
  onCancel: () => void;
  onPreview?: (sql: string) => any | Promise<any>;
  onSubmit: (sql: string) => void;
};

export default function AskOneAdjustSqlModal(props: AskOneAdjustSqlModalProps) {
  const {
    visible,
    sql,
    loading,
    previewLoading,
    onCancel,
    onPreview,
    onSubmit,
  } = props;
  const [draft, setDraft] = useState('');
  const [previewData, setPreviewData] = useState<any>(null);
  const [previewError, setPreviewError] = useState<any>(null);

  useEffect(() => {
    if (!visible) return;
    setDraft(sql || '');
    setPreviewData(null);
    setPreviewError(null);
  }, [visible, sql]);

  const getDraftSql = () => {
    const nextSql = draft.trim();
    if (!nextSql) {
      message.warning('请输入 SQL');
      return '';
    }
    return nextSql;
  };

  const handlePreview = async () => {
    if (!onPreview) return;
    const nextSql = getDraftSql();
    if (!nextSql) return;
    const data = await onPreview(nextSql);
    if (data?.error) {
      setPreviewData(null);
      setPreviewError({ message: data.error });
      return;
    }
    setPreviewError(null);
    setPreviewData(buildPreviewDataFromRecords(data?.records || []));
  };

  const handleSubmit = () => {
    const nextSql = getDraftSql();
    if (!nextSql) return;
    onSubmit(nextSql);
  };

  return (
    <Modal
      title="调整 SQL 并重新预览"
      centered
      destroyOnClose
      visible={visible}
      confirmLoading={loading}
      okText="运行预览"
      cancelText="取消"
      onOk={handleSubmit}
      onCancel={onCancel}
      width={800}
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="调整后会立即使用当前项目权限重新执行预览，并更新这条 Ask+ 结果。"
        />
        <SQLEditor
          value={draft}
          autoComplete
          autoFocus
          onChange={setDraft}
          toolbar={<Text className="text-sm gray-8">AskOne SQL</Text>}
        />
        {onPreview && (
          <ResultPreviewTrigger
            buttonLabel="预览数据"
            previewClassName="mt-2"
            loading={previewLoading}
            disabled={loading}
            error={previewError}
            previewData={previewData}
            maxRowsText="最多展示 50 行"
            renderPreview={Boolean(previewData || previewError)}
            onPreview={handlePreview}
          />
        )}
      </Space>
    </Modal>
  );
}
