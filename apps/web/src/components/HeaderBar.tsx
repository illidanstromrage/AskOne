import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Button, Dropdown, Layout, Menu, Select, Space, message } from 'antd';
import styled from 'styled-components';
import LogoBar from '@/components/LogoBar';
import { Path } from '@/utils/enum';
import Deploy from '@/components/deploy/Deploy';
import { FunctionalModule } from '@/lib/functionalModules';
import apolloClient from '@/apollo/client';
import { getProjectSwitchDestination } from '@/utils/projectSwitchNavigation';
import { functionalModuleAccessLoader } from '@/utils/functionalModuleAccessCache';
import { appContextLoader, clearAppContextCache } from '@/hooks/useAppContext';
import MenuOutlined from '@ant-design/icons/MenuOutlined';

const { Header } = Layout;
const HEADER_MODULE_CACHE_KEY = 'askone:header:functionalModules';
const HEADER_STATE_CACHE_TTL_MS = 30_000;
const ALL_HEADER_MODULES: FunctionalModule[] = [
  'dashboard',
  'ask',
  'modeling',
  'runtime',
  'api-management',
  'settings',
];

type HeaderProject = {
  id: number;
  displayName: string;
  type: string;
  llmProfile?: string;
};

type HeaderState = {
  projects: HeaderProject[];
  currentProjectId?: number;
  functionalModules: string[];
  loadedAt: number;
};

let cachedHeaderState: HeaderState | null = null;
let loadingHeaderState: Promise<HeaderState> | null = null;

export const clearHeaderModuleCache = () => {
  cachedHeaderState = null;
  loadingHeaderState = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(HEADER_MODULE_CACHE_KEY);
  } catch {
    // Session storage is an optimization only.
  }
};

const readCachedHeaderModules = () => {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.sessionStorage.getItem(HEADER_MODULE_CACHE_KEY);
    const parsed = value ? JSON.parse(value) : null;
    const modules = Array.isArray(parsed)
      ? parsed.filter((item) =>
          ALL_HEADER_MODULES.includes(item as FunctionalModule),
        )
      : [];
    return modules.length ? modules : null;
  } catch {
    return null;
  }
};

const cacheHeaderModules = (modules: string[]) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      HEADER_MODULE_CACHE_KEY,
      JSON.stringify(modules),
    );
  } catch {
    // Session storage is an optimization only.
  }
};

const requestHeaderState = async (force = false) => {
  const now = Date.now();
  if (
    !force &&
    cachedHeaderState &&
    now - cachedHeaderState.loadedAt < HEADER_STATE_CACHE_TTL_MS
  ) {
    return cachedHeaderState;
  }
  if (!force && loadingHeaderState) return loadingHeaderState;

  loadingHeaderState = appContextLoader
    .load({ force })
    .then(({ status, body }) => {
      if (status === 401) {
        throw new Error('Unauthorized');
      }
      const nextState: HeaderState = {
        projects: body.projects || [],
        currentProjectId: body.currentProjectId,
        functionalModules: body.permissions?.modules || [],
        loadedAt: Date.now(),
      };
      cachedHeaderState = nextState;
      cacheHeaderModules(nextState.functionalModules);
      return nextState;
    })
    .finally(() => {
      loadingHeaderState = null;
    });

  return loadingHeaderState;
};

const StyledButton = styled(Button)<{ $isHighlight: boolean }>`
  height: 34px;
  padding: 0 16px;
  background: ${(props) =>
    props.$isHighlight
      ? 'linear-gradient(135deg, var(--askone-accent-soft) 0%, var(--askone-teal-soft) 100%)'
      : 'rgba(255, 255, 255, 0.54)'};
  font-weight: ${(props) => (props.$isHighlight ? '700' : '500')};
  border: 1px solid
    ${(props) => (props.$isHighlight ? '#cfe0ff' : 'rgba(15, 23, 42, 0.08)')};
  color: ${(props) =>
    props.$isHighlight
      ? 'var(--askone-accent)'
      : 'var(--askone-text-secondary)'};
  box-shadow: none;

  &:hover,
  &:focus {
    background: ${(props) =>
      props.$isHighlight
        ? 'linear-gradient(135deg, #e4efff 0%, #ddf3ef 100%)'
        : 'rgba(15, 118, 110, 0.07)'};
    color: ${(props) =>
      props.$isHighlight
        ? 'var(--askone-accent)'
        : 'var(--askone-text-primary)'};
    border-color: ${(props) =>
      props.$isHighlight ? '#bfd6ff' : 'rgba(15, 23, 42, 0.12)'};
  }
`;

