import type { ReactNode } from 'react';
import { Tag } from 'antd';
import styled from 'styled-components';

export type ResultMetaItem = {
  key: string;
  label: ReactNode;
  color?: string;
};

const Strip = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
`;

type Props = {
  items: Array<ResultMetaItem | false | null | undefined>;
};

export default function ResultMetaStrip(props: Props) {
  const items = props.items.filter(Boolean) as ResultMetaItem[];
  if (!items.length) return null;

  return (
    <Strip>
      {items.map((item) => (
        <Tag key={item.key} color={item.color}>
          {item.label}
        </Tag>
      ))}
    </Strip>
  );
}
