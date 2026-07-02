import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Alert, Button } from 'antd';
import Result from 'antd/lib/result';
import PageLoading from '@/components/PageLoading';
import {
  getDefaultLandingPathForModules,
  getFunctionalModuleForPath,
  hasFunctionalModule,
} from '@/lib/functionalModules';
import { appContextLoader } from '@/hooks/useAppContext';

interface Props {
  children: React.ReactNode;
}

export default function FunctionalModuleGuard({ children }: Props) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [hasResolvedOnce, setHasResolvedOnce] = useState(false);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    const requiredModule = getFunctionalModuleForPath(router.asPath);
    if (!router.isReady || !requiredModule) {
      setChecking(false);
      setHasResolvedOnce(true);
      setDenied(false);
      return;
    }

    let cancelled = false;

    setChecking(true);
    setDenied(false);

    appContextLoader
      .load()
      .then(({ status, body }) => {
        if (status === 401) {
          const next = encodeURIComponent(router.asPath || '/home');
          router.replace(`/login?next=${next}`);
          return;
        }
        const modules = body.permissions?.modules || [];
        if (hasFunctionalModule(modules, requiredModule)) {
          if (!cancelled) {
            setChecking(false);
            setHasResolvedOnce(true);
          }
          return;
        }

        const landingPath = getDefaultLandingPathForModules(modules);
        const currentPath = (router.asPath || '').split('?')[0].split('#')[0];
        if (landingPath && landingPath !== currentPath) {
          router.replace(landingPath);
          return;
        }
        if (!cancelled) {
          setDenied(true);
          setChecking(false);
          setHasResolvedOnce(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDenied(true);
          setChecking(false);
          setHasResolvedOnce(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [router.asPath, router.isReady]);

  if (checking && !hasResolvedOnce) return <PageLoading visible />;

  if (denied) {
    return (
      <Result
        status="403"
        title="无权访问当前功能"
        subTitle="当前账号没有该项目功能模块的访问权限，请切换项目或联系项目管理员调整授权。"
        extra={
          <Button type="primary" onClick={() => router.replace('/home')}>
            返回问数
          </Button>
        }
      >
        <Alert
          showIcon
          type="info"
          message="功能模块权限已在前端页面和后端接口两侧生效。"
        />
      </Result>
    );
  }

  return <>{children}</>;
}
