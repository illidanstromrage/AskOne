import { useEffect, useState } from 'react';
import type { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import axios from 'axios';
import {
  Button,
  Card,
  Empty,
  message,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import SimpleLayout from '@/components/layouts/SimpleLayout';
import { Path } from '@/utils/enum';
import { getConfig } from '@/apollo/server/config';

const { Paragraph, Title } = Typography;

const sortDataSources = (dataSources: any[]) =>
  [...dataSources].sort(
    (left: any, right: any) =>
      (left.value?.order ?? 9999) - (right.value?.order ?? 9999),
  );

const isCurrentDataSource = (row: any) =>
  Boolean(row?.isCurrent || row?.value?.isCurrent);

export default function DatasourceSettings(props: { initialItems: any[] }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [deletingKey, setDeletingKey] = useState('');
  const [draggingKey, setDraggingKey] = useState('');
  const [loadError, setLoadError] = useState('');
  const [switchingKey, setSwitchingKey] = useState('');
  const [testingKey, setTestingKey] = useState('');
  const [items, setItems] = useState<any[]>(
    sortDataSources(props.initialItems || []),
  );

  const load = () => {
    setLoading(true);
    setLoadError('');
    return fetch('/api/config-center/datasources', { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '数据源加载失败');
        return data;
      })
      .then((data) => {
        setItems(sortDataSources(data.items || []));
      })
      .catch((error) => {
        setLoadError(error.message || '数据源加载失败');
        setItems([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const deleteDataSource = (key: string) => {
    Modal.confirm({
      title: `确认删除数据源 ${key}？`,
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        setDeletingKey(key);
        try {
          const response = await fetch(
            `/api/config-center/datasources?key=${encodeURIComponent(key)}`,
            { method: 'DELETE' },
          );
          const body = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(body.error || '删除失败');
          message.success('数据源已删除');
          await load();
        } catch (error: any) {
          message.error(error.message || '删除失败');
        } finally {
          setDeletingKey('');
        }
      },
    });
  };

  const switchDataSource = async (row: any) => {
    const projectId = Number(row.value?.projectId);
    if (!Number.isFinite(projectId)) {
      message.error('该数据源缺少项目 ID，无法切换');
      return;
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
      window.localStorage.removeItem('askone:last-active-ask-thread');
      window.dispatchEvent(
        new CustomEvent('askone:project-switched', {
          detail: { projectId },
        }),
      );
      message.success('当前数据源已切换');
      await load();
      return true;
    } catch (error: any) {
      message.error(error.message || '切换失败');
      return false;
    } finally {
      setSwitchingKey('');
    }
  };

  const editDataSource = async (row: any) => {
    if (!isCurrentDataSource(row)) {
      message.info(
        '编辑不会自动切换当前数据源。请先点击“切换当前”，确认后再编辑。',
      );
      return;
    }
    router.push(Path.OnboardingConnection);
  };

  const testDataSource = async (row: any) => {
    setTestingKey(row.key);
    try {
      const response = await fetch('/api/config-center/datasources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'test',
          key: row.key,
          projectId: row.value?.projectId,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '测试连接失败');
      message.success(
        `连接成功：${body.tableCount ?? 0} 张表，耗时 ${body.durationMs ?? 0}ms`,
      );
    } catch (error: any) {
      message.error(error.message || '测试连接失败');
    } finally {
      setTestingKey('');
    }
  };

  const persistOrder = async (nextItems: any[]) => {
    setItems(nextItems);
    const response = await fetch('/api/config-center/datasources', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: nextItems.map((item, index) => ({
          key: item.key,
          value: { ...item.value, order: index + 1 },
        })),
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || '排序保存失败');
    await load();
  };

  const moveDataSource = async (targetKey: string) => {
    if (!draggingKey || draggingKey === targetKey) return;
    const sourceIndex = items.findIndex(
      (item: any) => item.key === draggingKey,
    );
    const targetIndex = items.findIndex((item: any) => item.key === targetKey);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const nextItems = [...items];
    const [source] = nextItems.splice(sourceIndex, 1);
    nextItems.splice(targetIndex, 0, source);
    try {
      await persistOrder(nextItems);
      message.success('数据源顺序已保存');
    } catch (error: any) {
      message.error(error.message || '排序保存失败');
      await load();
    } finally {
      setDraggingKey('');
    }
  };

  return (
    <SimpleLayout loading={loading}>
      <div className="portal-page">
        <div className="d-flex justify-space-between align-center mb-6">
          <div>
            <span className="portal-kicker">数据接入</span>
            <Title level={2} style={{ marginBottom: 8 }}>
              平台数据源列表
            </Title>
            <Paragraph type="secondary" style={{ margin: 0 }}>
              一个数据源对应一个项目。切换当前数据源是显式操作，编辑连接参数不会自动改变当前项目。
            </Paragraph>
          </div>
          <Button
            type="primary"
            onClick={() => router.push(Path.OnboardingConnection)}
          >
            新增数据源
          </Button>
        </div>
        <Card className="portal-panel" bodyStyle={{ padding: 0 }}>
          {loadError && (
            <div className="p-4">
              <Typography.Text type="danger">{loadError}</Typography.Text>
            </div>
          )}
          <Table
            rowKey={(row: any) => row.key}
            dataSource={items}
            pagination={false}
            locale={{ emptyText: <Empty description="暂无数据源配置" /> }}
            onRow={(row: any) => ({
              draggable: true,
              onDragStart: () => setDraggingKey(row.key),
              onDragOver: (event) => event.preventDefault(),
              onDrop: () => moveDataSource(row.key),
              style: {
                cursor: 'move',
                opacity: draggingKey === row.key ? 0.55 : 1,
              },
            })}
            columns={[
              {
                title: '排序',
                width: 80,
                render: () => <span className="gray-6">拖拽</span>,
              },
              { title: '配置 ID', dataIndex: 'key' },
              {
                title: '名称',
                render: (_, row: any) => (
                  <Space size={[6, 4]} wrap>
                    <span>{row.value?.displayName || row.key}</span>
                    {isCurrentDataSource(row) && (
                      <Tag color="blue">当前使用</Tag>
                    )}
                  </Space>
                ),
              },
              {
                title: '类型',
                render: (_, row: any) => row.value?.type || '-',
              },
              {
                title: '状态',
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
                title: '密钥引用',
                render: (_, row: any) =>
                  row.value?.connection?.secretRef || '-',
              },
              {
                title: '操作',
                width: 220,
                render: (_, row: any) => (
                  <Space>
                    <Button
                      size="small"
                      disabled={isCurrentDataSource(row)}
                      loading={switchingKey === row.key}
                      onClick={() => switchDataSource(row)}
                    >
                      {isCurrentDataSource(row) ? '当前' : '切换当前'}
                    </Button>
                    <Button size="small" onClick={load}>
                      刷新
                    </Button>
                    <Button
                      size="small"
                      loading={testingKey === row.key}
                      onClick={() => testDataSource(row)}
                    >
                      测试连接
                    </Button>
                    <Button size="small" onClick={() => editDataSource(row)}>
                      编辑
                    </Button>
                    <Button
                      danger
                      size="small"
                      loading={deletingKey === row.key}
                      onClick={() => deleteDataSource(row.key)}
                    >
                      删除
                    </Button>
                  </Space>
                ),
              },
            ]}
          />
        </Card>
      </div>
    </SimpleLayout>
  );
}

export const getServerSideProps: GetServerSideProps = async () => {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) {
    return { props: { initialItems: [] } };
  }

  try {
    const response = await axios.get(
      `${config.wrenMetadataEndpoint}/v1/datasources`,
      {
        headers: config.wrenMetadataServiceToken
          ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
          : {},
      },
    );
    return {
      props: {
        initialItems: sortDataSources(response.data?.items || []),
      },
    };
  } catch {
    return { props: { initialItems: [] } };
  }
};
