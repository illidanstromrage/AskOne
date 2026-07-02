import { Alert } from 'antd';

type Props = {
  columnMasksApplied?: any[];
  rowFiltersConfigured?: number;
  rowFiltersApplied?: any[];
};

const buildDataAccessDescription = ({
  columnMasksApplied = [],
  rowFiltersConfigured = 0,
  rowFiltersApplied = [],
}: Required<Props>) =>
  [
    columnMasksApplied.length
      ? `字段脱敏：${columnMasksApplied
          .map((mask: any) => `${mask.columnName}(${mask.maskType})`)
          .join(', ')}`
      : '',
    rowFiltersConfigured
      ? rowFiltersApplied.length
        ? `行级过滤已注入：${rowFiltersApplied
            .map((filter: any) => filter.modelName)
            .join(', ')}`
        : `当前项目配置了 ${rowFiltersConfigured} 条行级过滤策略，本次 SQL 未命中对应模型。`
      : '',
  ]
    .filter(Boolean)
    .join('；');

export default function ResultDataAccessAlert(props: Props) {
  const columnMasksApplied = props.columnMasksApplied || [];
  const rowFiltersConfigured = Number(props.rowFiltersConfigured || 0);
  const rowFiltersApplied = props.rowFiltersApplied || [];
  if (!columnMasksApplied.length && !rowFiltersConfigured) return null;

  return (
    <Alert
      type="info"
      showIcon
      message="数据权限策略已参与本次结果"
      description={buildDataAccessDescription({
        columnMasksApplied,
        rowFiltersConfigured,
        rowFiltersApplied,
      })}
    />
  );
}
