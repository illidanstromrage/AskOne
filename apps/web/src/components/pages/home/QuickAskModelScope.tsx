import { useMemo } from 'react';
import styled from 'styled-components';
import { Button, Empty, Skeleton, Tag, Typography } from 'antd';
import CheckOutlined from '@ant-design/icons/CheckOutlined';
import DatabaseOutlined from '@ant-design/icons/DatabaseOutlined';
import PartitionOutlined from '@ant-design/icons/PartitionOutlined';
import FieldTimeOutlined from '@ant-design/icons/FieldTimeOutlined';
import BarChartOutlined from '@ant-design/icons/BarChartOutlined';
import { QuickAskModelContext } from '@/utils/quickAskContext';

const { Text } = Typography;

const ScopeWrap = styled.div`
  width: min(1000px, calc(100vw - 328px));
  margin: 22px auto 12px;

  @media (max-width: 920px) {
    width: calc(100vw - 32px);
  }
`;

const ScopeHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;

  .title {
    color: #111827;
    font-size: 14px;
    font-weight: 650;
  }

  .hint {
    margin-top: 2px;
    color: #667085;
    font-size: 12px;
  }
`;

const HeaderActions = styled.div`
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

const ModelGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 8px;
`;

const ModelButton = styled.button<{ $active?: boolean }>`
  position: relative;
  width: 100%;
  min-height: 118px;
  padding: 12px 12px 10px;
  text-align: left;
  background: ${(props) => (props.$active ? '#f7fbff' : '#fff')};
  border: 1px solid ${(props) => (props.$active ? '#9cc2ff' : '#e5eaf2')};
  border-radius: 8px;
  box-shadow: ${(props) =>
    props.$active ? '0 8px 22px rgba(21, 93, 252, 0.08)' : 'none'};
  cursor: pointer;
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    transform 0.16s ease;

  &:hover {
    border-color: #9cc2ff;
    box-shadow: 0 8px 22px rgba(21, 93, 252, 0.08);
    transform: translateY(-1px);
  }

  .model-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }

  .model-name {
    color: #111827;
    font-size: 13px;
    font-weight: 650;
    line-height: 1.35;
  }

  .model-ref {
    margin-top: 2px;
    color: #8a94a6;
    font-size: 11px;
  }

  .model-desc {
    display: -webkit-box;
    min-height: 32px;
    margin-top: 8px;
    overflow: hidden;
    color: #667085;
    font-size: 12px;
    line-height: 1.45;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 9px;
  }

  .scope-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 21px;
    padding: 0 7px;
    color: #475467;
    background: #f8fafc;
    border: 1px solid #edf1f7;
    border-radius: 999px;
    font-size: 11px;
    line-height: 19px;
  }

  .scope-chip .anticon {
    color: #667085;
    font-size: 11px;
  }
`;

const EmptyBox = styled.div`
  padding: 16px;
  background: #fff;
  border: 1px solid #e5eaf2;
  border-radius: 8px;
