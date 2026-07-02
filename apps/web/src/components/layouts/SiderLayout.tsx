import { Layout } from 'antd';
import styled, { css } from 'styled-components';
import SimpleLayout from '@/components/layouts/SimpleLayout';
import Sidebar from '@/components/sidebar';

const { Sider } = Layout;

const basicStyle = css`
  height: calc(100vh - 64px);
  overflow: auto;
`;

const StyledRootLayout = styled(Layout)`
  @media (max-width: 720px) {
    &.ant-layout-has-sider {
      flex-direction: column;
    }
  }
`;

const StyledContentLayout = styled(Layout)<{ color?: string }>`
  position: relative;
  ${basicStyle}
  background: var(--askone-app-bg);
  ${(props) => props.color && `background-color: var(--${props.color});`}

  @media (max-width: 720px) {
    && {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      height: auto;
      min-height: 0;
    }
  }
`;

type MobileSidebarMode = 'stack' | 'hidden';

const StyledSider = styled(Sider)<{ $mobileSidebarMode?: MobileSidebarMode }>`
  ${basicStyle}

  @media (max-width: 720px) {
    ${(props) =>
      props.$mobileSidebarMode === 'hidden'
        ? css`
            display: none;
          `
        : css`
            flex: 0 0 auto !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            height: auto;
            max-height: 220px;
            border-bottom: 1px solid var(--askone-border-subtle);
          `}
  }
`;

type Props = React.ComponentProps<typeof SimpleLayout> & {
  sidebar?: React.ComponentProps<typeof Sidebar>;
  color?: string;
  mobileSidebarMode?: MobileSidebarMode;
};

export default function SiderLayout(props: Props) {
  const { sidebar, loading, color, mobileSidebarMode = 'stack' } = props;

  return (
    <SimpleLayout loading={loading}>
      <StyledRootLayout className="adm-layout">
        <StyledSider width={288} $mobileSidebarMode={mobileSidebarMode}>
          <Sidebar {...sidebar} />
        </StyledSider>
        <StyledContentLayout color={color}>
          {props.children}
        </StyledContentLayout>
      </StyledRootLayout>
      <style jsx global>{`
        @media (max-width: 720px) {
          .adm-layout.ant-layout-has-sider > .ant-layout {
            width: 100% !important;
          }
        }
      `}</style>
    </SimpleLayout>
  );
}
