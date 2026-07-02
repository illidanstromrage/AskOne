import { Typography } from 'antd';

export default function SQLPairFinished() {
  return (
    <>
      <Typography.Text className="gray-8">使用问题与 SQL</Typography.Text>
      <div className="gray-7 text-sm mt-1">
        <div>已命中匹配样例，正在直接返回结果。</div>
      </div>
    </>
  );
}
