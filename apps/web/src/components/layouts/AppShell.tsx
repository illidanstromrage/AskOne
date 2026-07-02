import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import HeaderBar from '@/components/HeaderBar';

type Props = {
  children: React.ReactNode;
};

const HIDE_HEADER_PATHS = ['/login'];

export default function AppShell({ children }: Props) {
  const router = useRouter();
  const [projectVersion, setProjectVersion] = useState(0);
  const hideHeader = HIDE_HEADER_PATHS.some((path) =>
    router.pathname.startsWith(path),
  );
  const workspaceKey = String(projectVersion);

  useEffect(() => {
    const onProjectSwitched = () => {
      setProjectVersion((version) => version + 1);
    };
    window.addEventListener('askone:project-switched', onProjectSwitched);
    return () => {
      window.removeEventListener('askone:project-switched', onProjectSwitched);
    };
  }, []);

  return (
    <>
      {!hideHeader && <HeaderBar />}
      <div key={workspaceKey}>{children}</div>
    </>
  );
}
