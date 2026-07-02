import styled from 'styled-components';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Form, Button, Skeleton, Modal, message, Select } from 'antd';
import { attachLoading } from '@/utils/helper';
import ReloadOutlined from '@ant-design/icons/ReloadOutlined';
import BasicProperties from '@/components/chart/properties/BasicProperties';
import DonutProperties from '@/components/chart/properties/DonutProperties';
import LineProperties from '@/components/chart/properties/LineProperties';
import StackedBarProperties from '@/components/chart/properties/StackedBarProperties';
import GroupedBarProperties from '@/components/chart/properties/GroupedBarProperties';
import { Props as AnswerResultProps } from '@/components/pages/home/promptThread/AnswerResult';
import { ChartType } from '@/apollo/client/graphql/__types__';
import { usePreviewDataMutation } from '@/apollo/client/graphql/home.generated';
import { isEmpty, isEqual } from 'lodash';
import {
  getChartSpecFieldTitleMap,
  getChartSpecOptionValues,
} from '@/components/chart/handler';
import { getChartIsFinished } from '@/utils/askExecutionChain';
import {
  useCreateDashboardItemMutation,
  useDashboardsQuery,
} from '@/apollo/client/graphql/dashboard.generated';
import { DashboardItemType } from '@/apollo/server/repositories';
import usePromptThreadStore from './store';
import ResultActionBar from '@/components/pages/home/result/ResultActionBar';
import ResultChartFrame from '@/components/pages/home/result/ResultChartFrame';
import {
  buildRecordsFromPreviewData,
  getPreviewDataColumns,
} from '@/components/pages/home/result/ResultDataUtils';

const StyledSkeleton = styled(Skeleton)`
  padding: 16px;
  .ant-skeleton-paragraph {
    margin-bottom: 0;
  }
`;

export const getIsChartFinished = getChartIsFinished;

const getDynamicProperties = (chartType: ChartType) => {
  const propertiesMap = {
    [ChartType.GROUPED_BAR]: GroupedBarProperties,
    [ChartType.STACKED_BAR]: StackedBarProperties,
    [ChartType.LINE]: LineProperties,
    [ChartType.MULTI_LINE]: LineProperties,
    [ChartType.PIE]: DonutProperties,
  };
  return propertiesMap[chartType] || BasicProperties;
};

