import { Radio, Tag, Typography } from 'antd';
import RobotOutlined from '@ant-design/icons/RobotOutlined';
import SearchOutlined from '@ant-design/icons/SearchOutlined';
import styled, { css } from 'styled-components';

export type AskingWorkbenchMode = 'fast' | 'analyst';

interface Props {
  mode: AskingWorkbenchMode;
  title?: string;
  description?: string;
  runtimeStatus?: string;
  runtimeName?: string;
  executionStatus?: string;
  executionTraceId?: string;
  executionLatencyMs?: number;
  onModeChange: (mode: AskingWorkbenchMode) => void;
  variant?: 'default' | 'goose';
}

const { Text } = Typography;

const Wrap = styled.div<{ $variant?: Props['variant'] }>`
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  min-height: 64px;
  padding: 10px 22px;
  background: linear-gradient(90deg, #ffffff 0%, #f8fcff 48%, #fbf9f2 100%);
  border-bottom: 1px solid rgba(30, 64, 175, 0.11);
  box-shadow: 0 1px 0 rgba(15, 23, 42, 0.035);

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      min-height: 48px;
      padding: 8px 18px;
      background: rgba(255, 255, 255, 0.92);
      border-bottom: 1px solid #e3e6ea;
      box-shadow: none;
      backdrop-filter: blur(10px);
    `}

  @media (max-width: 920px) {
    position: static;
    flex-direction: column;
    align-items: flex-start;
    padding: 14px 16px;
  }
`;

const TitleBlock = styled.div`
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
`;

const TitleRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;
`;

const ProductTitle = styled.div`
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: 1;
`;

const ActiveDot = styled.span<{ $variant?: Props['variant'] }>`
  width: 7px;
  height: 7px;
  flex: 0 0 7px;
  background: #91cb80;
  border-radius: 999px;
  box-shadow: 0 0 0 3px rgba(145, 203, 128, 0.14);

  ${(props) =>
    props.$variant !== 'goose' &&
    css`
      display: none;
    `}
`;

const WorkbenchTitle = styled.div<{ $variant?: Props['variant'] }>`
  min-width: 0;
  overflow: hidden;
  color: #111827;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: 0;
  text-overflow: ellipsis;
  white-space: nowrap;

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      color: #2f343b;
      font-size: 14px;
      font-weight: 600;
    `}
`;

const ModeGlyph = styled.span<{ $variant?: Props['variant'] }>`
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--askone-accent);
  background: linear-gradient(135deg, #edf4ff 0%, #e8f6f4 100%);
  border: 1px solid rgba(21, 93, 252, 0.18);

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      width: 20px;
      height: 20px;
      flex-basis: 20px;
      color: #3f434b;
      background: transparent;
      border-color: transparent;
      border-radius: 6px;
    `}
`;

const Actions = styled.div`
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 2px;

  @media (max-width: 920px) {
    justify-content: flex-start;
  }
`;

const StyledModeGroup = styled(Radio.Group)<{ $variant?: Props['variant'] }>`
  display: inline-flex;
  flex-shrink: 0;
  padding: 3px;
  background: rgba(241, 245, 249, 0.86);
  border: 1px solid rgba(30, 64, 175, 0.12);
  border-radius: 10px;

  .ant-radio-button-wrapper {
    flex: 0 0 auto;
    min-width: 84px;
    height: 30px;
    line-height: 30px;
    color: #475569;
    text-align: center;
    background: transparent;
    border: 0;
    border-radius: 8px !important;
    box-shadow: none !important;
  }

  .ant-radio-button-wrapper::before {
    display: none;
  }

  .ant-radio-button-wrapper-checked {
    color: var(--askone-accent) !important;
    background: #fff !important;
    box-shadow: 0 4px 12px rgba(21, 93, 252, 0.13) !important;
  }

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      padding: 2px;
      background: #f4f6f7;
      border-color: #e3e6ea;
      border-radius: 8px;

      .ant-radio-button-wrapper {
        min-width: 74px;
        height: 26px;
        color: #606c7a;
        line-height: 26px;
        border-radius: 6px !important;
        font-size: 12px;
      }

      .ant-radio-button-wrapper-checked {
        color: #3f434b !important;
        background: #ffffff !important;
        box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06) !important;
      }
    `}
`;

const DetailRow = styled.div`
  display: block;
  min-width: 0;