`;

const parseProperties = (value: any) => {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

export const isQuickAskModelInfo = (model: any) => {
  const properties = parseProperties(model?.properties);
  const tags = Array.isArray(properties.tags) ? properties.tags : [];
  return (
    properties.quickAsk === true ||
    tags.some((tag: any) => String(tag).trim().toLowerCase() === 'quickask') ||
    tags.some((tag: any) =>
      ['通用问数', '快速问数'].includes(String(tag).trim()),
    )
  );
};

const fieldLabel = (field: any) =>
  field?.displayName || field?.referenceName || field?.sourceColumnName || '';

const isTimeField = (field: any) =>
  /date|time|day|month|year|日期|时间|月份|年度|周期/i.test(
    `${fieldLabel(field)} ${field?.type || ''}`,
  );

const isMeasureField = (field: any) =>
  field?.isCalculated ||
  /int|decimal|double|float|number|numeric|amount|price|rate|余额|金额|数量|率|额|净值|规模/i.test(
    `${fieldLabel(field)} ${field?.type || ''}`,
  );

const modelToContext = (model: any): QuickAskModelContext => ({
  id: model.id,
  referenceName: model.referenceName,
  sourceTableName: model.sourceTableName,
  displayName: model.displayName,
  description:
    model.description || parseProperties(model.properties).description,
});

const modelKey = (model?: QuickAskModelContext | null) =>
  String(model?.id || model?.referenceName || model?.sourceTableName || '');

const summarizeModel = (model: any) => {
  const fields = [...(model.fields || []), ...(model.calculatedFields || [])];
  const timeFields = fields.filter(isTimeField);
  const measureFields = fields.filter(isMeasureField);
  const dimensions = fields.filter(
    (field) => !isTimeField(field) && !isMeasureField(field),
  );
  const properties = parseProperties(model.properties);
  const unit =
    properties.unit ||
    properties.measureUnit ||
    fields.map((field) => parseProperties(field.properties).unit).find(Boolean);
  return {
    periods: timeFields.map(fieldLabel).filter(Boolean).slice(0, 2),
    dimensions: dimensions.map(fieldLabel).filter(Boolean).slice(0, 2),
    measures: measureFields.map(fieldLabel).filter(Boolean).slice(0, 2),
    unit: unit ? String(unit) : '',
  };
};

type Props = {
  models?: any[];
  loading?: boolean;
  selectedModel?: QuickAskModelContext | null;
  onChange: (model: QuickAskModelContext | null) => void;
};

export default function QuickAskModelScope(props: Props) {
  const { models = [], loading, selectedModel, onChange } = props;
  const quickModels = useMemo(
    () => models.filter(isQuickAskModelInfo),
    [models],
  );

  if (loading) {
    return (
      <ScopeWrap>
        <Skeleton active paragraph={{ rows: 2 }} title={false} />
      </ScopeWrap>
    );
  }

  return (
    <ScopeWrap>
      <ScopeHeader>
        <div>
          <div className="title">通用问数数据范围</div>
          <div className="hint">
            默认自动匹配已标记的通用问数范围；也可以手动限定一组数据保证口径一致。
          </div>
        </div>
        <HeaderActions>
          {selectedModel ? (
            <>
              <Tag color="blue">已限定数据</Tag>
              <Button size="small" onClick={() => onChange(null)}>
                自动匹配
              </Button>
            </>
          ) : (
            <Tag color="green">自动匹配</Tag>
          )}
        </HeaderActions>
      </ScopeHeader>
      {!quickModels.length ? (
        <EmptyBox>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="当前项目还没有标记为“通用问数”的数据范围"
          />
        </EmptyBox>
      ) : (
        <ModelGrid>
          {quickModels.map((model) => {
            const context = modelToContext(model);
            const active = modelKey(context) === modelKey(selectedModel);
            const summary = summarizeModel(model);
            const description =
              context.description ||
              '围绕该数据范围进行通用问数，适合指标查询、趋势、排名和维度拆分。';
            return (
              <ModelButton
                key={modelKey(context)}
                type="button"
                $active={active}
                onClick={() => onChange(active ? null : context)}
              >
                <div className="model-top">
                  <div>
                    <div className="model-name">
                      {context.displayName || context.referenceName}
                    </div>
                    <div className="model-ref">{context.referenceName}</div>
                  </div>
                  {active ? (
                    <Tag color="blue" icon={<CheckOutlined />}>
                      当前
                    </Tag>
                  ) : (
                    <DatabaseOutlined className="gray-6" />
                  )}
                </div>
                <div className="model-desc">{description}</div>
                <div className="chip-row">
                  <span className="scope-chip">
                    <FieldTimeOutlined />
                    {summary.periods[0] || '统计周期'}
                  </span>
                  <span className="scope-chip">
                    <PartitionOutlined />
                    {summary.dimensions[0] || '分析维度'}
                  </span>
                  <span className="scope-chip">
                    <BarChartOutlined />
                    {summary.measures[0] || '核心指标'}
                  </span>
                  {summary.unit && (
                    <span className="scope-chip">单位：{summary.unit}</span>
                  )}
                </div>
              </ModelButton>
            );
          })}
        </ModelGrid>
      )}
      {!!quickModels.length && (
        <div className="mt-2">
          <Text type="secondary" className="text-sm">
            可以问：这里有哪些核心指标？按什么周期统计？能按哪些维度拆分？某个指标最近趋势如何？
          </Text>
        </div>
      )}
    </ScopeWrap>
  );
}
