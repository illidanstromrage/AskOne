import { Typography } from 'antd';

export default function FixedSQLFinished() {
  return (
    <>
      <Typography.Text className="gray-8">已应用用户提供的 SQL</Typography.Text>
      <div className="gray-7 text-sm mt-1">
        系统生成 SQL 时遇到问题，当前改为执行手动提交的查询。
      </div>
    </>
  );
}
