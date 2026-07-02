import { useEffect, useState } from 'react';
import {
  Alert,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Typography,
  message,
} from 'antd';
import styled from 'styled-components';
import {
  CHART_TYPE_OPTIONS,
  ChartFormValues,
  buildChartSchemaFromControls,
  getChartControlsFromSchema,
  getChartFieldOptions,
} from './AskOneResultUtils';

const { Text } = Typography;

const ChartControlsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 640px) {
    grid-template-columns: 1fr;
  }
`;

export type AskOneChartEditModalProps = {
  visible: boolean;
  records: any[];
  chartSchema: any;
  loading: boolean;
  onCancel: () => void;
  onSubmit: (chartSchema: any) => void;
};

export default function AskOneChartEditModal(props: AskOneChartEditModalProps) {
  const { visible, records, chartSchema, loading, onCancel, onSubmit } = props;
  const [form] = Form.useForm<ChartFormValues>();
  const [chartDraft, setChartDraft] = useState('');
  const fieldOptions = getChartFieldOptions(records);

  const syncDraftFromControls = (values: ChartFormValues) => {
    const nextSchema = buildChartSchemaFromControls(values, records);
    if (nextSchema) setChartDraft(JSON.stringify(nextSchema, null, 2));
  };

  useEffect(() => {
    if (!visible) return;
    const controls = getChartControlsFromSchema(chartSchema, records);
    const nextSchema =
      chartSchema || buildChartSchemaFromControls(controls, records) || {};
    form.setFieldsValue(controls);
    setChartDraft(JSON.stringify(nextSchema, null, 2));
  }, [chartSchema, form, records, visible]);

  const handleSubmit = async () => {
    try {
      await form.validateFields();
    } catch {
      return;
    }
    let nextSchema;
    try {
      nextSchema = JSON.parse(chartDraft);
    } catch {
      message.error('高级配置 JSON 不是合法 JSON');
      return;
    }
    if (!nextSchema?.mark || !nextSchema?.encoding) {
      message.error('请至少选择维度字段和指标字段');
      return;
    }
    onSubmit(nextSchema);
  };

  return (
    <Modal
      title="编辑结果卡片"
      centered
      destroyOnClose
      visible={visible}
      confirmLoading={loading}
      okText="更新卡片"
      cancelText="取消"
      onOk={handleSubmit}
      onCancel={onCancel}
      width={820}
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="优先使用下方控件调整结果卡片；高级配置会同步为 Vega-Lite，可按需微调。"
        />
        <Form
          form={form}
          layout="vertical"
          preserve={false}
          onValuesChange={(_, values) => syncDraftFromControls(values)}
        >
          <ChartControlsGrid>
            <Form.Item
              label="展示类型"
              name="chartType"
              rules={[{ required: true, message: '请选择展示类型' }]}
            >
              <Select options={CHART_TYPE_OPTIONS} />
            </Form.Item>
            <Form.Item
              label="维度字段"
              name="dimensionFields"
              rules={[{ required: true, message: '请选择维度字段' }]}
            >
              <Select
                mode="multiple"
                maxTagCount="responsive"
                showSearch
                optionFilterProp="label"
                options={fieldOptions}
              />
            </Form.Item>
            <Form.Item
              label="指标字段"
              name="metricFields"
              rules={[{ required: true, message: '请选择指标字段' }]}
            >
              <Select
                mode="multiple"
                maxTagCount="responsive"
                showSearch
                optionFilterProp="label"
                options={fieldOptions}
              />
            </Form.Item>
            <Form.Item label="颜色分组" name="colorField">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                options={fieldOptions}
              />
            </Form.Item>
          </ChartControlsGrid>
        </Form>
        <div>
          <Text className="d-block gray-7 mb-2">高级配置 JSON</Text>
          <Input.TextArea
            value={chartDraft}
            autoSize={{ minRows: 8, maxRows: 16 }}
            onChange={(event) => setChartDraft(event.target.value)}
          />
        </div>
      </Space>
    </Modal>
  );
}
