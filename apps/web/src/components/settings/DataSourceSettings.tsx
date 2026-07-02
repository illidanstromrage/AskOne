import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Form,
  Modal,
  message,
  Alert,
  Card,
  Typography,
  Space,
  Empty,
  Table,
  Tag,
} from 'antd';
import { makeIterable } from '@/utils/iteration';
import { DATA_SOURCES, FORM_MODE, Path, SETTINGS } from '@/utils/enum';
import { getDataSource, getTemplates } from '@/components/pages/setup/utils';
import { FlexLoading } from '@/components/PageLoading';
import ButtonItem from '@/components/pages/setup/ButtonItem';
import {
  transformFormToProperties,
  transformPropertiesToForm,
} from '@/hooks/useSetupConnectionDataSource';
import { parseGraphQLError } from '@/utils/errorHandler';
import {
  useStartSampleDatasetMutation,
  useUpdateDataSourceMutation,
} from '@/apollo/client/graphql/dataSource.generated';
import {
  DataSourceName,
  OnboardingStatus,
  SampleDatasetName,
} from '@/apollo/client/graphql/__types__';
import { useOnboardingStatusQuery } from '@/apollo/client/graphql/onboarding.generated';

interface Props {
  type: DataSourceName;
  properties: Record<string, any>;
  sampleDataset: SampleDatasetName;
  refetchSettings: () => void;
  closeModal: () => void;
  switchMenu?: (menu: SETTINGS) => void;
}

const { Paragraph, Text, Title } = Typography;

const SampleDatasetIterator = makeIterable(ButtonItem);

const sortDataSources = (dataSources: any[]) =>
  [...dataSources].sort(
    (left: any, right: any) =>
      (left.value?.order ?? 9999) - (right.value?.order ?? 9999),
  );

const compactObject = (value: Record<string, any>) =>
  Object.fromEntries(
    Object.entries(value || {}).filter(([, item]) => item !== undefined),
  );

const SampleDatasetPanel = (props: Props) => {
  const router = useRouter();
  const { sampleDataset, closeModal } = props;
  const templates = getTemplates();
  const [startSampleDataset] = useStartSampleDatasetMutation({
    onError: (error) => console.error(error),
    onCompleted: () => {
      router.push(Path.Home);
      closeModal();
    },
    refetchQueries: 'active',
  });

  const onSelect = (name: SampleDatasetName) => {
    const isCurrentTemplate = sampleDataset === name;
    if (!isCurrentTemplate) {
      const template = templates.find((item) => item.value === name);
      Modal.confirm({
        title: `Are you sure you want to change to "${template.label}" dataset?`,
        okButtonProps: { danger: true },
        okText: 'Change',
        onOk: async () => {
          await startSampleDataset({ variables: { data: { name } } });
        },
      });
    }
  };

  return (
    <>
      <div className="mb-2">Change sample dataset</div>
      <div className="d-grid grid-columns-3 g-4">
        <SampleDatasetIterator
          data={templates}
          selectedTemplate={sampleDataset}
          onSelect={onSelect}
        />
      </div>
      <div className="gray-6 mt-1">
        请注意，切换样例数据集会删除首页中的所有对话记录。
      </div>
    </>
  );
};

