import { Form, Row, Col, Select } from 'antd';
import { ChartType } from '@/apollo/client/graphql/__types__';

const CHART_TYPE_LABELS: Partial<Record<ChartType, string>> = {
  [ChartType.BAR]: '柱状图',
  [ChartType.GROUPED_BAR]: '分组柱状图',
  [ChartType.STACKED_BAR]: '堆叠柱状图',
  [ChartType.LINE]: '折线图',
  [ChartType.MULTI_LINE]: '多折线图',
  [ChartType.PIE]: '饼图',
};

export const getChartTypeOptions = () => {
  return Object.entries(ChartType).map(([key, value]) => ({
    label: CHART_TYPE_LABELS[value] || value,
    value: key,
  }));
};

export const getColumnOptions = (
  columns: { name: string; type: string }[],
  titleMap?: Record<string, string>,
) => {
  return (columns || []).map((column) => ({
    label: titleMap?.[column.name] || column.name,
    value: column.name,
  }));
};

export function ChartTypeProperty(props: {
  options: { label: string; value: string }[];
}) {
  const { options } = props;
  return (
    <Form.Item className="mb-0" label="图表类型" name="chartType">
      <Select size="small" options={options} placeholder="选择图表类型" />
    </Form.Item>
  );
}

export function AxisProperty(props: {
  options: { label: string; value: string }[];
}) {
  const { options } = props;
  return (
    <Row gutter={16}>
      <Col span={12}>
        <Form.Item className="mb-0" label="X 轴" name="xAxis">
          <Select
            size="small"
            mode="multiple"
            maxTagCount="responsive"
            showSearch
            optionFilterProp="label"
            options={options}
            placeholder="选择 X 轴"
          />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item className="mb-0" label="Y 轴" name="yAxis">
          <Select
            size="small"
            mode="multiple"
            maxTagCount="responsive"
            showSearch
            optionFilterProp="label"
            options={options}
            placeholder="选择 Y 轴"
          />
        </Form.Item>
      </Col>
    </Row>
  );
}

export interface PropertiesProps {
  columns: { name: string; type: string }[];
  titleMap: Record<string, string>;
  onChartTypeChange: (chartType: ChartType) => void;
}

export default function BasicProperties(props: PropertiesProps) {
  const { columns, titleMap } = props;
  const chartTypeOptions = getChartTypeOptions();
  const columnOptions = getColumnOptions(columns, titleMap);
  return (
    <>
      <Row className="mb-2" gutter={16}>
        <Col span={12}>
          <ChartTypeProperty options={chartTypeOptions} />
        </Col>
        <Col span={12}></Col>
      </Row>
      <AxisProperty options={columnOptions} />
    </>
  );
}
