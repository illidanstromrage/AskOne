import { Layout } from 'antd';
import PageLoading from '@/components/PageLoading';
import clsx from 'clsx';

const { Content } = Layout;

interface Props {
  children: React.ReactNode;
  loading?: boolean;
}

export default function SimpleLayout(props: Props) {
  const { children, loading } = props;
  const pageLoading = loading;
  return (
    <Layout
      className={clsx('adm-main app-ocean-shell', {
        'overflow-hidden': pageLoading,
      })}
    >
      <Content className="adm-content">{children}</Content>
      <PageLoading visible={pageLoading} />
    </Layout>
  );
}
