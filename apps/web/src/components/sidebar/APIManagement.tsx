import Link from 'next/link';
import { useRouter } from 'next/router';
import { Typography } from 'antd';
import styled from 'styled-components';
import { Path, MENU_KEY } from '@/utils/enum';
import BarChartOutlined from '@ant-design/icons/BarChartOutlined';
import UnorderedListOutlined from '@ant-design/icons/UnorderedListOutlined';

const { Text } = Typography;

const Layout = styled.div`
  padding: 10px;
  color: var(--askone-text-primary);
`;

const MENU_KEY_MAP = {
  [Path.APIManagementHistory]: MENU_KEY.API_HISTORY,
};

const linkStyle = { color: 'inherit', transition: 'none' };

const MenuList = styled.div`
  display: grid;
  gap: 4px;
`;

const MenuButton = styled(Link)<{ $active: boolean }>`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  height: auto;
  padding: 7px 9px;
  margin-bottom: 4px;
  border: 1px solid ${(props) => (props.$active ? '#d7e5ff' : 'transparent')};
  border-radius: 6px;
  color: ${(props) =>
    props.$active
      ? 'var(--askone-accent)'
      : 'var(--askone-text-secondary)'} !important;
  background: ${(props) =>
    props.$active
      ? 'linear-gradient(135deg, #edf4ff, #e8f6f4)'
      : 'transparent'};
  box-shadow: ${(props) =>
    props.$active ? 'inset 3px 0 0 var(--askone-accent)' : 'none'};
  font-size: 13px;
  line-height: 20px;
  text-align: left;
  transition: none;

  .anticon {
    margin-top: 4px;
    color: inherit;
    font-size: 13px;
  }

  .ant-typography,
  .ant-typography-secondary {
    color: inherit !important;
    font-size: 13px;
    line-height: 20px;
  }

  .ant-typography strong {
    font-weight: 600;
  }

  &:hover,
  &:focus {
    color: ${(props) =>
      props.$active
        ? 'var(--askone-accent)'
        : 'var(--askone-text-primary)'} !important;
    background: ${(props) => (props.$active ? '#edf4ff' : '#f8fafc')};
  }
`;

export default function APIManagement() {
  const router = useRouter();
  const selectedKey = MENU_KEY_MAP[router.pathname];
  const activeSection =
    router.query.section === 'details' ? 'details' : 'overview';

  return (
    <Layout>
      <MenuList>
        <MenuButton
          data-guideid="api-history"
          href={`${Path.APIManagementHistory}?section=overview`}
          style={linkStyle}
          $active={
            selectedKey === MENU_KEY.API_HISTORY && activeSection === 'overview'
          }
        >
          <BarChartOutlined />
          <span className="d-block">
            <span className="d-flex align-center">
              <Text strong>总览</Text>
            </span>
            <Text type="secondary">指标概览</Text>
          </span>
        </MenuButton>
        <MenuButton
          data-guideid="api-history-details"
          href={`${Path.APIManagementHistory}?section=details`}
          style={linkStyle}
          $active={
            selectedKey === MENU_KEY.API_HISTORY && activeSection === 'details'
          }
        >
          <UnorderedListOutlined />
          <span className="d-block">
            <span className="d-flex align-center">
              <Text strong>明细</Text>
            </span>
            <Text type="secondary">请求日志</Text>
          </span>
        </MenuButton>
      </MenuList>
    </Layout>
  );
}