export default function ChartAnswer(props: AnswerResultProps) {
  const { onGenerateChartAnswer, onAdjustChartAnswer } = usePromptThreadStore();
  const { threadResponse } = props;
  const [regenerating, setRegenerating] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [newValues, setNewValues] = useState(null);
  const [pinDashboardId, setPinDashboardId] = useState<number | undefined>();

  const [form] = Form.useForm();
  const chartType = Form.useWatch('chartType', form);
  const { chartDetail } = threadResponse;
  const { error, status, adjustment } = chartDetail || {};
  const { data: dashboardsResult } = useDashboardsQuery();
  const dashboards = dashboardsResult?.dashboards || [];

  const [previewData, previewDataResult] = usePreviewDataMutation({
    onError: (error) => console.error(error),
  });

  const [createDashboardItem] = useCreateDashboardItemMutation({
    onError: (error) => message.error(error.message || '固定到运营看板失败'),
    onCompleted: () => {
      message.success('图表已固定到运营看板');
    },
  });

  // initial trigger when render
  useEffect(() => {
    previewData({
      variables: { where: { responseId: threadResponse.id } },
    });
  }, []);

  const chartSpec = useMemo(() => {
    if (
      !chartDetail?.chartSchema ||
      (getIsChartFinished(status) && isEmpty(chartDetail?.chartSchema))
    )
      return null;
    return chartDetail.chartSchema;
  }, [chartDetail]);

  const chartOptionValues = useMemo(() => {
    return getChartSpecOptionValues(chartDetail);
  }, [chartDetail]);

  const chartSpecFieldTitleMap = useMemo(() => {
    return getChartSpecFieldTitleMap(chartSpec?.encoding);
  }, [chartSpec]);

  useEffect(() => {
    form.setFieldsValue(chartOptionValues);
  }, [chartOptionValues]);

  const isAdjusted = useMemo(() => {
    return newValues !== null && !isEqual(chartOptionValues, newValues);
  }, [chartOptionValues, newValues]);

  const dataValues = useMemo(() => {
    return buildRecordsFromPreviewData(previewDataResult.data?.previewData);
  }, [previewDataResult.data]);

  const dataColumns = useMemo(() => {
    return getPreviewDataColumns(previewDataResult.data?.previewData);
  }, [previewDataResult.data]);

  const loading =
    previewDataResult.loading || !getIsChartFinished(status) || regenerating;

  const DynamicProperties = getDynamicProperties(chartType as ChartType);

  const onFormChange = () => {
    setNewValues(form.getFieldsValue());
  };

  const onRegenerate = () => {
    attachLoading(onGenerateChartAnswer, setRegenerating)(threadResponse.id);
    onResetState();
  };

  const onResetState = () => {
    setIsEditMode(false);
    setNewValues(null);
    form.resetFields();
  };

  const onReload = () => {
    Modal.confirm({
      title: '确认重新生成图表？',
      onOk: onRegenerate,
    });
  };

  const onEdit = () => {
    setIsEditMode(!isEditMode);
  };

  const onPin = () => {
    const defaultDashboardId = pinDashboardId || dashboards[0]?.id;
    let selectedDashboardId = defaultDashboardId;
    Modal.confirm({
      title: '固定到运营看板',
      content: (
        <Select
          style={{ width: '100%', marginTop: 12 }}
          placeholder="选择运营看板"
          defaultValue={defaultDashboardId}
          options={dashboards.map((dashboard) => ({
            label: dashboard.name,
            value: dashboard.id,
          }))}
          onChange={(value) => {
            selectedDashboardId = value;
            setPinDashboardId(value);
          }}
        />
      ),
      okText: '保存',
      cancelText: '取消',
      onOk: async () =>
        await createDashboardItem({
          variables: {
            data: {
              // DashboardItemType is compatible with ChartType
              itemType: chartType as unknown as DashboardItemType,
              responseId: threadResponse.id,
              dashboardId: selectedDashboardId,
            },
          },
        }),
    });
  };

  const onResetAdjustment = () => {
    setNewValues(null);
    form.resetFields();
  };

  const onAdjustChart = async () => {
    const values = form.getFieldsValue();
    const normalizeAxis = (value: any) =>
      Array.isArray(value) ? value.filter(Boolean).join(',') : value;
    attachLoading(onAdjustChartAnswer, setRegenerating)(threadResponse.id, {
      ...values,
      xAxis: normalizeAxis(values.xAxis),
      yAxis: normalizeAxis(values.yAxis),
    });
    onResetState();
  };

  const regenerateBtn = (
    <div className="text-center mt-4">
      <ResultActionBar
        actions={[
          {
            key: 'regenerate-chart',
            label: '重新生成',
            icon: <ReloadOutlined />,
            onClick: onReload,
          },
        ]}
      />
    </div>
  );

  if (error) {
    return (
      <div className="p-6">
        <Alert
          message={error.shortMessage}
          description={error.message}
          type="error"
          showIcon
        />
        {regenerateBtn}
      </div>
    );
  }

  const chartRegenerateBtn = adjustment ? regenerateBtn : null;

  return (
    <StyledSkeleton
      active
      loading={loading}
      paragraph={{ rows: 4 }}
      title={false}
    >
      <div className="gray-10 p-6" style={{ fontSize: 13, lineHeight: 1.6 }}>
        {chartDetail?.description}
        {chartSpec ? (
          <ResultChartFrame
            variant="editable"
            chartSchema={chartSpec}
            records={dataValues}
            isEditMode={isEditMode}
            onEdit={onEdit}
            onReload={onReload}
            onPin={onPin}
            toolbar={
              <Form
                size="small"
                style={{ width: '100%' }}
                form={form}
                initialValues={chartOptionValues}
                onFieldsChange={onFormChange}
              >
                <div className="d-flex justify-content-between align-center">
                  <div className="flex-grow-1">
                    <DynamicProperties
                      columns={dataColumns}
                      titleMap={chartSpecFieldTitleMap}
                    />
                  </div>
                  {isAdjusted && (
                    <div className="d-flex flex-column">
                      <Button className="ml-4 mb-2" onClick={onResetAdjustment}>
                        重置
                      </Button>
                      <Button
                        className="ml-4"
                        type="primary"
                        onClick={onAdjustChart}
                      >
                        调整
                      </Button>
                    </div>
                  )}
                </div>
              </Form>
            }
          />
        ) : (
          chartRegenerateBtn
        )}
      </div>
    </StyledSkeleton>
  );
}
