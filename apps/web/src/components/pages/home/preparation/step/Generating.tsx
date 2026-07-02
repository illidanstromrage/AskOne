import { Typography } from 'antd';
import { Spinner } from '@/components/PageLoading';

interface Props {
  generating?: boolean;
  correcting?: boolean;
  loading?: boolean;
}

export default function Generating(props: Props) {
  const { loading, generating, correcting } = props;

  return (
    <>
      <Typography.Text className="gray-8">生成查询</Typography.Text>
      <div className="gray-7 text-sm mt-1">
        {generating || correcting ? (
          <div className="d-flex align-center gx-2">
            {correcting ? '正在校验查询' : '正在生成查询'}
            <Spinner className="gray-6" size={12} />
          </div>
        ) : (
          <>
            <div>查询已生成</div>
            {loading && (
              <div className="d-flex align-center gx-2 mt-1">
                正在整理结果 <Spinner className="gray-6" size={16} />
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
