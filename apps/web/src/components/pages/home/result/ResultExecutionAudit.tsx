import { Collapse, Space, Tag, Typography } from 'antd';
import styled from 'styled-components';
import ResultRuntimeSnapshot, {
  formatRuntimePercent,
  runtimeStatusTag,
} from '@/components/pages/home/result/ResultRuntimeSnapshot';
import { GovernanceTags } from '@/components/settings/governance';
import {
  buildExecutionDetailSteps,
  normalizeExecutionStages,
} from '@/utils/executionDetail';
import { buildAskPlusReasoningTrace } from '@/utils/askPlusReasoningTrace';
import { humanizeExecutionText } from '@/utils/askExecutionPresentation';
import {
  getMessageRuntimeInspection,
  hasExecutionAudit,
} from '@/components/pages/home/result/ResultExecutionAuditModel';

export {
  getMessageRuntimeInspection,
  hasExecutionAudit,
} from '@/components/pages/home/result/ResultExecutionAuditModel';

const { Text } = Typography;

const ExecutionSummary = styled.div`
  padding: 14px 16px;
  margin-bottom: 12px;
  background: #fff;
  border: 1px solid #e5eaf2;
  border-radius: 8px;
`;

const ExecutionHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
`;

const ExecutionTitle = styled.div`
  display: flex;
  flex-direction: column;
  gap: 3px;
`;

const SectionLabel = styled.div`
  margin-top: 16px;
  color: #111827;
  font-size: 13px;
  font-weight: 600;
`;

const QuietNote = styled.div`
  margin-top: 8px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
`;

const ExecutionStats = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 12px 18px;
  padding-top: 12px;
  margin-top: 12px;
  border-top: 1px solid #eef1f5;
`;

const StatItem = styled.div`
  min-width: 0;
  padding-right: 18px;
  color: #64748b;
  border-right: 1px solid #eef1f5;
  font-size: 12px;

  &:last-child {
    border-right: 0;
  }
`;

const StatValue = styled.div`
  margin-top: 2px;
  overflow: hidden;
  color: #111827;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const RuntimeInlineNote = styled.div`
  padding-top: 10px;
  margin-top: 10px;
  color: #4b5563;
  border-top: 1px solid #eef1f5;
  font-size: 12px;
  line-height: 1.6;
`;

const CodeBlock = styled.pre`
  max-height: 220px;
  padding: 12px;
  overflow: auto;
  color: #1f2937;
  white-space: pre-wrap;
  background: #f8fafc;
  border: 1px solid #e5eaf2;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.55;
`;

const DetailCollapse = styled(Collapse)`
  margin-top: 12px;
  background: #fff;
  border: 1px solid #e5eaf2;
  border-radius: 7px;

  .ant-collapse-item:last-child {
    border-bottom: 0;
  }

  .ant-collapse-header {
    align-items: center !important;
    padding: 10px 12px !important;
  }

  .ant-collapse-content-box {
    padding: 10px 12px 12px !important;
  }
`;

const ArtifactGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-top: 12px;

  @media (max-width: 720px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

const ArtifactItem = styled.div`
  min-width: 0;
  padding: 9px 10px;
  background: #f8fafc;
  border: 1px solid #e5eaf2;
  border-radius: 7px;
`;

const ArtifactLabel = styled.div`
  color: #64748b;
  font-size: 12px;
`;

const ArtifactValue = styled.div`
  margin-top: 2px;
  overflow: hidden;
  color: #111827;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const StageList = styled.div`
  display: grid;
  margin-top: 12px;
  border-top: 1px solid #eef1f5;
`;

const StageItem = styled.div`
  padding: 10px 0;
  background: transparent;
  border-bottom: 1px solid #eef1f5;

  &:last-child {
    border-bottom: 0;
  }
`;

const StageHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

const MutedText = styled.div`
  margin-top: 4px;
  color: #64748b;
  font-size: 12px;
  line-height: 1.55;
