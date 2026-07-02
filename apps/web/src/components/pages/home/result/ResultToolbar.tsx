import type { ReactNode } from 'react';
import styled from 'styled-components';
import ResultMetaStrip, { ResultMetaItem } from './ResultMetaStrip';

const Toolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
`;

type Props = {
  className?: string;
  meta?: Array<ResultMetaItem | false | null | undefined>;
  actions?: ReactNode;
};

export default function ResultToolbar(props: Props) {
  const { className, meta = [], actions } = props;

  return (
    <Toolbar className={className}>
      <ResultMetaStrip items={meta} />
      {actions}
    </Toolbar>
  );
}