const DataSourcePanel = (props: Props) => {
  const { type, properties, refetchSettings } = props;
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [datasourceItems, setDatasourceItems] = useState<any[]>([]);
  const [datasourceLoading, setDatasourceLoading] = useState(false);
  const [switchingKey, setSwitchingKey] = useState('');
  const [testingKey, setTestingKey] = useState('');
  const [deletingKey, setDeletingKey] = useState('');
  const [editingRow, setEditingRow] = useState<any>(null);
  const { data: onboardingStatusData, loading: onboardingLoading } =
    useOnboardingStatusQuery();
  const onboardingStatus = onboardingStatusData?.onboardingStatus?.status;
  const isNotConfigured = onboardingStatus === OnboardingStatus.NOT_STARTED;

  const [form] = Form.useForm();

  const [updateDataSource, { loading, error }] = useUpdateDataSourceMutation({
    onError: (error) => console.error(error),
  });

  const updateError = useMemo(() => parseGraphQLError(error), [error]);

  useEffect(() => properties && reset(), [properties]);

  const loadDatasources = () => {
    setDatasourceLoading(true);
    return fetch('/api/config-center/datasources')
      .then((response) => response.json())
      .then((data) => setDatasourceItems(sortDataSources(data.items || [])))
      .catch(() => setDatasourceItems([]))
      .finally(() => setDatasourceLoading(false));
  };

  useEffect(() => {
    loadDatasources();
  }, []);

  const reset = () => {
    const rowProperties = editingRow
      ? {
          displayName: editingRow.value?.displayName || editingRow.key,
          ...(editingRow.value?.connection || {}),
        }
      : properties;
    form.setFieldsValue(transformPropertiesToForm(rowProperties, type));
  };

  const submit = async () => {
    if (!editingRow?.value?.isCurrent) {
      message.warning('请先将该数据源切换为当前项目，再编辑连接参数。');
      return;
    }

    form
      .validateFields()
      .then(async (values) => {
        const nextProperties = transformFormToProperties(values, type);
        const { displayName, ...connectionPatch } = nextProperties as Record<
          string,
          any
        >;
        await updateDataSource({
          variables: {
            data: { properties: nextProperties },
          },
        });

        const response = await fetch('/api/config-center/datasources', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            key: editingRow.key,
            value: {
              ...editingRow.value,
              displayName:
                displayName || editingRow.value?.displayName || editingRow.key,
              connection: compactObject({
                ...(editingRow.value?.connection || {}),
                ...connectionPatch,
              }),
            },
          }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || '数据源配置同步失败');

        await Promise.all([refetchSettings(), loadDatasources()]);
        message.success('数据源已更新');
        setEditing(false);
        setEditingRow(null);
      })
      .catch((error) => {
        if (error?.errorFields) return;
        message.error(error.message || '保存失败');
      });
  };

  const switchDataSource = async (row: any) => {
    const projectId = Number(row.value?.projectId);
    if (!Number.isFinite(projectId)) {
      message.error('该数据源缺少项目 ID，无法切换');
      return false;
    }
    setSwitchingKey(row.key);
    try {
      const response = await fetch('/api/projects/switch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectId }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '切换失败');
      await Promise.all([refetchSettings(), loadDatasources()]);
      window.localStorage.removeItem('askone:last-active-ask-thread');
      window.dispatchEvent(
        new CustomEvent('askone:project-switched', {
          detail: { projectId },
        }),
      );
      message.success('当前数据源已切换');
      return true;
    } catch (error: any) {
      message.error(error.message || '切换失败');
      return false;
    } finally {
      setSwitchingKey('');
    }
  };

  const testDataSource = async (row: any) => {
    setTestingKey(row.key);
    try {
      const response = await fetch('/api/config-center/datasources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'test', key: row.key }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '连接测试失败');
      message.success(
        `连接成功：发现 ${body.tableCount || 0} 张表${
          body.version ? `，版本 ${body.version}` : ''
        }`,
      );
      await loadDatasources();
    } catch (error: any) {
      Modal.error({
        title: '连接测试失败',
        content: error.message || '无法连接该数据源',
      });
    } finally {
      setTestingKey('');
    }
  };

  const editDataSource = async (row: any) => {
    if (!row.value?.isCurrent) {
      message.info(
        '编辑不会自动切换当前数据源。请先点击“切换当前”，确认后再编辑。',
      );
      return;
    }
    setEditingRow(row);
    form.setFieldsValue(
      transformPropertiesToForm(
        {
          displayName: row.value?.displayName || row.key,
          ...(row.value?.connection || properties || {}),
        },
        type,
      ),
    );
    setEditing(true);
  };

  const deleteDataSource = (row: any) => {
    Modal.confirm({
      title: `确认删除数据源 ${row.value?.displayName || row.key}？`,
      content: '如果该数据源对应项目下仍存在数据模型，系统会阻止删除。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setDeletingKey(row.key);
        try {
          const response = await fetch(
            `/api/config-center/datasources?key=${encodeURIComponent(row.key)}`,
            { method: 'DELETE' },
          );
          const body = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(body.error || '删除失败');
          message.success('数据源已删除');
          await Promise.all([refetchSettings(), loadDatasources()]);
        } catch (error: any) {
          message.error(error.message || '删除失败');
        } finally {
          setDeletingKey('');
        }
      },
    });
  };

  if (!type) {
    if (onboardingLoading && !isNotConfigured) {
      return <FlexLoading align="center" height={150} />;
    }

    return (
      <Card style={{ borderRadius: 18 }}>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            <span>当前还没有配置数据源。请通过分步向导连接数据库。</span>
          }
        >
          <Button
            type="primary"
            onClick={() => router.push(Path.OnboardingConnection)}
          >
            新建数据源
          </Button>
        </Empty>
      </Card>
    );
  }

  const current = getDataSource(type as unknown as DATA_SOURCES);
  const activeDatasourceCount = datasourceItems.filter(
    (item) => item.value?.status === 'active',
  ).length;
  const currentDatasource = datasourceItems.find(
    (item) => item.value?.isCurrent,
  );

  return (
    <>
      <Card className="mb-4" style={{ borderRadius: 18 }}>
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <div className="d-flex justify-space-between align-center">
            <div>
              <Title level={4} className="mb-1">
                全部数据源
              </Title>
              <Paragraph type="secondary" className="mb-0">
                当前项目的数据源连接。
              </Paragraph>
              <Space size={[6, 6]} wrap className="mt-3">
                <Tag>总数 {datasourceItems.length}</Tag>
                <Tag color="green">可用 {activeDatasourceCount}</Tag>
                <Tag color={currentDatasource ? 'blue' : 'orange'}>
                  当前 {currentDatasource?.value?.displayName || '未识别'}
                </Tag>
              </Space>
            </div>
            <Button
              type="primary"
              onClick={() => router.push(Path.OnboardingConnection)}
            >
              新增数据源
            </Button>
          </div>
          <Table
            loading={datasourceLoading}
            rowKey={(row: any) => row.key}
            pagination={false}
            dataSource={datasourceItems}
            columns={[
              { title: '配置 ID', dataIndex: 'key', width: 180 },
              {
                title: '名称',
                render: (_, row: any) => (
                  <Space size={[6, 4]} wrap>
                    <span>{row.value?.displayName || row.key}</span>
                    {row.value?.isCurrent && <Tag color="blue">当前使用</Tag>}
                  </Space>
                ),
              },
              {
                title: '类型',
                render: (_, row: any) => row.value?.type || '-',
                width: 140,
              },
              {
                title: '状态',
                width: 100,
                render: (_, row: any) => (
                  <Tag
                    color={row.value?.status === 'active' ? 'green' : 'default'}
                  >
                    {row.value?.status === 'active'
                      ? '可用'
                      : row.value?.status || '未知'}
                  </Tag>
                ),
              },
              {
                title: '测试',
                width: 110,
                render: (_, row: any) => (
                  <Button
                    size="small"
                    loading={testingKey === row.key}
                    onClick={() => testDataSource(row)}
                  >
                    测试连接
                  </Button>
                ),
              },
              {
                title: '操作',
                width: 260,
                render: (_, row: any) => (
                  <Space>
                    <Button
                      size="small"
                      disabled={row.value?.isCurrent}
                      loading={switchingKey === row.key}
                      onClick={() => switchDataSource(row)}
                    >
                      {row.value?.isCurrent ? '当前' : '切换当前'}
                    </Button>
                    <Button size="small" onClick={() => editDataSource(row)}>
                      编辑
                    </Button>
                    <Button
                      danger
                      size="small"
                      loading={deletingKey === row.key}
                      onClick={() => deleteDataSource(row)}
                    >
                      删除
                    </Button>
                  </Space>
                ),
              },
            ]}
          />
        </Space>
      </Card>

      {editing && (
        <Form form={form} layout="vertical">
          <Card style={{ borderRadius: 18 }}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <div>
                <Text strong>连接参数</Text>
                <Paragraph type="secondary" className="mb-0 mt-1">
                  {editingRow?.value?.displayName || editingRow?.key}
                </Paragraph>
              </div>
              <current.component mode={FORM_MODE.EDIT} />
            </Space>
          </Card>

          {updateError && (
            <Alert
              message={updateError.shortMessage}
              description={updateError.message}
              type="error"
              showIcon
              className="my-6"
            />
          )}

          <div className="py-2 text-right">
            <Button
              className="mr-2"
              style={{ width: 80 }}
              onClick={() => {
                reset();
                setEditing(false);
                setEditingRow(null);
              }}
            >
              取消
            </Button>
            <Button
              type="primary"
              style={{ width: 80 }}
              onClick={submit}
              loading={loading}
            >
              保存
            </Button>
          </div>
        </Form>
      )}
    </>
  );
};

export default function DataSourceSettings(props: Props) {
  const { sampleDataset } = props;
  const Component = sampleDataset ? SampleDatasetPanel : DataSourcePanel;
  return (
    <div className="p-6">
      <Component {...props} />
    </div>
  );
}
