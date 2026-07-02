import type { ReactNode } from 'react';
import { Typography } from 'antd';

const { Text } = Typography;

type Props = {
  icon?: ReactNode;
  children: ReactNode;
};

export default function ResultTabTitle(props: Props) {
  const { icon, children } = props;
  return (
    <div className="select-none">
      {icon}
      <Text>{children}</Text>
    </div>
  );
}
