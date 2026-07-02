import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Alert, Button, Card, Input, Typography } from 'antd';
import SimpleLayout from '@/components/layouts/SimpleLayout';

const { Paragraph, Title } = Typography;

export default function BootstrapSettings() {
  const router = useRouter();
  const [workspaceName, setWorkspaceName] = useState('Default Workspace');
  const [adminEmail, setAdminEmail] = useState('admin');
  const [adminDisplayName, setAdminDisplayName] = useState('Local Admin');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/bootstrap/status')
      .then((res) => res.json())
      .then((status) => {
        if (status.initialized) {
          router.replace('/home');
        }
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [router]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'default',
          workspaceName,
          adminEmail,
          adminDisplayName,
          defaultLocale: 'zh-CN',
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || '初始化失败');
      }
      router.replace('/settings/datasources');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SimpleLayout loading={loading}>
      <div style={{ maxWidth: 760, margin: '48px auto' }}>
        <Card style={{ borderRadius: 16 }} bodyStyle={{ padding: 32 }}>
          <Title level={2}>平台初始化</Title>
          <Paragraph type="secondary">
            第一次进入平台时先建立 workspace 和管理员上下文。数据源、LLM、权限和
            Agent 工具都应在统一配置中心继续配置。
          </Paragraph>
          <form onSubmit={onSubmit}>
            <div className="mb-4">
              <label>Workspace 名称</label>
              <Input
                size="large"
                value={workspaceName}
                onChange={(event) => setWorkspaceName(event.target.value)}
              />
            </div>
            <div className="mb-4">
              <label>管理员用户名</label>
              <Input
                size="large"
                value={adminEmail}
                onChange={(event) => setAdminEmail(event.target.value)}
              />
            </div>
            <div className="mb-4">
              <label>管理员名称</label>
              <Input
                size="large"
                value={adminDisplayName}
                onChange={(event) => setAdminDisplayName(event.target.value)}
              />
            </div>
            {error && <Alert className="mb-4" type="error" message={error} />}
            <Button
              type="primary"
              size="large"
              htmlType="submit"
              loading={submitting}
            >
              完成初始化
            </Button>
          </form>
        </Card>
      </div>
    </SimpleLayout>
  );
}
