import { Alert, Space } from 'antd';
import CopyOutlined from '@ant-design/icons/CopyOutlined';
import ResultActionBar from '@/components/pages/home/result/ResultActionBar';
import ResultMetaStrip from '@/components/pages/home/result/ResultMetaStrip';
import ResultSqlPanel from '@/components/pages/home/result/ResultSqlPanel';
import { copyText } from './AskOneResultUtils';

export type AskOneSqlResultTabProps = {
  answer: any;
  resultError?: any;
  executedSql: string;
  hasExecutedSql: boolean;
  canPreviewSql: boolean;
  canAdjustSql: boolean;
  canPersistSql: boolean;
  canSaveAsView: boolean;
  canPinResult: boolean;
  previewingSql: boolean;
  adjustingSql: boolean;
  savingSqlPair: boolean;
  savingView: boolean;
  pinningDashboard: boolean;
  sqlPairSaved: boolean;
  viewSaved: boolean;
  dashboardPinned: boolean;
  onPreviewSql: () => void;
  onOpenSqlModal: () => void;
  onSaveSqlPair: () => void;
  onOpenSaveViewModal: () => void;
  onPinToDashboard: () => void;
  variant?: 'default' | 'goose';
};

export default function AskOneSqlResultTab(props: AskOneSqlResultTabProps) {
  const {
    answer,
    resultError,
    executedSql,
    hasExecutedSql,
    canPreviewSql,
    canAdjustSql,
    canPersistSql,
    canSaveAsView,
    canPinResult,
    previewingSql,
    adjustingSql,
    savingSqlPair,
    savingView,
    pinningDashboard,
    sqlPairSaved,
    viewSaved,
    dashboardPinned,
    onPreviewSql,
    onOpenSqlModal,
    onSaveSqlPair,
    onOpenSaveViewModal,
    onPinToDashboard,
    variant = 'default',
  } = props;
  const showSqlNotice = Boolean(resultError) || variant !== 'goose';

  return (
    <Space
      data-askone-sql-tab-variant={variant}
      direction="vertical"
      size={12}
      style={{ width: '100%' }}
    >
      {showSqlNotice && (
        <Alert
          banner
          type={resultError ? 'error' : 'info'}
          message={
            resultError
              ? resultError.message || 'SQL 预览失败'
              : '默认展示 AskOne SQL。若本次执行产生了数据源可执行 SQL，会在下方同步展示。'
          }
          description={
            resultError?.sql
              ? `失败 SQL：${String(resultError.sql).slice(0, 1000)}`
              : undefined
          }
        />
      )}
      <ResultSqlPanel
        headerLeft={
          <ResultMetaStrip
            items={[
              { key: 'askone-sql', label: 'AskOne SQL', color: 'blue' },
              hasExecutedSql && {
                key: 'normalized-sql',
                label: '执行 SQL 已规范化',
              },
            ]}
          />
        }
        headerRight={
          <ResultActionBar
            actions={[
              {
                key: 'copy-sql',
                label: '复制 SQL',
                type: 'text',
                icon: <CopyOutlined />,
                onClick: () => copyText(answer.sql, 'AskOne SQL'),
              },
              canPreviewSql && {
                key: 'preview-sql',
                label: '重新预览',
                type: 'text',
                loading: previewingSql,
                onClick: onPreviewSql,
              },
              canAdjustSql && {
                key: 'adjust-sql',
                label: '调整 SQL',
                type: 'link',
                loading: adjustingSql,
                onClick: onOpenSqlModal,
              },
              canPersistSql && {
                key: 'save-sql-pair',
                label: sqlPairSaved ? '已保存' : '保存到知识库',
                type: 'link',
                disabled: sqlPairSaved,
                loading: savingSqlPair,
                onClick: onSaveSqlPair,
              },
              canSaveAsView && {
                key: 'save-view',
                label: viewSaved ? '已保存视图' : '保存为视图',
                type: 'link',
                disabled: viewSaved,
                loading: savingView,
                onClick: onOpenSaveViewModal,
              },
              canPinResult && {
                key: 'pin-dashboard',
                label: dashboardPinned ? '再次固定' : '固定到看板',
                type: 'link',
                loading: pinningDashboard,
                onClick: onPinToDashboard,
              },
            ]}
          />
        }
        code={answer.sql}
        maxHeight="320"
        copyable
      />
      {hasExecutedSql && (
        <ResultSqlPanel
          headerLeft={
            <ResultMetaStrip
              items={[
                { key: 'executed-sql', label: '执行 SQL', color: 'geekblue' },
                { key: 'dialect', label: '数据源方言' },
              ]}
            />
          }
          headerRight={
            <ResultActionBar
              actions={[
                {
                  key: 'copy-executed-sql',
                  label: '复制执行 SQL',
                  type: 'text',
                  icon: <CopyOutlined />,
                  onClick: () => copyText(executedSql, '执行 SQL'),
                },
              ]}
            />
          }
          code={executedSql}
          maxHeight="260"
          copyable
        />
      )}
    </Space>
  );
}