`;

const StatusRow = styled.div<{ $variant?: Props['variant'] }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  min-width: 0;

  .ant-tag {
    display: inline-flex;
    align-items: center;
    height: 24px;
    margin-right: 0;
    color: #43536a;
    background: rgba(248, 250, 252, 0.82);
    border-color: rgba(30, 64, 175, 0.1);
    border-radius: 999px;
    font-size: 12px;
    line-height: 22px;
  }

  .askone-mode-tag {
    color: #1677ff;
    background: linear-gradient(135deg, #eaf3ff 0%, #e8f6f4 100%);
    border-color: #cfe4ff;
  }

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      gap: 5px;

      .ant-tag {
        height: 20px;
        padding: 0 7px;
        color: #606c7a;
        background: #f4f6f7;
        border-color: #e3e6ea;
        border-radius: 999px;
        font-size: 11px;
        line-height: 18px;
      }
    `}
`;

const Description = styled(Text)`
  display: block;
  min-width: 0;
  max-width: none;
  overflow: hidden;
  color: #64748b !important;
  font-size: 12px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;

  @media (max-width: 920px) {
    white-space: normal;
  }
`;

const runtimeStatusText = (status?: string) => {
  const normalized = String(status || '').toUpperCase();
  if (!normalized) return '';
  if (normalized.includes('RUNNING')) return '运行中';
  if (normalized.includes('RECYCLED') || normalized.includes('IDLE')) {
    return '空闲';
  }
  if (normalized.includes('FAILED')) return '异常';
  if (normalized.includes('START') || normalized.includes('PENDING')) {
    return '启动中';
  }
  if (normalized.includes('CLOSED')) return '已关闭';
  return status || '';
};

export default function AskingWorkbenchModeBar(props: Props) {
  const {
    mode,
    title = '',
    description,
    runtimeStatus,
    runtimeName,
    executionStatus,
    executionLatencyMs,
    onModeChange,
    variant = 'default',
  } = props;
  const executionStatusText =
    executionStatus === 'SUCCEEDED'
      ? '成功'
      : executionStatus === 'FAILED'
        ? '失败'
        : executionStatus === 'RUNNING'
          ? '运行中'
          : executionStatus;

  return (
    <Wrap data-askone-modebar-variant={variant} $variant={variant}>
      <TitleBlock>
        <TitleRow>
          <ProductTitle>
            <ModeGlyph $variant={variant}>
              {mode === 'analyst' ? <RobotOutlined /> : <SearchOutlined />}
            </ModeGlyph>
            <ActiveDot $variant={variant} aria-hidden="true" />
            <WorkbenchTitle $variant={variant} title={title || 'AskOne'}>
              {title || 'AskOne'}
            </WorkbenchTitle>
            <StatusRow $variant={variant}>
              {variant !== 'goose' && mode === 'fast' && (
                <Tag className="askone-mode-tag">通用问数</Tag>
              )}
              {variant !== 'goose' && mode === 'analyst' && (
                <Tag className="askone-mode-tag">深度分析</Tag>
              )}
              {runtimeStatus && (
                <Tag>
                  {variant === 'goose'
                    ? runtimeStatusText(runtimeStatus)
                    : `运行时：${runtimeStatusText(runtimeStatus)}`}
                </Tag>
              )}
              {executionStatusText && (
                <Tag>
                  {variant === 'goose'
                    ? executionStatusText
                    : `执行：${executionStatusText}`}
                </Tag>
              )}
              {executionLatencyMs !== undefined &&
                executionLatencyMs !== null && (
                  <Tag>
                    {variant === 'goose' ? '' : '耗时：'}
                    {executionLatencyMs < 1000
                      ? `${executionLatencyMs}ms`
                      : `${(executionLatencyMs / 1000).toFixed(1)}s`}
                  </Tag>
                )}
            </StatusRow>
          </ProductTitle>
          <Actions>
            <StyledModeGroup
              $variant={variant}
              optionType="button"
              value={mode}
              onChange={(event) => onModeChange(event.target.value)}
              options={[
                { label: '通用问数', value: 'fast' },
                { label: '深度分析', value: 'analyst' },
              ]}
            />
          </Actions>
        </TitleRow>
        {description && (
          <DetailRow>
            <Description>
              {description}
              {runtimeName ? ` · ${runtimeName}` : ''}
            </Description>
          </DetailRow>
        )}
      </TitleBlock>
    </Wrap>
  );
}
