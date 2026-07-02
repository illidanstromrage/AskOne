import { ChartStatus } from '@server/models/adaptor';
import { ThreadResponseChartDetail } from '@/apollo/server/repositories/threadResponseRepository';

export type ChartAxisAdjustment = {
  chartType: string;
  xAxis?: string;
  yAxis?: string;
  xOffset?: string;
  color?: string;
  theta?: string;
};

export const splitChartAxisSelection = (value?: string) =>
  String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export const shouldUseLocalChartAdjustment = (
  adjustment: ChartAxisAdjustment,
) =>
  splitChartAxisSelection(adjustment.xAxis).length > 1 ||
  splitChartAxisSelection(adjustment.yAxis).length > 1;

const chartMark = (chartType: string) => {
  const normalized = String(chartType || '').toUpperCase();
  if (normalized === 'PIE') return 'arc';
  if (normalized === 'MULTI_LINE') return 'line';
  if (normalized.includes('BAR')) return 'bar';
  return normalized.toLowerCase() || 'bar';
};

const fieldTypeFromSchema = (
  chartSchema: Record<string, any> | undefined,
  field: string,
  fallback: string,
) => {
  const encoding = chartSchema?.encoding || {};
  const encoded = Object.values(encoding).find(
    (item: any) => item?.field === field,
  ) as any;
  return encoded?.type || fallback;
};

export const buildLocalChartAdjustmentDetail = ({
  chartDetail,
  adjustment,
}: {
  chartDetail?: ThreadResponseChartDetail;
  adjustment: ChartAxisAdjustment;
}): ThreadResponseChartDetail | null => {
  const xAxes = splitChartAxisSelection(adjustment.xAxis);
  const yAxes = splitChartAxisSelection(adjustment.yAxis);
  const xField = xAxes[0];
  const yField = yAxes[0] || adjustment.theta;
  if (!xField || !yField) return null;

  const existingSchema = chartDetail?.chartSchema || {};
  const mark = chartMark(adjustment.chartType);
  const multipleMetrics = yAxes.length > 1;
  const colorField =
    adjustment.color || (multipleMetrics ? 'Metric' : xAxes[1]);
  const baseSchema = {
    $schema:
      existingSchema.$schema ||
      'https://vega.github.io/schema/vega-lite/v5.json',
    data: existingSchema.data || { values: [] },
    title: existingSchema.title,
  };

  const chartSchema =
    mark === 'arc'
      ? {
          ...baseSchema,
          mark: { type: 'arc' },
          encoding: {
            theta: {
              field: yField,
              type: fieldTypeFromSchema(existingSchema, yField, 'quantitative'),
            },
            color: {
              field: adjustment.color || xField,
              type: fieldTypeFromSchema(
                existingSchema,
                adjustment.color || xField,
                'nominal',
              ),
            },
          },
        }
      : {
          ...baseSchema,
          mark: { type: mark },
          transform: multipleMetrics
            ? [{ fold: yAxes, as: ['Metric', 'Value'] }]
            : undefined,
          encoding: {
            x: {
              field: xField,
              type: fieldTypeFromSchema(existingSchema, xField, 'nominal'),
            },
            y: multipleMetrics
              ? { field: 'Value', type: 'quantitative' }
              : {
                  field: yField,
                  type: fieldTypeFromSchema(
                    existingSchema,
                    yField,
                    'quantitative',
                  ),
                },
            color: colorField
              ? {
                  field: colorField,
                  type:
                    colorField === 'Metric'
                      ? 'nominal'
                      : fieldTypeFromSchema(
                          existingSchema,
                          colorField,
                          'nominal',
                        ),
                }
              : undefined,
            xOffset:
              String(adjustment.chartType || '').toUpperCase() ===
                'GROUPED_BAR' &&
              colorField &&
              colorField !== 'Metric'
                ? {
                    field: colorField,
                    type: fieldTypeFromSchema(
                      existingSchema,
                      colorField,
                      'nominal',
                    ),
                  }
                : undefined,
          },
        };

  return {
    ...(chartDetail || {}),
    status: ChartStatus.FINISHED,
    chartType: String(adjustment.chartType || chartDetail?.chartType || 'BAR'),
    chartSchema,
    adjustment: true,
    error: null,
    description: '已根据多字段图表配置更新图表。',
  };
};
