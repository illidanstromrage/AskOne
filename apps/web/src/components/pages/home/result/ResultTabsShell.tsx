import { Tabs } from 'antd';
import styled from 'styled-components';

const ResultTabsShell = styled(Tabs)`
  color: var(--portal-text, var(--gray-9));
  font-size: 13px;
  line-height: 1.6;

  .ant-tabs-nav {
    margin-bottom: 0;
  }

  .ant-tabs-content-holder {
    border-left: 1px var(--portal-border, var(--gray-4)) solid;
    border-right: 1px var(--portal-border, var(--gray-4)) solid;
    border-bottom: 1px var(--portal-border, var(--gray-4)) solid;
    font-size: 13px;
    line-height: 1.6;
  }

  .ant-tabs-tabpane {
    color: var(--portal-text, var(--gray-9));
  }

  .ant-tabs-tab {
    .ant-typography {
      color: var(--portal-text-secondary, var(--gray-6));
    }

    [aria-label='check-circle'] {
      color: var(--gray-5);
    }

    [aria-label='code'] {
      color: var(--gray-5);
    }

    [aria-label='appstore'] {
      color: var(--gray-5);
    }

    &.ant-tabs-tab-active {
      .ant-typography {
        color: var(--portal-text, var(--gray-8));
      }

      [aria-label='check-circle'] {
        color: var(--portal-success, var(--green-5));
      }

      [aria-label='code'] {
        color: var(--portal-accent, var(--geekblue-5));
      }

      [aria-label='appstore'] {
        color: var(--gold-6);
      }
    }
  }
`;

export default ResultTabsShell;
