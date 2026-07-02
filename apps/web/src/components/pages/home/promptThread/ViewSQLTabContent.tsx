import Image from 'next/image';
import { useEffect } from 'react';
import { Alert, Divider, message, Space, Switch, Typography } from 'antd';
import CheckOutlined from '@ant-design/icons/CheckOutlined';
import CloseOutlined from '@ant-design/icons/CloseOutlined';
import CodeFilled from '@ant-design/icons/CodeFilled';
import { nextTick } from '@/utils/time';
import useNativeSQL from '@/hooks/useNativeSQL';
import { DATA_SOURCE_OPTIONS } from '@/components/pages/setup/utils';
import { Props as AnswerResultProps } from '@/components/pages/home/promptThread/AnswerResult';
import usePromptThreadStore from '@/components/pages/home/promptThread/store';
import { usePreviewDataMutation } from '@/apollo/client/graphql/home.generated';
import ResultActionBar from '@/components/pages/home/result/ResultActionBar';
import ResultPreviewTrigger from '@/components/pages/home/result/ResultPreviewTrigger';
import ResultSqlPanel from '@/components/pages/home/result/ResultSqlPanel';

const { Text } = Typography;

export default function ViewSQLTabContent(props: AnswerResultProps) {
  const { isLastThreadResponse, onInitPreviewDone, threadResponse } = props;

  const { onOpenAdjustSQLModal } = usePromptThreadStore();
  const { fetchNativeSQL, nativeSQLResult } = useNativeSQL();
  const [previewData, previewDataResult] = usePreviewDataMutation({
    onError: (error) => console.error(error),
  });

  const onPreviewData = async () => {
    await previewData({ variables: { where: { responseId: id } } });
  };

  const autoTriggerPreviewDataButton = async () => {
    await nextTick();
    await onPreviewData();
    await nextTick();
    onInitPreviewDone();
  };

  // when is the last step of the last thread response, auto trigger preview data button
  useEffect(() => {
    if (isLastThreadResponse) {
      autoTriggerPreviewDataButton();
    }
  }, [isLastThreadResponse]);

  const { id, sql } = threadResponse;

  const { hasNativeSQL, dataSourceType } = nativeSQLResult;
  const showNativeSQL = hasNativeSQL;

  const sqls =
    nativeSQLResult.nativeSQLMode && nativeSQLResult.loading === false
      ? nativeSQLResult.data
      : sql;

  const onChangeNativeSQL = async (checked: boolean) => {
    nativeSQLResult.setNativeSQLMode(checked);
    checked && fetchNativeSQL({ variables: { responseId: id } });
  };

  const onCopy = () => {
    if (!nativeSQLResult.nativeSQLMode) {
      message.success(
        <>
          已复制 AskOne SQL。该方言用于 AskOne
          语义引擎，不一定能直接在原始数据库执行。
          {hasNativeSQL && (
            <>
              {' '}
              点击“<b>显示原始 SQL</b>”可查看数据库可执行版本。
            </>
          )}
        </>,
      );
    }
  };

  return (
    <div className="gray-10 p-6 pb-4" style={{ fontSize: 13, lineHeight: 1.6 }}>
      <Alert
        banner
        className="mb-3 adm-alert-info"
        message={
          <>
            默认展示 AskOne SQL。如果需要在原始数据库执行，请点击“显示原始
            SQL”查看对应数据源语法。
            <Typography.Link
              className="underline ml-1"
              href="/settings"
              target="_blank"
              rel="noopener noreferrer"
            >
              了解 AskOne SQL
            </Typography.Link>
          </>
        }
        type="info"
      />
      <ResultSqlPanel
        className="p-0 mb-3"
        headerLeft={
          nativeSQLResult.nativeSQLMode ? (
            <>
              <Image
                className="mr-2"
                src={DATA_SOURCE_OPTIONS[dataSourceType].logo}
                alt={DATA_SOURCE_OPTIONS[dataSourceType].label}
                width="22"
                height="22"
              />
              <Text className="gray-8 text-medium text-sm">
                {DATA_SOURCE_OPTIONS[dataSourceType].label}
              </Text>
            </>
          ) : (
            <span className="d-flex align-center gx-2">
              <CodeFilled style={{ color: 'var(--portal-ink)' }} />
              <Text className="gray-8 text-medium text-sm">AskOne SQL</Text>
            </span>
          )
        }
        headerRight={
          <Space split={<Divider type="vertical" className="m-0" />}>
            {showNativeSQL && (
              <div
                className="d-flex align-center cursor-pointer"
                onClick={() =>
                  onChangeNativeSQL(!nativeSQLResult.nativeSQLMode)
                }
              >
                <Switch
                  checkedChildren={<CheckOutlined />}
                  unCheckedChildren={<CloseOutlined />}
                  className="mr-2"
                  size="small"
                  checked={nativeSQLResult.nativeSQLMode}
                  loading={nativeSQLResult.loading}
                />
                <Text className="gray-8 text-medium text-base">
                  显示原始 SQL
                </Text>
              </div>
            )}
            <ResultActionBar
              actions={[
                {
                  key: 'adjust-sql',
                  label: '调整 SQL',
                  type: 'link',
                  icon: <CodeFilled />,
                  captureName: 'view_sql_copy_sql',
                  onClick: () => onOpenAdjustSQLModal({ sql, responseId: id }),
                },
              ]}
            />
          </Space>
        }
        code={sqls}
        maxHeight="300"
        loading={nativeSQLResult.loading}
        copyable
        onCopy={onCopy}
      />
      <ResultPreviewTrigger
        className="mt-6"
        loading={previewDataResult.loading}
        error={previewDataResult.error}
        previewData={previewDataResult?.data?.previewData}
        maxRowsText="最多展示 500 行"
        renderPreview={Boolean(previewDataResult?.data?.previewData)}
        downloadable
        captureName="view_sql_preview_data"
        onPreview={onPreviewData}
      />
    </div>
  );
}