const StyledHeader = styled(Header)`
  display: flex;
  align-items: center;
  flex: 0 0 64px;
  height: 64px;
  min-height: 64px;
  line-height: normal;
  border-bottom: 1px solid var(--askone-border-subtle);
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0.98) 0%,
    rgba(248, 252, 255, 0.96) 52%,
    rgba(251, 249, 242, 0.94) 100%
  );
  padding: 0 24px;
  box-shadow: 0 1px 0 rgba(15, 23, 42, 0.04);
  backdrop-filter: blur(18px);

  @media (max-width: 720px) {
    padding: 0 12px;
  }
`;

const HeaderInner = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  height: 64px;
  min-width: 0;
`;

const HeaderNav = styled.div`
  display: flex;
  align-items: center;
  gap: 28px;
  min-width: 0;
  flex: 1;

  @media (max-width: 720px) {
    gap: 10px;
  }
`;

const NavGroup = styled(Space)`
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  .ant-space-item {
    display: inline-flex;
    flex: 0 0 auto;
  }

  @media (max-width: 720px) {
    display: none !important;
  }
`;

const MobileNavGroup = styled.div`
  display: none;

  @media (max-width: 720px) {
    display: block;
    flex: 0 1 auto;
    min-width: 0;
  }
`;

const MobileNavButton = styled(StyledButton)`
  @media (max-width: 720px) {
    width: 38px;
    padding: 0;

    .mobile-nav-label {
      display: none;
    }
  }
`;

const HeaderActions = styled(Space)`
  flex: 0 0 auto;
  white-space: nowrap;

  .logout-label-short {
    display: none;
  }

  @media (max-width: 720px) {
    gap: 0 8px !important;

    .ant-select {
      width: 116px !important;
      max-width: 116px;
    }

    .logout-label-full {
      display: none;
    }

    .logout-label-short {
      display: inline;
    }
  }
