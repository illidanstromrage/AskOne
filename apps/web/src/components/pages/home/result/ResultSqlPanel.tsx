import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import styled from 'styled-components';
import { formatSqlForDisplay } from './AskOneResultUtils';

const SQLCodeBlock = dynamic(() => import('@/components/code/SQLCodeBlock'), {
  ssr: false,
});

const Panel = styled.pre`
  margin: 0;

  .adm_code-block {
    border-top: none;
    border-radius: 0 0 4px 4px;
  }
`;

const Toolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
  gap: 12px;
  padding: 4px 8px;
  background-color: var(--gray-2);
  border: 1px solid var(--portal-border, var(--gray-3));
  border-bottom: 0;
  border-radius: 4px 4px 0 0;
`;

type Props = {
  className?: string;
  headerLeft?: ReactNode;
  headerRight?: ReactNode;
  code?: string | null;
  maxHeight?: string;
  loading?: boolean;
  copyable?: boolean;
  onCopy?: () => void;
};

export default function ResultSqlPanel(props: Props) {
  const {
    className,
    headerLeft,
    headerRight,
    code,
    maxHeight = '300',
    loading,
    copyable = true,
    onCopy,
  } = props;

  return (
    <Panel className={className}>
      {(headerLeft || headerRight) && (
        <Toolbar className="text-family-base">
          <div>{headerLeft}</div>
          <div>{headerRight}</div>
        </Toolbar>
      )}
      <SQLCodeBlock
        code={formatSqlForDisplay(code)}
        showLineNumbers
        maxHeight={maxHeight}
        loading={loading}
        copyable={copyable}
        onCopy={onCopy}
      />
    </Panel>
  );
}
