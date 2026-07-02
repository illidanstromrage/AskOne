import { Typography, Tag } from 'antd';
import { makeIterable } from '@/utils/iteration';
import { Spinner } from '@/components/PageLoading';
import { humanizeExecutionText } from '@/utils/askExecutionPresentation';

interface Props {
  tables: string[];
  loading?: boolean;
  isAdjustment?: boolean;
}

const TagTemplate = ({ name }: { name: string }) => {
  return <Tag className="gray-7 mb-2">{name}</Tag>;
};

const TagIterator = makeIterable(TagTemplate);

export default function Retrieving(props: Props) {
  const { tables, loading, isAdjustment } = props;

  const data = tables.map((table) => ({ name: table }));

  const title = isAdjustment ? '应用数据范围' : '查找数据';

  const modelDescription = isAdjustment ? (
    <>已应用 {tables.length} 个数据范围</>
  ) : (
    <>已找到 {tables.length} 个可用数据范围</>
  );

  return (
    <>
      <Typography.Text className="gray-8">{title}</Typography.Text>
      <div className="gray-7 text-sm mt-1">
        {loading ? (
          <div className="d-flex align-center gx-2">
            正在确认可用数据
            <Spinner className="gray-6" size={12} />
          </div>
        ) : (
          <>
            <div className="mb-1">
              {tables.length
                ? modelDescription
                : humanizeExecutionText('还没有找到明确的数据范围')}
            </div>
            <TagIterator data={data} />
          </>
        )}
      </div>
    </>
  );
}