`;

export default function HeaderBar() {
  const router = useRouter();
  const { pathname } = router;
  const [projects, setProjects] = useState<HeaderProject[]>(
    () => cachedHeaderState?.projects || [],
  );
  const [currentProjectId, setCurrentProjectId] = useState<number | undefined>(
    () => cachedHeaderState?.currentProjectId,
  );
  const [functionalModules, setFunctionalModules] = useState<string[] | null>(
    () => cachedHeaderState?.functionalModules || null,
  );
  const showNav = !pathname.startsWith(Path.Onboarding);
  const isModeling = pathname.startsWith(Path.Modeling);
  const isReadonlyModeling = isModeling && router.query.readonly === '1';
  const isDashboard = pathname === Path.HomeDashboard;
  const isAsk = pathname.startsWith(Path.Home) && !isDashboard;

  useEffect(() => {
    if (!showNav) return;
    let cancelled = false;
    const cachedModules = readCachedHeaderModules();
    if (cachedModules) {
      setFunctionalModules((current) => current || cachedModules);
    }
    const loadProjects = (force = false) =>
      requestHeaderState(force)
        .then((state) => {
          if (cancelled) return;
          setProjects(state.projects);
          setCurrentProjectId(state.currentProjectId);
          setFunctionalModules(state.functionalModules);
        })
        .catch(() => {
          if (cancelled) return;
          setFunctionalModules((current) => current || []);
        });
    const onAccessContextChanged = () => {
      loadProjects(true);
    };
    loadProjects();
    window.addEventListener('askone:project-switched', onAccessContextChanged);
    window.addEventListener(
      'askone:access-config-updated',
      onAccessContextChanged,
    );
    return () => {
      cancelled = true;
      window.removeEventListener(
        'askone:project-switched',
        onAccessContextChanged,
      );
      window.removeEventListener(
        'askone:access-config-updated',
        onAccessContextChanged,
      );
    };
  }, [showNav]);

  const canUseModule = (module: FunctionalModule) =>
    Boolean(functionalModules?.includes(module));

  const navItems = [
    {
      module: 'dashboard' as FunctionalModule,
      label: '运营看板',
      active: isDashboard,
      path: Path.HomeDashboard,
    },
    {
      module: 'ask' as FunctionalModule,
      label: '智能问数',
      active: isAsk,
      path: Path.Home,
    },
    {
      module: 'modeling' as FunctionalModule,
      label: '数据模型',
      active: pathname.startsWith(Path.Modeling),
      path: Path.Modeling,
    },
    {
      module: 'runtime' as FunctionalModule,
      label: '容器管理',
      active: pathname.startsWith(Path.DigitalEmployees),
      path: Path.DigitalEmployees,
    },
    {
      module: 'settings' as FunctionalModule,
      label: '配置中心',
      active: pathname.startsWith(Path.Settings),
      path: Path.Settings,
    },
  ].filter((item) => canUseModule(item.module));

  const resolveNavPath = (item: (typeof navItems)[number]) => {
    if (item.module !== 'ask') return item.path;
    if (typeof window === 'undefined') return item.path;
    try {
      const lastAskPlusSessionId = window.localStorage.getItem(
        'askPlus:lastSessionId',
      );
      if (lastAskPlusSessionId) {
        return `${Path.HomeAskPlus}/${lastAskPlusSessionId}`;
      }
    } catch {
      // Local storage only improves restoration; routing can fall back safely.
    }
    return item.path;
  };

  const goToNavItem = (item: (typeof navItems)[number]) => {
    const nextPath = resolveNavPath(item);
    if (item.active || router.asPath === nextPath) return;
    router.push(nextPath, undefined, { scroll: false });
  };

  const prefetchNavItem = (item: (typeof navItems)[number]) => {
    if (item.active) return;
    router.prefetch(resolveNavPath(item)).catch(() => undefined);
  };

  const switchProject = async (projectId: number) => {
    const response = await fetch('/api/projects/switch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      message.error(body.error || '切换项目失败');
      return;
    }
    const nextModules = body.permissions?.modules || [];
    cachedHeaderState = {
      projects,
      currentProjectId: projectId,
      functionalModules: nextModules,
      loadedAt: Date.now(),
    };
    setCurrentProjectId(projectId);
    setFunctionalModules(nextModules);
    cacheHeaderModules(nextModules);
    functionalModuleAccessLoader.clear();
    clearAppContextCache();
    window.localStorage.removeItem('askone:last-active-ask-thread');
    window.localStorage.removeItem('askPlus:lastSessionId');
    await apolloClient.clearStore().catch(() => undefined);
    window.dispatchEvent(
      new CustomEvent('askone:project-switched', {
        detail: { projectId },
      }),
    );
    message.success('项目已切换');
    const destination = getProjectSwitchDestination({
      pathname,
      asPath: router.asPath,
      modules: nextModules,
    });
    if (destination) {
      router.replace(destination, undefined, {
        scroll: false,
      });
    }
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    clearAppContextCache();
    functionalModuleAccessLoader.clear();
    clearHeaderModuleCache();
    router.replace('/login');
  };

  const activeNavLabel =
    navItems.find((item) => item.active)?.label || '功能导航';
  const mobileNavMenu = (
    <Menu
      selectedKeys={navItems
        .filter((item) => item.active)
        .map((item) => item.path)}
      items={navItems.map((item) => ({
        key: item.path,
        label: item.label,
        onClick: () => goToNavItem(item),
      }))}
    />
  );

  return (
    <StyledHeader>
      <HeaderInner>
        <HeaderNav>
          <LogoBar />
          {showNav && (
            <>
              <NavGroup size={[8, 0]}>
                {navItems.map((item) => (
                  <StyledButton
                    key={item.path}
                    shape="round"
                    size="middle"
                    $isHighlight={item.active}
                    onMouseEnter={() => prefetchNavItem(item)}
                    onFocus={() => prefetchNavItem(item)}
                    onClick={() => goToNavItem(item)}
                  >
                    {item.label}
                  </StyledButton>
                ))}
              </NavGroup>
              <MobileNavGroup>
                <Dropdown trigger={['click']} overlay={mobileNavMenu}>
                  <MobileNavButton
                    shape="round"
                    size="middle"
                    icon={<MenuOutlined />}
                    $isHighlight
                    aria-label={`打开功能导航，当前：${activeNavLabel}`}
                  >
                    <span className="mobile-nav-label">{activeNavLabel}</span>
                  </MobileNavButton>
                </Dropdown>
              </MobileNavGroup>
            </>
          )}
        </HeaderNav>
        <HeaderActions size={[12, 0]}>
          {showNav && projects.length > 1 && (
            <Select
              size="middle"
              style={{ width: 180 }}
              value={currentProjectId}
              onChange={switchProject}
              options={projects.map((project) => ({
                label: `${project.displayName} · ${project.type}${project.llmProfile ? ` · ${project.llmProfile}` : ''}`,
                value: project.id,
              }))}
            />
          )}
          {isModeling && <Deploy disabled={isReadonlyModeling} />}
          {showNav && (
            <StyledButton
              shape="round"
              size="middle"
              $isHighlight={false}
              onClick={logout}
            >
              <span className="logout-label-full">退出登录</span>
              <span className="logout-label-short">退出</span>
            </StyledButton>
          )}
        </HeaderActions>
      </HeaderInner>
    </StyledHeader>
  );
}
