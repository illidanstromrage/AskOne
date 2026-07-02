import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import { Empty } from 'antd';
import styled from 'styled-components';

const Chart = dynamic(() => import('@/components/chart'), {
  ssr: false,
});

const PanelFrame = styled.div`
  padding: 12px;
  overflow: hidden;
  background: #fff;
  border: 1px solid var(--gray-3);
  border-radius: 8px;
`;

const EditableFrame = styled.div<{ $isEditMode?: boolean }>`
  position: relative;
  padding-top: ${(props) => (props.$isEditMode ? '72px' : 0)};
  padding-bottom: 12px;
  margin-top: 16px;
  overflow: hidden;
  border: 1px solid var(--gray-4);
  border-radius: 4px;
  transition: padding-top 0.2s ease-out;
`;

const FloatingToolbar = styled.div<{ $isEditMode?: boolean }>`
  position: absolute;
  top: ${(props) => (props.$isEditMode ? 0 : '-72px')};
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  background-color: var(--gray-3);
  transition: top 0.2s ease-out;
`;

type Props = {
  variant?: 'panel' | 'editable';
  chartSchema?: any;
  records: any[];
  width?: number | string;
  height?: number;
  isEditMode?: boolean;
  toolbar?: ReactNode;
  emptyDescription?: string;
  onEdit?: () => void;
  onReload?: () => void;
  onPin?: () => void;
};

export default function ResultChartFrame(props: Props) {
  const {
    variant = 'panel',
    chartSchema,
    records,
    width = '100%',
    height,
    isEditMode,
    toolbar,
    emptyDescription = '暂无结果卡片配置，可点击重新生成',
    onEdit,
    onReload,
    onPin,
  } = props;

  const content = chartSchema ? (
    <Chart
      width={width}
      height={height}
      spec={chartSchema}
      values={records}
      onEdit={onEdit}
      onReload={onReload}
      onPin={onPin}
    />
  ) : (
    <Empty description={emptyDescription} />
  );

  if (variant === 'editable') {
    return (
      <EditableFrame $isEditMode={isEditMode}>
        {toolbar && (
          <FloatingToolbar $isEditMode={isEditMode}>{toolbar}</FloatingToolbar>
        )}
        {content}
      </EditableFrame>
    );
  }

  return <PanelFrame>{content}</PanelFrame>;
}