`;

const actionLabelMap: Record<string, string> = {
  save_to_knowledge: '保存知识库',
  save_as_view: '保存视图',
  promote_sql_pair: '沉淀问题与 SQL',
  link_existing_sql_pair: '关联已有问题与 SQL',
  pin_to_dashboard: '固定看板',
  generate_chart: '生成结果卡片',
  preview_sql: '重新预览',
  adjust_sql: '调整 SQL',
  adjust_chart: '调整结果卡片',
};

export const formatExecutionLatency = (value?: number) => {
  if (!value && value !== 0) return '-';
  if (value < 1000) return `${value} ms`;
  return `${(value / 1000).toFixed(1)} s`;
};

export const formatExecutionDateTime = (value?: string) => {
  if (!value) return '-';
  try {
    return new Date(value).toLocaleString();
  } catch {
    return String(value);
  }
};

export const executionStatusTag = (status?: string) => {
  const normalized = String(status || 'UNKNOWN').toUpperCase();
  const color =
    normalized === 'SUCCEEDED'
      ? 'green'
      : normalized === 'FAILED'
        ? 'red'
        : normalized === 'RUNNING'
          ? 'blue'
          : normalized === 'CANCELLED'
            ? 'orange'
            : 'default';
  const labelMap: Record<string, string> = {
    CREATED: '已创建',
    RUNNING: '运行中',
    SUCCEEDED: '成功',
    FAILED: '失败',
    CANCELLED: '已取消',
    UNKNOWN: '未知',
  };
  return <Tag color={color}>{labelMap[normalized] || normalized}</Tag>;
};

const stageStatusTag = (status?: string) => {
  const normalized = String(status || 'UNKNOWN').toUpperCase();
  const colorMap: Record<string, string> = {
    SUCCESS: 'green',
    SUCCEEDED: 'green',
    READY: 'blue',
    RUNNING: 'blue',
    RECOMMENDED: 'gold',
    FAILED: 'red',
    CANCELLED: 'orange',
    SKIPPED: 'default',
    PENDING: 'default',
    UNKNOWN: 'default',
  };
  const labelMap: Record<string, string> = {
    SUCCESS: '成功',
    SUCCEEDED: '完成',
    READY: '可执行',
    RUNNING: '运行中',
    RECOMMENDED: '建议',
    FAILED: '失败',
    CANCELLED: '已取消',
    SKIPPED: '跳过',
    PENDING: '等待',
    UNKNOWN: '未知',
  };
  return (
    <Tag color={colorMap[normalized] || 'default'}>
      {labelMap[normalized] || normalized}
    </Tag>
  );
};

const getToolGovernance = (tool: any) =>
  tool?.governance ||
  tool?.argumentsSummary?._governance ||
  tool?.result?.governance ||
  tool?.result?.data?.governance ||
  null;

const toolDisplayName = (tool: any) =>
  tool?.toolName || tool?.toolId || tool?.name || 'tool';

const safeDetailJson = (value: any) =>
  JSON.stringify(value || {}, null, 2).slice(0, 6000);

type Props = {
  message?: any;
  execution?: any;
  toolLogs?: any[];
  runtimeInspection?: any;
  fileCount?: number;
  className?: string;
  showRuntimeDetail?: boolean;
  showOutputArtifacts?: boolean;
};

export default function ResultExecutionAudit(props: Props) {
  const {
    message,
    execution: executionProp,
    toolLogs: toolLogsProp,
    runtimeInspection: runtimeInspectionProp,
    fileCount = 0,
    className,
    showRuntimeDetail = false,
    showOutputArtifacts = false,
  } = props;
  const execution = executionProp || message?.execution;
  const toolLogs = toolLogsProp || message?.toolLogs || [];
  const runtimeInspection =
    runtimeInspectionProp || getMessageRuntimeInspection(message);
  if (!hasExecutionAudit({ message, execution, toolLogs, runtimeInspection })) {
    return null;
  }

  const outputArtifacts = execution?.outputArtifacts || {};
  const stages = Array.isArray(outputArtifacts.stages)
    ? outputArtifacts.stages
    : [];
  const displayStages = normalizeExecutionStages(stages, execution?.latencyMs);
  const actionAudit = Array.isArray(outputArtifacts.actionAudit)
    ? outputArtifacts.actionAudit
    : [];
  const retrievedTables = Array.isArray(outputArtifacts.retrievedTables)
    ? outputArtifacts.retrievedTables
    : [];
  const runtimeStats = runtimeInspection?.stats || {};
  const runtimeActivity = runtimeInspection?.activity || {};
  const runtimeDiagnostics = runtimeInspection?.diagnostics || {};
  const errorMessage =
    execution?.error?.message ||
    (typeof execution?.error === 'string' ? execution.error : '');
  const failedToolCount = toolLogs.filter(
    (tool: any) => String(tool.status || '').toUpperCase() === 'FAILED',
  ).length;
  const artifactCount =
    fileCount ||
    outputArtifacts.artifactCount ||
    outputArtifacts.artifacts?.length ||
    0;
  const detailSteps = buildExecutionDetailSteps({
    stages: displayStages,
    toolLogs,
    executionLatencyMs: execution?.latencyMs,
    executionStatus: execution?.status || message?.artifacts?.status,
  });
  const visibleDetailSteps = detailSteps
    .filter(
      (step) =>
        step.isKeyStep !== false &&
        (step.kind === 'tool' ||
          step.error ||
          step.impact ||
          step.summary ||
          step.latencyMs !== null),
    )
    .slice(-10);
  const reasoningExecution = execution
    ? {
        ...execution,
        outputArtifacts: {
          ...(execution.outputArtifacts || {}),
          stages: displayStages,
        },
      }
    : execution;
  const reasoningTrace = buildAskPlusReasoningTrace({
    message,
    execution: reasoningExecution,
    toolLogs,
  });

  return (
    <ExecutionSummary className={className}>
      <ExecutionHeader>
        <ExecutionTitle>
          <Text strong>执行过程</Text>
          <Text type="secondary" className="text-xs">
            展示关键步骤和结果摘要；更详细的工具输入输出保留在展开详情和后台日志中。
          </Text>
        </ExecutionTitle>
        <Space size={[6, 6]} wrap>
          {executionStatusTag(execution?.status || message?.artifacts?.status)}
          {execution?.executorType && <Tag>{execution.executorType}</Tag>}
          {showRuntimeDetail && execution?.id && <Tag>执行 {execution.id}</Tag>}
          {showRuntimeDetail && execution?.traceId && (
            <Tag>Trace {execution.traceId}</Tag>
          )}
          {showRuntimeDetail &&
            runtimeInspection &&
            runtimeStatusTag(
              runtimeInspection.status || runtimeActivity.status,
            )}
        </Space>
      </ExecutionHeader>
      <ExecutionStats>
        <StatItem>
          开始
          <StatValue>{formatExecutionDateTime(execution?.startedAt)}</StatValue>
        </StatItem>
        <StatItem>
          耗时
          <StatValue>{formatExecutionLatency(execution?.latencyMs)}</StatValue>
        </StatItem>
        <StatItem>
          工具调用
          <StatValue>{toolLogs.length} 次</StatValue>
        </StatItem>
        <StatItem>
          产物
          <StatValue>{artifactCount} 个</StatValue>
        </StatItem>
        {failedToolCount > 0 && (
          <StatItem>
            失败工具
            <StatValue>{failedToolCount} 次</StatValue>
          </StatItem>
        )}
        {showRuntimeDetail && runtimeInspection && (
          <>
            <StatItem>
              CPU
              <StatValue>
                {formatRuntimePercent(runtimeStats.cpuPercent)}
              </StatValue>
            </StatItem>
            <StatItem>
              内存
              <StatValue>
                {formatRuntimePercent(runtimeStats.memoryPercent)}
              </StatValue>
            </StatItem>
            <StatItem>
              进程
              <StatValue>{runtimeStats.pidsCurrent ?? '-'}</StatValue>
            </StatItem>
            <StatItem>
              日志信号
              <StatValue>{runtimeDiagnostics.logSignalCount || 0}</StatValue>
            </StatItem>
          </>
        )}
      </ExecutionStats>
      {!showRuntimeDetail && (
        <QuietNote>
          默认只显示对判断结果有帮助的过程摘要；排障时可查看展开详情或后台日志。
        </QuietNote>
      )}
      {showOutputArtifacts && (
        <>
          <SectionLabel>输出摘要</SectionLabel>
          <ArtifactGrid>
            <ArtifactItem>
              <ArtifactLabel>回答</ArtifactLabel>
              <ArtifactValue>
                {outputArtifacts.answerStatus || '-'}
              </ArtifactValue>
            </ArtifactItem>
            <ArtifactItem>
              <ArtifactLabel>结果卡片</ArtifactLabel>
              <ArtifactValue>
                {outputArtifacts.chartType ||
                  outputArtifacts.chartStatus ||
                  '-'}
              </ArtifactValue>
            </ArtifactItem>
            <ArtifactItem>
              <ArtifactLabel>问题与 SQL</ArtifactLabel>
              <ArtifactValue>
                {outputArtifacts.sqlPersistence?.recommended ? '建议沉淀' : '-'}
              </ArtifactValue>
            </ArtifactItem>
            <ArtifactItem>
              <ArtifactLabel>使用数据</ArtifactLabel>
              <ArtifactValue>
                {retrievedTables.slice(0, 2).join('、') || '-'}
              </ArtifactValue>
            </ArtifactItem>
          </ArtifactGrid>
        </>
      )}
      {showOutputArtifacts && displayStages.length > 0 && (
        <>
          <SectionLabel>执行阶段</SectionLabel>
          <StageList>
            {displayStages.map((stage: any) => (
              <StageItem key={stage.key || stage.label}>
                <StageHeader>
                  <Space size={6} wrap>
                    <Text strong>
                      {humanizeExecutionText(stage.label || stage.key, 80)}
                    </Text>
                    {stageStatusTag(stage.status)}
                    {stage.queryId && <Tag>{stage.queryId}</Tag>}
                  </Space>
                  {stage.meta?.latencyMs !== undefined && (
                    <span className="gray-7 text-xs">
                      {formatExecutionLatency(stage.meta.latencyMs)}
                    </span>
                  )}
                </StageHeader>
                {stage.detail && (
                  <MutedText>{humanizeExecutionText(stage.detail)}</MutedText>
                )}
                {stage.error && (
                  <MutedText>
                    错误：{humanizeExecutionText(stage.error, 180)}
                  </MutedText>
                )}
                {stage.meta && (
                  <MutedText>
                    {[
                      stage.meta.rowCount !== undefined
                        ? `行数 ${stage.meta.rowCount}`
                        : '',
                      stage.meta.columnCount !== undefined
                        ? `列数 ${stage.meta.columnCount}`
                        : '',
                      stage.meta.chartType
                        ? `结果卡片 ${stage.meta.chartType}`
                        : '',
                      stage.meta.reason ? `原因 ${stage.meta.reason}` : '',
                      stage.meta.errorCode
                        ? `错误码 ${stage.meta.errorCode}`
                        : '',
                      stage.meta.errorService
                        ? `服务 ${stage.meta.errorService}`
                        : '',
                      stage.meta.httpStatus
                        ? `HTTP ${stage.meta.httpStatus}`
                        : '',
                      stage.meta.correlationId
                        ? `请求 ${stage.meta.correlationId}`
                        : '',
                      stage.meta.processTime
                        ? `服务耗时 ${stage.meta.processTime}`
                        : '',
                      stage.meta.latencyNote || '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </MutedText>
                )}
              </StageItem>
            ))}
          </StageList>
        </>
      )}
      {showOutputArtifacts && reasoningTrace.length > 0 && (
        <>
          <SectionLabel>处理思路</SectionLabel>
          <MutedText>
            展示系统整理后的问题理解、数据范围、工具路径和进度摘要。
          </MutedText>
          <DetailCollapse bordered={false} defaultActiveKey={['route']}>
            {reasoningTrace.map((step) => (
              <Collapse.Panel
                key={step.key}
                header={
                  <StageHeader>
                    <Space size={6} wrap>
                      <Text strong>{step.title}</Text>
                      {step.status && stageStatusTag(step.status)}
                    </Space>
                    {step.latencyMs !== undefined &&
                      step.latencyMs !== null && (
                        <span className="gray-7 text-xs">
                          {formatExecutionLatency(step.latencyMs)}
                        </span>
                      )}
                  </StageHeader>
                }
              >
                {step.summary && (
                  <MutedText>{humanizeExecutionText(step.summary)}</MutedText>
                )}
                {step.items?.length ? (
                  <StageList>
                    {step.items.map((item, index) => (
                      <StageItem key={`${step.key}-${index}`}>
                        <MutedText>{humanizeExecutionText(item)}</MutedText>
                      </StageItem>
                    ))}
                  </StageList>
                ) : null}
                {step.details && (
                  <CodeBlock>
                    {humanizeExecutionText(step.details, 1800)}
                  </CodeBlock>
                )}
              </Collapse.Panel>
            ))}
          </DetailCollapse>
        </>
      )}
      {showOutputArtifacts && visibleDetailSteps.length > 0 && (
        <>
          <SectionLabel>展开详情</SectionLabel>
          <MutedText>
            按时间或工具调用顺序展示关键步骤；完整原始日志请在后台查看。
          </MutedText>
          <DetailCollapse bordered={false} defaultActiveKey={[]}>
            {visibleDetailSteps.map((step) => (
              <Collapse.Panel
                key={step.key}
                header={
                  <StageHeader>
                    <Space size={6} wrap>
                      <Text strong>{step.title}</Text>
                      {stageStatusTag(step.status)}
                      <Tag>{step.kind === 'tool' ? '工具' : '阶段'}</Tag>
                      {step.sequence !== undefined && (
                        <Tag>第 {step.sequence} 步</Tag>
                      )}
                      {step.provider && <Tag>{step.provider}</Tag>}
                    </Space>
                    <Space size={6} wrap>
                      {step.startedAt && (
                        <span className="gray-7 text-xs">
                          {formatExecutionDateTime(step.startedAt)}
                        </span>
                      )}
                      {step.latencyMs !== undefined &&
                        step.latencyMs !== null && (
                          <span className="gray-7 text-xs">
                            {formatExecutionLatency(step.latencyMs)}
                          </span>
                        )}
                    </Space>
                  </StageHeader>
                }
              >
                {step.summary && (
                  <MutedText>{humanizeExecutionText(step.summary)}</MutedText>
                )}
                {step.timingNote && (
                  <MutedText>
                    {humanizeExecutionText(step.timingNote)}
                  </MutedText>
                )}
                {step.impact && (
                  <MutedText>{humanizeExecutionText(step.impact)}</MutedText>
                )}
                {(step.startedAt || step.finishedAt) && (
                  <MutedText>
                    {[
                      step.startedAt
                        ? `开始 ${formatExecutionDateTime(step.startedAt)}`
                        : '',
                      step.finishedAt
                        ? `结束 ${formatExecutionDateTime(step.finishedAt)}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </MutedText>
                )}
                {step.outputArtifactIds?.length ? (
                  <MutedText>
                    产物 {step.outputArtifactIds.slice(0, 6).join('，')}
                  </MutedText>
                ) : null}
                {step.input && Object.keys(step.input).length > 0 && (
                  <>
                    <MutedText>入参摘要</MutedText>
                    <CodeBlock>{safeDetailJson(step.input)}</CodeBlock>
                  </>
                )}
                {step.output && Object.keys(step.output).length > 0 && (
                  <>
                    <MutedText>输出摘要</MutedText>
                    <CodeBlock>{safeDetailJson(step.output)}</CodeBlock>
                  </>
                )}
                {step.error && (
                  <>
                    <MutedText>错误</MutedText>
                    <CodeBlock>{safeDetailJson(step.error)}</CodeBlock>
                  </>
                )}
              </Collapse.Panel>
            ))}
          </DetailCollapse>
        </>
      )}
      {showOutputArtifacts && actionAudit.length > 0 && (
        <>
          <SectionLabel>结果操作审计</SectionLabel>
          <StageList>
            {actionAudit.slice(-6).map((action: any, index: number) => (
              <StageItem key={`${action.action || 'action'}-${index}`}>
                <StageHeader>
                  <Space size={6} wrap>
                    <Text strong>
                      {actionLabelMap[action.action] ||
                        action.action ||
                        '结果操作'}
                    </Text>
                    {stageStatusTag(action.status)}
                    {action.resourceType && <Tag>{action.resourceType}</Tag>}
                    {action.resourceId && <Tag>{action.resourceId}</Tag>}
                  </Space>
                  {action.occurredAt && (
                    <span className="gray-7 text-xs">
                      {formatExecutionDateTime(action.occurredAt)}
                    </span>
                  )}
                </StageHeader>
                {(action.actorEmail || action.metadata?.error) && (
                  <MutedText>
                    {[
                      action.actorEmail ? `操作者 ${action.actorEmail}` : '',
                      action.metadata?.error
                        ? `错误 ${action.metadata.error}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </MutedText>
                )}
              </StageItem>
            ))}
          </StageList>
        </>
      )}
      {showOutputArtifacts &&
        toolLogs.length > 0 &&
        !visibleDetailSteps.length && (
          <>
            <SectionLabel>工具调用</SectionLabel>
            <StageList>
              {toolLogs.slice(-8).map((tool: any, index: number) => {
                const governance = getToolGovernance(tool);
                return (
                  <StageItem
                    key={tool.id || `${toolDisplayName(tool)}-${index}`}
                  >
                    <StageHeader>
                      <Space size={6} wrap>
                        <Text strong>{toolDisplayName(tool)}</Text>
                        {stageStatusTag(tool.status)}
                        {tool.providerId && <Tag>{tool.providerId}</Tag>}
                      </Space>
                      {tool.latencyMs !== undefined && (
                        <span className="gray-7 text-xs">
                          {formatExecutionLatency(tool.latencyMs)}
                        </span>
                      )}
                    </StageHeader>
                    <div className="mt-2">
                      {governance ? (
                        <Space size={[4, 4]} wrap>
                          <GovernanceTags
                            riskLevel={governance.riskLevel}
                            lifecycleStatus={governance.toolStatus}
                            requireConfirmation={
                              governance.requireConfirmation !== undefined
                                ? Boolean(governance.requireConfirmation)
                                : undefined
                            }
                          />
                          {(governance.providerName ||
                            governance.providerId ||
                            governance.providerStatus) && (
                            <Tag>
                              Provider{' '}
                              {governance.providerName ||
                                governance.providerId ||
                                '-'}
                              {governance.providerStatus
                                ? ` · ${governance.providerStatus}`
                                : ''}
                            </Tag>
                          )}
                          {governance.timeoutMs !== undefined && (
                            <Tag>
                              超时{' '}
                              {formatExecutionLatency(governance.timeoutMs)}
                            </Tag>
                          )}
                          {governance.maxArtifactSizeMb !== undefined && (
                            <Tag>产物 {governance.maxArtifactSizeMb} MB</Tag>
                          )}
                        </Space>
                      ) : (
                        <Tag>未记录治理快照</Tag>
                      )}
                    </div>
                    {(tool.error || tool.argumentsSummary?.sql) && (
                      <MutedText>
                        {[
                          tool.argumentsSummary?.sql ? '包含 SQL' : '',
                          tool.error?.message || tool.error
                            ? `错误 ${tool.error?.message || tool.error}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </MutedText>
                    )}
                  </StageItem>
                );
              })}
            </StageList>
          </>
        )}
      {showRuntimeDetail && runtimeActivity.latestMessage && (
        <RuntimeInlineNote>
          Runtime 最近日志：{runtimeActivity.latestMessage}
        </RuntimeInlineNote>
      )}
      {errorMessage && <CodeBlock>{errorMessage}</CodeBlock>}
      {showRuntimeDetail && (
        <ResultRuntimeSnapshot runtimeInspection={runtimeInspection} />
      )}
      {showOutputArtifacts && outputArtifacts.sqlGenerationReasoning && (
        <div className="mt-3">
          <Text strong>SQL 推理</Text>
          <CodeBlock>{outputArtifacts.sqlGenerationReasoning}</CodeBlock>
        </div>
      )}
    </ExecutionSummary>
  );
}
