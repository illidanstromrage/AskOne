import { FormEvent, useState } from 'react';
import { useRouter } from 'next/router';
import { Alert, Button, Card, Input, Space, Typography } from 'antd';
import { clearHeaderModuleCache } from '@/components/HeaderBar';
import { Logo } from '@/components/Logo';
import { clearAppContextCache } from '@/hooks/useAppContext';
import { functionalModuleAccessLoader } from '@/utils/functionalModuleAccessCache';

const { Text, Title } = Typography;

export default function Login() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || '登录失败');
      }
      clearAppContextCache();
      functionalModuleAccessLoader.clear();
      clearHeaderModuleCache();
      const next = Array.isArray(router.query.next)
        ? router.query.next[0]
        : router.query.next;
      router.replace(next || '/');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background:
          'linear-gradient(135deg, rgba(8,39,102,0.10) 0 20%, transparent 20% 100%), linear-gradient(315deg, rgba(14,123,255,0.12) 0 18%, transparent 18% 100%), linear-gradient(180deg, #f8fbff 0%, #f3f7fc 100%)',
        padding: 24,
      }}
    >
      <Card
        style={{
          width: 440,
          borderRadius: 24,
          borderColor: 'var(--portal-border)',
          boxShadow: 'var(--portal-card-shadow)',
        }}
        bodyStyle={{ padding: 32 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Logo size={40} color="var(--gray-8)" />
          <div>
            <Title level={3} style={{ margin: 0 }}>
              AskOne
            </Title>
            <Text type="secondary">登录后进入企业智能问数平台</Text>
          </div>
        </div>

        <Space size={8} wrap style={{ marginTop: 20 }}>
          {['自然语言问数', '语义建模', '数据源配置'].map((item) => (
            <span
              key={item}
              style={{
                color: 'var(--portal-text-secondary)',
                background: 'var(--portal-primary-soft)',
                borderRadius: 999,
                fontSize: 12,
                padding: '4px 10px',
              }}
            >
              {item}
            </span>
          ))}
        </Space>

        <form onSubmit={onSubmit} style={{ marginTop: 28 }}>
          <div className="mb-4">
            <Text strong>工号/用户名</Text>
            <Input
              size="large"
              value={username}
              placeholder="请输入工号或用户名"
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              style={{ marginTop: 8 }}
            />
          </div>
          <div className="mb-4">
            <Text strong>密码</Text>
            <Input.Password
              size="large"
              value={password}
              placeholder="请输入密码"
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              style={{ marginTop: 8 }}
            />
          </div>
          {error && <Alert className="mb-4" type="error" message={error} />}
          <Button
            block
            size="large"
            type="primary"
            htmlType="submit"
            loading={submitting}
          >
            登录
          </Button>
          <Text type="secondary" className="d-block mt-3 text-sm">
            请使用管理员或成员账号登录；管理员账号可通过部署环境变量配置。
          </Text>
        </form>
      </Card>
    </div>
  );
}
