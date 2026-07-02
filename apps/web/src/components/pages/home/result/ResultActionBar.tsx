import type { ReactNode } from 'react';
import { Button, Space } from 'antd';

export type ResultAction = {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  type?: 'link' | 'text' | 'default' | 'primary' | 'dashed';
  danger?: boolean;
  loading?: boolean;
  disabled?: boolean;
  href?: string;
  download?: string;
  guideId?: string;
  captureName?: string;
  onClick?: () => void;
};

type Props = {
  actions: Array<ResultAction | false | null | undefined>;
  size?: 'small' | 'middle' | 'large';
  buttonClassName?: string;
};

export default function ResultActionBar(props: Props) {
  const { actions, size = 'small', buttonClassName } = props;
  const safeActions = actions.filter(Boolean) as ResultAction[];
  if (!safeActions.length) return null;

  return (
    <Space size={4} wrap>
      {safeActions.map((action) => (
        <Button
          key={action.key}
          className={buttonClassName}
          size={size}
          type={action.type}
          danger={action.danger}
          icon={action.icon}
          loading={action.loading}
          disabled={action.disabled}
          href={action.href}
          download={action.download}
          onClick={action.onClick}
          data-guideid={action.guideId}
          data-ph-capture={action.captureName ? 'true' : undefined}
          data-ph-capture-attribute-name={action.captureName}
        >
          {action.label}
        </Button>
      ))}
    </Space>
  );
}
