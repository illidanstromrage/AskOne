import { useRouter } from 'next/router';
import { Badge, Button } from 'antd';
import styled from 'styled-components';
import { Path } from '@/utils/enum';
import useAppContext from '@/hooks/useAppContext';
import { hasFunctionalModule } from '@/lib/functionalModules';
import SettingOutlined from '@ant-design/icons/SettingOutlined';
import Home, { Props as HomeSidebarProps } from './Home';
import Modeling from './Modeling';
import type { Props as ModelingSidebarProps } from './Modeling';
import APIManagement from './APIManagement';

const Layout = styled.div`
  position: relative;
  height: 100%;
  background: linear-gradient(
      180deg,
      rgba(247, 251, 255, 0.98) 0%,
      rgba(248, 250, 252, 0.98) 54%,
      rgba(249, 250, 246, 0.96) 100%
    ),
    var(--askone-sidebar-bg);
  color: var(--askone-text-primary);
  padding: 8px 0 12px;
  overflow-x: hidden;
  border-right: 1px solid var(--askone-border-subtle);
`;

const Content = styled.div`
  flex-grow: 1;
  overflow-y: auto;
`;

const StyledButton = styled(Button)`
  cursor: pointer;
  display: flex;
  align-items: center;
  height: 34px;
  padding-left: 16px;
  padding-right: 16px;
  color: var(--askone-text-secondary) !important;
  border-radius: 8px;
  margin: 0 12px;
  width: calc(100% - 24px);
  font-weight: 500;

  &:hover,
  &:focus {
    background-color: var(--askone-teal-soft);
    color: var(--askone-text-primary) !important;
  }
`;

type Props = (ModelingSidebarProps | HomeSidebarProps) & {
  onOpenSettings?: () => void;
  runtimeCategories?: RuntimeCategory[];
  activeRuntimeCategoryKey?: string;
  onRuntimeCategorySelect?: (key: string) => void;
};

type RuntimeCategory = {
  key: string;
  label: string;
  count: number;
};

const RuntimeSidebar = ({
  categories = [],
  activeKey = 'all',
  onSelect,
}: {
  categories?: RuntimeCategory[];
  activeKey?: string;
  onSelect?: (key: string) => void;
}) => (
  <RuntimeMenu>
    <RuntimeMenuList>
      {categories.map((category) => (
        <RuntimeMenuButton
          key={category.key}
          type="button"
          className={activeKey === category.key ? 'active' : ''}
          onClick={() => onSelect?.(category.key)}
        >
          <span>{category.label}</span>
          <Badge
            count={category.count}
            color={activeKey === category.key ? '#155dfc' : '#cbd5e1'}
          />
        </RuntimeMenuButton>
      ))}
    </RuntimeMenuList>
  </RuntimeMenu>
);

const RuntimeMenu = styled.div`
  padding: 10px;
`;

const RuntimeMenuList = styled.div`
  display: grid;
  gap: 4px;
`;

const RuntimeMenuButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding: 7px 9px;
  color: var(--askone-text-secondary);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  line-height: 20px;
  text-align: left;

  &:hover,
  &:focus {
    color: var(--askone-text-primary);
    background: rgba(15, 118, 110, 0.07);
    outline: none;
  }

  &.active {
    color: var(--askone-accent);
    background: linear-gradient(135deg, #edf4ff, #e8f6f4);
    border-color: #d7e5ff;
    box-shadow: inset 3px 0 0 var(--askone-accent);
  }
`;

const DynamicSidebar = (
  props: Props & {
    pathname: string;
  },
) => {
  const { pathname, ...restProps } = props;

  const getContent = () => {
    if (pathname.startsWith(Path.Modeling)) {
      return <Modeling {...(restProps as ModelingSidebarProps)} />;
    }

    if (pathname.startsWith(Path.Home) || pathname.startsWith(Path.Knowledge)) {
      return <Home {...(restProps as HomeSidebarProps)} />;
    }

    if (pathname.startsWith(Path.APIManagement)) {
      return <APIManagement />;
    }

    if (pathname.startsWith(Path.DigitalEmployees)) {
      const runtimeProps = restProps as Props;
      return (
        <RuntimeSidebar
          categories={runtimeProps.runtimeCategories}
          activeKey={runtimeProps.activeRuntimeCategoryKey}
          onSelect={runtimeProps.onRuntimeCategorySelect}
        />
      );
    }

    return null;
  };

  return <Content>{getContent()}</Content>;
};

export default function Sidebar(props: Props) {
  const { onOpenSettings } = props;
  const router = useRouter();
  const { data: appContext } = useAppContext();
  const canUseSettings = hasFunctionalModule(
    appContext?.permissions?.modules || [],
    'settings',
  );

  const onSettingsClick = (event) => {
    if (onOpenSettings) onOpenSettings();
    else router.push(Path.Settings);
    event.target.blur();
  };

  return (
    <Layout className="d-flex flex-column">
      <DynamicSidebar {...props} pathname={router.pathname} />
      {canUseSettings && (
        <div className="border-t border-gray-4 pt-2">
          <StyledButton type="text" block onClick={onSettingsClick}>
            <SettingOutlined className="text-md" />
            设置
          </StyledButton>
        </div>
      )}
    </Layout>
  );
}
