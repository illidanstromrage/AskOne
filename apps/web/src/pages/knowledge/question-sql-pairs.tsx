import dynamic from 'next/dynamic';
import { Button, message, Table, TableColumnsType, Typography } from 'antd';
import { format } from 'sql-formatter';
import styled from 'styled-components';
import SiderLayout from '@/components/layouts/SiderLayout';
import PageLayout from '@/components/layouts/PageLayout';
import useHomeSidebar from '@/hooks/useHomeSidebar';
import FunctionOutlined from '@ant-design/icons/FunctionOutlined';
import { MORE_ACTION } from '@/utils/enum';
import { getCompactTime } from '@/utils/time';
import useDrawerAction from '@/hooks/useDrawerAction';
import useModalAction from '@/hooks/useModalAction';
import { MoreButton } from '@/components/ActionButton';
import { SQLPairDropdown } from '@/components/diagram/CustomDropdown';
import QuestionSQLPairModal from '@/components/modals/QuestionSQLPairModal';
import SQLPairDrawer from '@/components/pages/knowledge/SQLPairDrawer';
import { SqlPair } from '@/apollo/client/graphql/__types__';
import {
  useSqlPairsQuery,
  useCreateSqlPairMutation,
  useUpdateSqlPairMutation,
  useDeleteSqlPairMutation,
} from '@/apollo/client/graphql/sqlPairs.generated';

const SQLCodeBlock = dynamic(() => import('@/components/code/SQLCodeBlock'), {
  ssr: false,
});

const { Paragraph, Text } = Typography;

const KnowledgeTable = styled(Table)`
  .ant-table {
    color: var(--askone-text-primary);
    font-size: 13px;
    line-height: 21px;
  }

  .ant-table-thead > tr > th {
    color: var(--askone-text-muted);
    font-size: 12px;
    font-weight: 700;
    background: #f8fafc;
  }

  .ant-typography {
    margin-bottom: 0;
    color: var(--askone-text-primary);
    font-size: 13px;
    line-height: 21px;
  }
`;

export default function ManageQuestionSQLPairs() {
  const homeSidebar = useHomeSidebar();
  const questionSqlPairModal = useModalAction();
  const sqlPairDrawer = useDrawerAction();

  const { data, loading } = useSqlPairsQuery({
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first',
  });
  const sqlPairs = data?.sqlPairs || [];

  const getBaseOptions = (options) => {
    return {
      onError: (error) => {
        console.error(error);
        message.error(error.message || '操作失败');
      },
      refetchQueries: ['SqlPairs'],
      awaitRefetchQueries: true,
      ...options,
    };
  };

  const [createSqlPairMutation, { loading: createSqlPairLoading }] =
    useCreateSqlPairMutation(
      getBaseOptions({
        onCompleted: () => {
          message.success('问题与 SQL 已创建');
        },
      }),
    );

  const [deleteSqlPairMutation] = useDeleteSqlPairMutation(
    getBaseOptions({
      onCompleted: () => {
        message.success('问题与 SQL 已删除');
      },
    }),
  );

  const [editSqlPairMutation, { loading: editSqlPairLoading }] =
    useUpdateSqlPairMutation(
      getBaseOptions({
        onCompleted: () => {
          message.success('问题与 SQL 已更新');
        },
      }),
    );

  const onMoreClick = async (payload) => {
    const { type, data } = payload;
    if (type === MORE_ACTION.DELETE) {
      await deleteSqlPairMutation({
        variables: { where: { id: data.id } },
      });
    } else if (type === MORE_ACTION.EDIT) {
      questionSqlPairModal.openModal(data);
    } else if (type === MORE_ACTION.VIEW_SQL_PAIR) {
      sqlPairDrawer.openDrawer({ ...data, sql: format(data.sql) });
    }
  };

  const columns: TableColumnsType<SqlPair> = [
    {
      title: '问题',
      dataIndex: 'question',
      width: 300,
      render: (question) => (
        <Paragraph title={question} ellipsis={{ rows: 2 }}>
          {question}
        </Paragraph>
      ),
    },
    {
      title: 'SQL 语句',
      dataIndex: 'sql',
      width: '60%',
      render: (sql) => (
        <div style={{ width: '100%' }}>
          <SQLCodeBlock code={sql} maxHeight="130" />
        </div>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 130,
      render: (time) => <Text className="gray-7">{getCompactTime(time)}</Text>,
    },
    {
      key: 'action',
      width: 64,
      align: 'center',
      fixed: 'right',
      render: (_, record) => (
        <SQLPairDropdown onMoreClick={onMoreClick} data={record}>
          <MoreButton className="gray-8" />
        </SQLPairDropdown>
      ),
    },
  ];

  return (
    <SiderLayout loading={false} sidebar={homeSidebar}>
      <PageLayout
        title={
          <>
            <FunctionOutlined className="mr-2 gray-8" />
            问题与 SQL
          </>
        }
        titleExtra={
          <Button
            type="primary"
            className=""
            onClick={() => questionSqlPairModal.openModal()}
          >
            新增
          </Button>
        }
        description={<>沉淀已确认的问题与标准 SQL。</>}
      >
        <KnowledgeTable
          className="ant-table-has-header"
          dataSource={sqlPairs}
          loading={loading}
          columns={columns}
          rowKey="id"
          pagination={{
            hideOnSinglePage: true,
            pageSize: 10,
            size: 'small',
          }}
          scroll={{ x: 1080 }}
        />
        <SQLPairDrawer
          {...sqlPairDrawer.state}
          onClose={sqlPairDrawer.closeDrawer}
        />
        <QuestionSQLPairModal
          {...questionSqlPairModal.state}
          onClose={questionSqlPairModal.closeModal}
          loading={createSqlPairLoading || editSqlPairLoading}
          onSubmit={async ({ id, data }) => {
            if (id) {
              await editSqlPairMutation({
                variables: { where: { id }, data },
              });
            } else {
              await createSqlPairMutation({ variables: { data } });
            }
          }}
        />
      </PageLayout>
    </SiderLayout>
  );
}
