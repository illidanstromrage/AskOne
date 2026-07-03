import { CSSProperties, ReactNode, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Layout,
  Button,
  Tag,
  Typography,
  Card,
  Collapse,
  Space,
  Table,
  Form,
  Input,
  Select,
  message,
  Switch,
  Alert,
  Spin,
  Empty,
} from 'antd';
import styled from 'styled-components';
import { Path, SETTINGS } from '@/utils/enum';
import { ROLE_OPTIONS } from '@/lib/roles';
import { FUNCTIONAL_MODULE_OPTIONS } from '@/lib/functionalModules';
import {
  DEFAULT_LLM_PROFILE_KEY,
  LLM_PROVIDER_PRESETS,
  getDefaultLlmValue,
  getLlmProviderPreset,
  inferLlmProvider,
} from '@/lib/llmProfiles';
import { makeIterable } from '@/utils/iteration';
import { buildRuntimeDetailStepRows } from '@/utils/runtimeStepLog';
import { copyTextToClipboard } from '@/utils/clipboard';
import { ModalAction } from '@/hooks/useModalAction';
import { clearAppContextCache } from '@/hooks/useAppContext';
import InfoCircleOutlined from '@ant-design/icons/InfoCircleOutlined';
import CheckCircleOutlined from '@ant-design/icons/CheckCircleOutlined';
import ExclamationCircleOutlined from '@ant-design/icons/ExclamationCircleOutlined';
import ReloadOutlined from '@ant-design/icons/ReloadOutlined';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import DeleteOutlined from '@ant-design/icons/DeleteOutlined';
import DataSourceSettings from './DataSourceSettings';
import ProjectSettings from './ProjectSettings';
import CapabilityCenterPanel from './CapabilityCenterPanel';
import ApiManagementPanel from './ApiManagementPanel';
import { getSettingMenu } from './utils';
import {
  GovernanceTags,
  getLifecycleMeta,
  getPolicyAcceptanceMeta,
  getProviderAcceptanceMeta,
  isActiveStatus,
  isHighRiskTool,
  riskLevelOptions,
  toolStatusOptions,
} from './governance';
import {
  useGetSettingsLazyQuery,
  GetSettingsQuery,
} from '@/apollo/client/graphql/settings.generated';

const { Sider, Content } = Layout;
const { Paragraph, Text, Title } = Typography;

const systemMenus = [
  SETTINGS.SYSTEM_OVERVIEW,
  SETTINGS.SYSTEM_RUNTIME,
  SETTINGS.SYSTEM_TOOLS,
  SETTINGS.SYSTEM_AUDIT,
  SETTINGS.AI_MODEL,
  SETTINGS.USERS,
  SETTINGS.PERMISSION,
  SETTINGS.APPEARANCE,
  SETTINGS.SYSTEM,
  SETTINGS.API,
];

const projectMenus = [
  SETTINGS.PROJECT_OVERVIEW,
  SETTINGS.CAPABILITY_CENTER,
  SETTINGS.DATA_SOURCE,
  SETTINGS.PROJECT,
  SETTINGS.PROJECT_BINDINGS,
  SETTINGS.PROJECT_MCPS,
  SETTINGS.PROJECT_TOOLS,
];

type Props = ModalAction<any, any> & {
  loading?: boolean;
};

type SettingsWorkspaceProps = {
  visible?: boolean;
  onClose?: () => void;
  className?: string;
  style?: CSSProperties;
};

const StyledModal = styled(Modal)`
  .ant-modal-content {
    overflow: hidden;
    border: 1px solid var(--portal-border);
    border-radius: 10px;
    box-shadow: 0 24px 70px rgba(0, 24, 66, 0.16);
  }

  .ant-modal-close-x {
    width: 52px;
    height: 52px;
    line-height: 52px;
  }
`;

const StyledSider = styled(Sider)`
  flex: 0 0 264px !important;
  width: 264px !important;
  min-width: 264px !important;
  max-width: 264px !important;
  background: linear-gradient(180deg, rgba(248, 252, 255, 0.96), #ffffff 42%),
    var(--askone-panel-bg);
  border-right: 1px solid var(--askone-border-subtle);
  box-shadow: 4px 0 18px rgba(15, 23, 42, 0.035);

  .ant-layout-sider-children {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  @media (max-width: 720px) {
    flex: 0 0 auto !important;
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
    height: auto !important;
    max-height: 288px;
    overflow: hidden;
    border-right: 0;
    border-bottom: 1px solid var(--askone-border-subtle);
    box-shadow: none;

    .ant-layout-sider-children {
      height: auto;
      max-height: 260px;
    }
  }
`;

const MenuButton = styled(Button)<{ $active: boolean }>`
  display: flex;
  align-items: flex-start;
  height: auto;
  padding: 7px 9px;
  margin-bottom: 4px;
  border-radius: 6px;
  text-align: left;
  font-size: 13px;
  line-height: 20px;
  color: ${(props) =>
    props.$active
      ? 'var(--askone-accent)'
      : 'var(--askone-text-secondary)'} !important;
  background: ${(props) =>
    props.$active
      ? 'linear-gradient(135deg, #edf4ff, #e8f6f4)'
      : 'transparent'};
  border: 1px solid ${(props) => (props.$active ? '#d7e5ff' : 'transparent')};
  box-shadow: none;

  ${(props) =>
    props.$active
      ? `
    box-shadow: inset 3px 0 0 var(--askone-accent);
  `
      : ''}

  .ant-typography,
  .ant-typography-secondary {
    color: inherit !important;
    font-size: 13px;
    line-height: 20px;
  }

  .ant-typography strong {
    font-weight: 600;
  }

  &:hover,
  &:focus {
    background: ${(props) => (props.$active ? '#edf4ff' : '#f8fafc')};
  }
`;

const ContentHeader = styled.div`
  padding: 12px 16px;
  border-bottom: 1px solid var(--askone-border-subtle);
  background: var(--askone-panel-bg);
  font-size: 13px;
  line-height: 1.55;

  h4.ant-typography {
    color: var(--askone-text-primary);
    font-size: 17px;
    font-weight: 700;
    line-height: 23px;
  }

  .ant-typography-secondary {
    color: var(--askone-text-muted);
    font-size: 13px;
    line-height: 20px;
  }

  @media (max-width: 720px) {
    padding: 10px 12px;

    .d-flex.justify-space-between {
      align-items: flex-start;
      flex-direction: column;
      gap: 10px;
    }
  }
`;

const SettingsWorkspaceLayout = styled(Layout)`
  color: var(--askone-text-primary);
  font-size: 13px;
  line-height: 1.6;
  letter-spacing: 0;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;

  @media (max-width: 720px) {
    flex-direction: column;
    min-height: 0;

    &.ant-layout-has-sider {
      flex-direction: column;
    }

    &.ant-layout-has-sider > .ant-layout-content {
      width: 100% !important;
      min-width: 0 !important;
    }

    .ant-layout-content {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
    }
  }

  .settings-content-scroll {
    overflow-y: auto;
    color: var(--askone-text-primary);
    font-size: 13px;
    line-height: 1.6;
  }

  .settings-sidebar-scroll {
    overflow-y: auto;
    padding: 10px;
  }

  @media (max-width: 720px) {
    .settings-sidebar-scroll {
      max-height: 216px;
      padding: 8px;
    }

    .settings-content-scroll {
      width: 100%;
      min-height: 0;
      min-width: 0;
    }

    .settings-content-scroll .p-6 {
      padding: 12px !important;
    }

    .settings-content-scroll .d-grid.grid-columns-2 {
      grid-template-columns: 1fr !important;
    }

    .settings-content-scroll .d-flex.justify-space-between {
      align-items: flex-start;
      flex-direction: column;
      gap: 12px;
    }

    .settings-content-scroll .ant-table-wrapper {
      overflow-x: auto;
    }
  }

  .settings-content-scroll .ant-space-vertical {
    gap: 12px !important;
  }

  .settings-content-scroll .ant-typography {
    color: var(--askone-text-primary);
    font-size: 13px;
    line-height: 1.6;
    letter-spacing: 0;
  }

  .settings-content-scroll .ant-typography-secondary,
  .settings-content-scroll .ant-typography.ant-typography-secondary,
  .settings-content-scroll .gray-6,
  .settings-content-scroll .gray-7 {
    color: var(--askone-text-muted) !important;
  }

  .settings-content-scroll h4.ant-typography {
    margin-top: 0 !important;
    margin-bottom: 5px !important;
    color: var(--askone-text-primary);
    font-size: 16px;
    font-weight: 700;
    line-height: 22px;
  }

  .settings-content-scroll h5.ant-typography,
  .settings-content-scroll .ant-card-head-title {
    color: var(--askone-text-primary);
    font-size: 14px;
    font-weight: 650;
    line-height: 20px;
  }

  .settings-content-scroll .ant-card,
  .settings-content-scroll .portal-panel {
    border-color: var(--askone-border-subtle);
    border-radius: var(--askone-radius-panel);
    box-shadow: none;
  }

  .settings-content-scroll .ant-card-head {
    min-height: 40px;
    padding: 0 12px;
    border-bottom-color: var(--askone-border-subtle);
  }

  .settings-content-scroll .portal-kicker {
    height: 22px;
    padding: 0 8px;
    border-radius: 6px;
    color: var(--askone-accent);
    background: var(--askone-accent-soft);
    font-size: 12px;
    font-weight: 650;
    line-height: 22px;
  }

  .settings-content-scroll .ant-table-small .ant-table-thead > tr > th,
  .settings-content-scroll .ant-table-small .ant-table-tbody > tr > td {
    padding: 8px 10px;
  }

  .settings-content-scroll .ant-table {
    color: var(--askone-text-primary);
    font-size: 13px;
    line-height: 1.55;
  }

  .settings-content-scroll .ant-table-thead > tr > th {
    color: var(--askone-text-secondary);
    font-size: 12px;
    font-weight: 650;
    line-height: 18px;
    background: #f8fafc;
  }

  .settings-content-scroll .ant-table-tbody > tr > td {
    font-size: 13px;
    line-height: 20px;
  }

  .settings-content-scroll .ant-card-small > .ant-card-body {
    padding: 12px 14px;
  }

  .settings-content-scroll .ant-form-item {
    margin-bottom: 14px;
  }

  .settings-content-scroll .ant-form-item-label > label,
  .settings-content-scroll .ant-checkbox-wrapper,
  .settings-content-scroll .ant-radio-wrapper {
    color: var(--askone-text-secondary);
    font-size: 13px;
    font-weight: 500;
    line-height: 20px;
  }

  .settings-content-scroll .ant-input,
  .settings-content-scroll .ant-input-number,
  .settings-content-scroll .ant-input-number-input,
  .settings-content-scroll .ant-select,
  .settings-content-scroll .ant-select-selection-item,
  .settings-content-scroll .ant-select-selection-placeholder,
  .settings-content-scroll .ant-select-selection-search-input,
  .settings-content-scroll .ant-picker-input > input,
  .settings-content-scroll .ant-form-item-extra {
    font-size: 13px;
    line-height: 20px;
  }

  .settings-content-scroll .ant-input,
  .settings-content-scroll .ant-input-number,
  .settings-content-scroll .ant-select-selector,
  .settings-content-scroll .ant-picker {
    border-color: var(--askone-border-subtle);
    border-radius: var(--askone-radius-control) !important;
  }

  .settings-content-scroll .ant-btn {
    font-size: 13px;
    font-weight: 600;
  }

  .settings-content-scroll .ant-btn-sm {
    height: 28px;
    padding-inline: 10px;
    font-size: 12px;
  }

  .settings-content-scroll .ant-tag {
    margin-inline-end: 6px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    line-height: 20px;
  }

  .settings-content-scroll
    .ant-collapse
    > .ant-collapse-item
    > .ant-collapse-header {
    padding: 10px 12px;
  }

  .settings-content-scroll .ant-collapse-header-text {
    color: var(--askone-text-primary);
    font-size: 13px;
    font-weight: 650;
    line-height: 20px;
  }

  .settings-content-scroll .ant-alert {
    border-radius: var(--askone-radius-panel);
  }

  .settings-content-scroll .ant-alert-message {
    color: var(--askone-text-primary);
    font-size: 13px;
    font-weight: 650;
    line-height: 20px;
  }

  .settings-content-scroll .ant-alert-description,
  .settings-content-scroll .ant-empty-description {
    color: var(--askone-text-muted);
    font-size: 12px;
    line-height: 1.6;
  }
`;

const PlaceholderCard = styled(Card)`
  border-radius: 8px;
  border-color: var(--askone-border-subtle);
  box-shadow: none;

  .ant-card-body {
    padding: 16px;
  }
`;

const MenuGroupTitle = styled.div`
  margin: 12px 8px 7px;
  color: var(--askone-text-muted);
  font-size: 12px;
  font-weight: 650;
  line-height: 18px;
`;

const OverviewGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 1320px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @media (max-width: 920px) {
    grid-template-columns: 1fr;
  }
`;

const AcceptanceGrid = styled.div`
  display: flex;
  flex-direction: column;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;
  overflow: hidden;
`;

const AcceptanceDetail = styled.pre`
  max-height: 160px;
  padding: 8px;
  margin-top: 8px;
  overflow: auto;
  color: var(--gray-8);
  white-space: pre-wrap;
  background: var(--gray-2);
  border: 1px solid var(--gray-3);
  border-radius: 6px;
`;

const RuntimeLogBlock = styled.pre`
  max-height: 360px;
  padding: 12px;
  overflow: auto;
  color: #102033;
  white-space: pre-wrap;
  background: #f6f8fb;
  border: 1px solid #d8dee9;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.55;
`;

const ValidationReportShell = styled.div`
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;
  overflow: hidden;
  background: #fff;
`;

const ValidationReportHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  background: #f7f9fc;
  border-bottom: 1px solid var(--askone-border-subtle);
`;

const ConfigHeaderMeta = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
`;

const SettingsPage = styled.div`
  padding: 12px 16px 18px;
`;

const SectionHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
`;

const MetricCard = styled.div`
  min-height: 82px;
  padding: 12px;
  background: #fff;
  border: 1px solid var(--askone-border-subtle);
  border-radius: 8px;
`;

const MetricLabel = styled.div`
  margin-bottom: 6px;
  color: var(--askone-text-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
`;

const MetricValue = styled.div`
  color: var(--askone-text-primary);
  font-size: 16px;
  font-weight: 700;
  line-height: 22px;
  word-break: break-word;
`;

const ProjectPermissionPanel = styled.div`
  padding: 12px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
`;

const ReadinessList = styled.div`
  border: 1px solid var(--portal-border);
  border-radius: 8px;
  overflow: hidden;
`;

const ReadinessRow = styled.div`
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  padding: 14px 16px;
  background: #fff;
  border-bottom: 1px solid #e7ebf1;

  &:last-child {
    border-bottom: 0;
  }
`;

const ReadinessIcon = styled.span<{ $ok?: boolean }>`
  color: ${(props) => (props.$ok ? '#107c10' : '#b7791f')};
  font-size: 18px;
`;

const ActionDock = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #e7ebf1;

  > .ant-collapse {
    flex-basis: 100%;
  }
`;

const OverviewPanel = ({
  title,
  tag,
  description,
  items,
  actions,
  loading,
  onRefresh,
}: {
  title: string;
  tag: string;
  description: string;
  items: { label: string; value: ReactNode; status?: string }[];
  actions?: ReactNode;
  loading?: boolean;
  onRefresh?: () => void;
}) => (
  <SettingsPage>
    <PlaceholderCard loading={loading}>
      <SectionHeader>
        <div>
          <Tag color="blue">{tag}</Tag>
          <Title level={4} className="mt-3 mb-2">
            {title}
          </Title>
          <Paragraph type="secondary" className="mb-0">
            {description}
          </Paragraph>
        </div>
        {onRefresh && (
          <Button icon={<ReloadOutlined />} onClick={onRefresh}>
            刷新
          </Button>
        )}
      </SectionHeader>
      {!loading && (
        <>
          <OverviewGrid>
            {items.slice(0, 5).map((item) => (
              <MetricCard key={item.label}>
                <MetricLabel>{item.label}</MetricLabel>
                <MetricValue>{item.value}</MetricValue>
                {item.status && <Tag className="mt-2">{item.status}</Tag>}
              </MetricCard>
            ))}
          </OverviewGrid>
          {items.length > 5 && (
            <div className="mt-5">
              <div className="d-flex justify-space-between align-center mb-3">
                <Text strong>就绪检查</Text>
                <Text type="secondary" className="text-xs">
                  关键项
                </Text>
              </div>
              <ReadinessList>
                {items.slice(5).map((item) => {
                  const isOk =
                    item.status === '正常' ||
                    item.status === '已沉淀' ||
                    item.status === '可试用' ||
                    item.status === '可追溯' ||
                    item.status === '项目内可见' ||
                    item.status === '执行正常' ||
                    item.status === '已接入' ||
                    item.status === '原生 Goose 可用' ||
                    item.status === '已挂载' ||
                    String(item.status || '').includes('回收');
                  return (
                    <ReadinessRow key={item.label}>
                      <ReadinessIcon $ok={isOk}>
                        {isOk ? (
                          <CheckCircleOutlined />
                        ) : (
                          <ExclamationCircleOutlined />
                        )}
                      </ReadinessIcon>
                      <div>
                        <Text strong>{item.label}</Text>
                        <div className="mt-1">
                          <Text type="secondary" className="text-sm">
                            {item.value}
                          </Text>
                        </div>
                      </div>
                      {item.status && (
                        <Tag color={isOk ? 'green' : 'orange'}>
                          {item.status}
                        </Tag>
                      )}
                    </ReadinessRow>
                  );
                })}
              </ReadinessList>
            </div>
          )}
        </>
      )}
      {!loading && actions && <ActionDock>{actions}</ActionDock>}
    </PlaceholderCard>
  </SettingsPage>
);

const getOkCount = (record: Record<string, any>) =>
  Object.values(record || {}).filter((item: any) => item?.ok).length;

const statusLabel = (ok: boolean) => (ok ? '正常' : '异常');

const projectReadinessStatusLabel = (status?: string) => {
  if (status === 'READY') return '可试用';
  if (status === 'READY_WITH_WARNINGS') return '有风险';
  if (status === 'BLOCKED') return '有阻断';
  return '待自检';
};

const projectReadinessCheckColor = (status?: string) => {
  if (status === 'PASS') return 'green';
  if (status === 'BLOCKED') return 'red';
  return 'orange';
};

const maskSecretRef = (value?: string) => {
  const text = String(value || '');
  if (!text) return '-';
  if (text.startsWith('env://')) return text;
  if (text.length <= 10) return '********';
  return `${text.slice(0, 4)}...${text.slice(-4)}`;
};

const isSensitiveConfigKey = (key: string) =>
  /(password|secret|token|authorization|accesskey|privatekey|apikey|api_key|secretref)/i.test(
    key,
  );

const maskSensitiveConfigValue = (value: any, key = ''): any => {
  if (value === null || value === undefined) return value;
  if (isSensitiveConfigKey(key)) return maskSecretRef(String(value));
  if (Array.isArray(value)) {
    return value.map((item) => maskSensitiveConfigValue(item));
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([itemKey, itemValue]) => [
        itemKey,
        maskSensitiveConfigValue(itemValue, itemKey),
      ]),
    );
  }
  return value;
};

const renderJson = (value: any) =>
  JSON.stringify(maskSensitiveConfigValue(value || {}), null, 2);

const AcceptanceChecks = ({ acceptance }: { acceptance: any }) => {
  const checks = acceptance?.checks || [];
  if (!checks.length) return null;
  const summary = acceptance.summary || {};
  const nextActions = acceptance.nextActions || [];

  const copyAcceptanceReport = async () => {
    if (await copyTextToClipboard(renderJson(acceptance))) {
      message.success('验收报告已复制');
      return;
    }
    message.error('复制失败，请手动选择复制');
  };

  return (
    <Collapse className="mt-4" ghost defaultActiveKey={[]}>
      <Collapse.Panel
        header={`查看问数验收流详情 · ${summary.passed || 0}/${summary.total || checks.length} 通过 · 等级 ${summary.grade || '-'}`}
        key="ask-acceptance"
      >
        <div className="d-flex justify-space-between align-center mb-3">
          <Space size={[6, 6]} wrap>
            <Tag color={summary.ready ? 'green' : 'orange'}>
              {summary.ready ? '可试用' : '待补齐'}
            </Tag>
            {acceptance.generatedAt && (
              <Tag>
                生成时间 {new Date(acceptance.generatedAt).toLocaleString()}
              </Tag>
            )}
          </Space>
          <Button size="small" onClick={copyAcceptanceReport}>
            复制报告
          </Button>
        </div>
        {!!nextActions.length && (
          <Alert
            className="mb-3"
            type="warning"
            showIcon
            message="下一步闭环动作"
            description={nextActions
              .map((item: any, index: number) => `${index + 1}. ${item.action}`)
              .join('\n')}
          />
        )}
        <AcceptanceGrid>
          {checks.map((check: any) => (
            <ReadinessRow key={check.label}>
              <ReadinessIcon $ok={check.status === 'PASS'}>
                {check.status === 'PASS' ? (
                  <CheckCircleOutlined />
                ) : (
                  <ExclamationCircleOutlined />
                )}
              </ReadinessIcon>
              <div>
                <Text strong>{check.label}</Text>
                <div className="mt-1">
                  <Text type="secondary" className="text-xs">
                    {check.detail}
                  </Text>
                </div>
                {check.status !== 'PASS' && (
                  <Alert
                    className="mt-3"
                    type="warning"
                    showIcon
                    message="下一步动作"
                    description={
                      check.label === '通用问数执行'
                        ? '先在 AskOne 完成一次通用问数。'
                        : check.label === '升级上下文'
                          ? '在通用问数结果页切换到“分析助手”。'
                          : check.label === '分析助手执行'
                            ? '进入分析助手后发送一次追问。'
                            : check.label === '工具与产物'
                              ? '要求分析助手生成文件或调用项目工具。'
                              : '刷新配置中心，确认执行记录和工具日志入库。'
                    }
                  />
                )}
                {check.data && Object.keys(check.data || {}).length > 0 && (
                  <AcceptanceDetail>{renderJson(check.data)}</AcceptanceDetail>
                )}
              </div>
              <Tag color={check.status === 'PASS' ? 'green' : 'orange'}>
                {check.status === 'PASS' ? '通过' : '待补齐'}
              </Tag>
            </ReadinessRow>
          ))}
        </AcceptanceGrid>
      </Collapse.Panel>
    </Collapse>
  );
};

const ProjectReadinessChecks = ({ readiness }: { readiness: any }) => {
  const checks = readiness?.checks || [];
  if (!checks.length) return null;
  const summary = readiness.summary || {};
  const nextActions = readiness.nextActions || [];

  const copyReadinessReport = async () => {
    if (await copyTextToClipboard(renderJson(readiness))) {
      message.success('项目上线自检报告已复制');
      return;
    }
    message.error('复制失败，请手动选择复制');
  };

  return (
    <Collapse className="mt-4" ghost defaultActiveKey={[]}>
      <Collapse.Panel
        header={`项目上线自检 · ${summary.passed || 0}/${summary.total || checks.length} 通过 · ${summary.blockers || 0} 个阻断 · 等级 ${summary.grade || '-'}`}
        key="project-readiness"
      >
        <div className="d-flex justify-space-between align-center mb-3">
          <Space size={[6, 6]} wrap>
            <Tag
              color={
                summary.status === 'READY'
                  ? 'green'
                  : summary.status === 'BLOCKED'
                    ? 'red'
                    : 'orange'
              }
            >
              {projectReadinessStatusLabel(summary.status)}
            </Tag>
            <Tag>评分 {summary.score ?? '-'}</Tag>
            {readiness.generatedAt && (
              <Tag>
                生成时间 {new Date(readiness.generatedAt).toLocaleString()}
              </Tag>
            )}
          </Space>
          <Button size="small" onClick={copyReadinessReport}>
            复制报告
          </Button>
        </div>
        {!!nextActions.length && (
          <Alert
            className="mb-3"
            type={summary.blockers ? 'error' : 'warning'}
            showIcon
            message={summary.blockers ? '上线阻断项' : '试点风险项'}
            description={nextActions
              .slice(0, 5)
              .map((item: any, index: number) => `${index + 1}. ${item.action}`)
              .join('\n')}
          />
        )}
        <ReadinessList>
          {checks.map((item: any) => {
            const ok = item.status === 'PASS';
            return (
              <ReadinessRow key={item.key || item.label}>
                <ReadinessIcon $ok={ok}>
                  {ok ? <CheckCircleOutlined /> : <ExclamationCircleOutlined />}
                </ReadinessIcon>
                <div>
                  <Text strong>{item.label}</Text>
                  <div className="mt-1">
                    <Text type="secondary" className="text-sm">
                      {item.detail}
                    </Text>
                  </div>
                </div>
                <Tag color={projectReadinessCheckColor(item.status)}>
                  {item.status === 'PASS'
                    ? '通过'
                    : item.status === 'BLOCKED'
                      ? '阻断'
                      : '风险'}
                </Tag>
              </ReadinessRow>
            );
          })}
        </ReadinessList>
      </Collapse.Panel>
    </Collapse>
  );
};

const SystemOverviewPanel = () => {
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<Record<string, any>>({});
  const [projects, setProjects] = useState<any[]>([]);
  const [llms, setLlms] = useState<any[]>([]);
  const [runtimes, setRuntimes] = useState<any[]>([]);
  const [runtimeManager, setRuntimeManager] = useState<any>({});
  const [runtimeLoading, setRuntimeLoading] = useState(false);
  const [executions, setExecutions] = useState<any>({ summary: {} });

  const load = () => {
    setLoading(true);
    setRuntimeLoading(true);
    const runtimeRequest = fetch('/api/ask-plus/runtimes')
      .then((response) => response.json())
      .then((runtimeResult) => {
        setRuntimes(runtimeResult.items || []);
        setRuntimeManager(runtimeResult.manager || {});
      })
      .catch((error) => {
        console.error(error);
      })
      .finally(() => setRuntimeLoading(false));

    return Promise.all([
      fetch('/api/config-center/status').then((response) => response.json()),
      fetch('/api/projects').then((response) => response.json()),
      fetch('/api/config-center/llms').then((response) => response.json()),
      fetch('/api/config-center/executions?scope=system&limit=50').then(
        (response) => response.json(),
      ),
    ])
      .then(([statusResult, projectResult, llmResult, executionResult]) => {
        setStatus(statusResult || {});
        setProjects(projectResult.items || []);
        setLlms(llmResult.items || []);
        setExecutions(executionResult || { summary: {} });
      })
      .catch((error) => {
        console.error(error);
        message.error(error.message || '系统总览加载失败');
      })
      .finally(() => setLoading(false))
      .then(() => runtimeRequest);
  };

  useEffect(() => {
    load();
  }, []);

  const serviceCount = Object.keys(status || {}).length;
  const okCount = getOkCount(status);
  const hasDefaultModel = llms.some(
    (item) => item.key === 'default_generation',
  );
  const runningRuntimeCount = runtimes.filter(
    (item) => item.state === 'running' || item.status === 'RUNNING',
  ).length;
  const executionSummary = executions.summary || {};
  const runtimePolicy = runtimeManager.policy || {};
  const runtimeModeLabel = runtimeManager.nativeModeEnabled
    ? '原生 Goose'
    : '未启用';
  const gooseVersion = runtimeManager.gooseVersion || 'unknown';

  return (
    <OverviewPanel
      tag="系统级"
      title="运行状态"
      description="平台服务、项目、大模型和分析助手状态。"
      loading={loading}
      onRefresh={load}
      items={[
        {
          label: '核心服务',
          value: `${okCount}/${serviceCount || 0} 正常`,
          status: statusLabel(serviceCount > 0 && okCount === serviceCount),
        },
        { label: '项目数量', value: projects.length },
        {
          label: '默认大模型',
          value:
            llms.find((item) => item.key === 'default_generation')?.value
              ?.model || '未配置',
          status: statusLabel(hasDefaultModel),
        },
        {
          label: '运行中容器',
          value: runtimeLoading ? '读取中' : runningRuntimeCount,
          status: runtimeLoading
            ? '同步中'
            : runtimes.length
              ? '已接入'
              : '无运行容器',
        },
        {
          label: 'Runtime 资源策略',
          value: runtimePolicy.runtimeMemoryBytes
            ? `${Math.round(
                runtimePolicy.runtimeMemoryBytes / 1024 / 1024,
              )}MB / ${runtimePolicy.runtimeNanoCpus / 1_000_000_000} CPU`
            : runtimeLoading
              ? '读取中'
              : '未暴露',
          status: runtimeLoading
            ? '同步中'
            : runtimePolicy.idleTimeoutMs
              ? `${Math.round(runtimePolicy.idleTimeoutMs / 60000)} 分钟回收`
              : runtimeManager.status || '未配置',
        },
        {
          label: 'Goose 运行模式',
          value: runtimeLoading
            ? '读取中'
            : runtimeManager.status || runtimeManager.runtimeMode
              ? `${runtimeModeLabel} · ${gooseVersion}`
              : 'Goose Manager 未配置',
          status: runtimeLoading
            ? '同步中'
            : runtimeManager.nativeGooseInstalled
              ? '原生 Goose 可用'
              : '待确认',
        },
        {
          label: 'Goose 会话存储',
          value: runtimeLoading
            ? '读取中'
            : runtimeManager.sessionStoragePath ||
              runtimeManager.runtimeImageError ||
              '未暴露',
          status: runtimeLoading
            ? '同步中'
            : runtimeManager.sessionStoragePath
              ? '已挂载'
              : '待确认',
        },
        {
          label: '最近执行成功率',
          value:
            executionSummary.successRate === null ||
            executionSummary.successRate === undefined
              ? '暂无执行'
              : `${executionSummary.successRate}%`,
          status: !executionSummary.total
            ? '暂无执行'
            : executionSummary.failed > 0
              ? `${executionSummary.failed} 次失败`
              : '执行正常',
        },
      ]}
    />
  );
};

const ProjectOverviewPanel = () => {
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<any[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<number | null>(null);
  const [datasources, setDatasources] = useState<any[]>([]);
  const [mcps, setMcps] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [sqlPairs, setSqlPairs] = useState<any[]>([]);
  const [sqlPairCandidates, setSqlPairCandidates] = useState<any[]>([]);
  const [instructions, setInstructions] = useState<any[]>([]);
  const [executions, setExecutions] = useState<any>({ summary: {} });
  const [knowledge, setKnowledge] = useState<any>({ summary: {} });
  const [acceptance, setAcceptance] = useState<any>({ summary: {} });
  const [projectReadiness, setProjectReadiness] = useState<any>({
    summary: {},
  });
  const [promotingCandidateId, setPromotingCandidateId] = useState('');

  const load = () => {
    setLoading(true);
    return Promise.all([
      fetch('/api/projects').then((response) => response.json()),
      fetch('/api/config-center/datasources').then((response) =>
        response.json(),
      ),
      fetch('/api/config-center/project-mcps').then((response) =>
        response.json(),
      ),
      fetch('/api/config-center/executions?scope=project&limit=20').then(
        (response) => response.json(),
      ),
      fetch('/api/config-center/project-knowledge').then((response) =>
        response.json(),
      ),
      fetch('/api/config-center/ask-acceptance').then((response) =>
        response.json(),
      ),
      fetch('/api/config-center/project-readiness').then((response) =>
        response.json(),
      ),
    ])
      .then(
        ([
          projectResult,
          datasourceResult,
          mcpResult,
          executionResult,
          knowledgeResult,
          acceptanceResult,
          projectReadinessResult,
        ]) => {
          setProjects(projectResult.items || []);
          setCurrentProjectId(projectResult.currentProjectId || null);
          setDatasources(datasourceResult.items || []);
          setMcps(mcpResult.items || []);
          setExecutions(executionResult || { summary: {} });
          setKnowledge(knowledgeResult || { summary: {} });
          setAcceptance(acceptanceResult || { summary: {} });
          setProjectReadiness(projectReadinessResult || { summary: {} });
          const groups = knowledgeResult.groups || [];
          setModels(
            groups.find((group: any) => group.key === 'data_models')?.items ||
              [],
          );
          setSqlPairs(
            groups.find((group: any) => group.key === 'sql_pairs')?.items || [],
          );
          setSqlPairCandidates(
            groups.find((group: any) => group.key === 'sql_pair_candidates')
              ?.items || [],
          );
          setInstructions(
            groups.find((group: any) => group.key === 'business_instructions')
              ?.items || [],
          );
        },
      )
      .catch((error) => {
        console.error(error);
        message.error(error.message || '项目总览加载失败');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const currentProject = projects.find(
    (project) => Number(project.id) === Number(currentProjectId),
  );
  const currentDatasource = datasources.find((item) => item.value?.isCurrent);
  const currentMcp = mcps.find(
    (item) => Number(item.projectId) === Number(currentProjectId),
  );
  const readyMcpCount = (currentMcp?.servers || []).filter(
    (server: any) => server.status === 'ready',
  ).length;
  const totalMcpCount = currentMcp?.servers?.length || 0;
  const executionSummary = executions.summary || {};
  const knowledgeSummary = knowledge.summary || {};
  const knowledgePermission = knowledge.permissions || {};
  const acceptanceSummary = acceptance.summary || {};
  const readinessSummary = projectReadiness.summary || {};
  const promoteSqlPairCandidate = async (candidate: any) => {
    setPromotingCandidateId(candidate.executionId || candidate.id);
    try {
      const response = await fetch(
        '/api/config-center/project-knowledge/promote-sql-pair',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            executionId: candidate.executionId || candidate.id,
          }),
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '确认沉淀失败');
      message.success(
        body.duplicated ? '已关联已有问题与 SQL' : '问题与 SQL 已沉淀',
      );
      await load();
    } catch (error: any) {
      message.error(error.message || '确认沉淀失败');
    } finally {
      setPromotingCandidateId('');
    }
  };

  return (
    <OverviewPanel
      tag="项目级"
      title="项目状态"
      description="当前项目的数据源、知识资产和问数上下文。"
      loading={loading}
      onRefresh={load}
      actions={
        <>
          <Space wrap>
            <Button type="primary" loading={loading} onClick={load}>
              重新自检
            </Button>
            <Button href={`${Path.Modeling}?readonly=1`}>查看数据模型</Button>
            <Button href={Path.KnowledgeQuestionSQLPairs}>
              查看问题与 SQL
            </Button>
            <Button href={Path.KnowledgeInstructions}>查看业务术语</Button>
          </Space>
          {sqlPairCandidates.length > 0 && (
            <Collapse className="mt-4" ghost defaultActiveKey={[]}>
              <Collapse.Panel
                header={`待沉淀问题与 SQL · ${sqlPairCandidates.length} 条`}
                key="sql-pair-candidates"
              >
                <Table
                  size="small"
                  rowKey={(row: any) => row.executionId || row.id}
                  dataSource={sqlPairCandidates}
                  pagination={{ pageSize: 5 }}
                  columns={[
                    {
                      title: '问题',
                      dataIndex: 'question',
                      ellipsis: true,
                    },
                    {
                      title: 'SQL',
                      dataIndex: 'sql',
                      ellipsis: true,
                    },
                    {
                      title: '来源',
                      width: 160,
                      render: (_, row: any) => (
                        <div className="text-sm">
                          <div>{row.reason || '-'}</div>
                          <div className="gray-6">
                            {row.threadResponseId
                              ? `response ${row.threadResponseId}`
                              : row.executionId}
                          </div>
                        </div>
                      ),
                    },
                    {
                      title: '操作',
                      width: 120,
                      render: (_, row: any) => (
                        <Button
                          size="small"
                          type="primary"
                          disabled={!knowledgePermission.canManageKnowledge}
                          loading={
                            promotingCandidateId === (row.executionId || row.id)
                          }
                          onClick={() => promoteSqlPairCandidate(row)}
                        >
                          确认沉淀
                        </Button>
                      ),
                    },
                  ]}
                />
              </Collapse.Panel>
            </Collapse>
          )}
          <ProjectReadinessChecks readiness={projectReadiness} />
          <AcceptanceChecks acceptance={acceptance} />
        </>
      }
      items={[
        {
          label: '项目上线自检',
          value: readinessSummary.total
            ? `${readinessSummary.grade || '-'} · ${
                readinessSummary.passed || 0
              }/${readinessSummary.total} 通过`
            : '待自检',
          status: projectReadinessStatusLabel(readinessSummary.status),
        },
        {
          label: '当前项目',
          value: currentProject
            ? `${currentProject.displayName} · ${currentProject.type}`
            : '未选择项目',
          status: statusLabel(Boolean(currentProject)),
        },
        {
          label: '项目数据源',
          value: currentDatasource?.value?.displayName || '未绑定',
          status: statusLabel(Boolean(currentDatasource)),
        },
        {
          label: '数据模型（知识库）',
          value: `${knowledgeSummary.dataModels || models.length} 个数据模型`,
          status: knowledgeSummary.dataModels ? '可问数' : '待建模',
        },
        {
          label: '问数知识',
          value: `${knowledgeSummary.sqlPairs || sqlPairs.length} 个问题与 SQL / ${
            knowledgeSummary.businessInstructions || instructions.length
          } 条业务术语`,
          status: knowledgeSummary.ready ? '已沉淀' : '待补充',
        },
        {
          label: '待沉淀候选',
          value: `${knowledgeSummary.sqlPairCandidates || 0} 条成功问数候选`,
          status: knowledgeSummary.sqlPairCandidates ? '待确认' : '暂无候选',
        },
        {
          label: '知识权限',
          value: knowledgePermission.canManageKnowledge
            ? '可维护知识库'
            : '仅可使用授权模型',
          status:
            knowledgePermission.modelAuthorizationMode === 'allowlist'
              ? `${knowledgePermission.visibleModelCount}/${knowledgePermission.totalModelCount} 可见`
              : '项目内可见',
        },
        {
          label: '项目大模型',
          value: currentProject?.llmProfile || 'default_generation',
        },
        {
          label: '项目 MCP',
          value: `${readyMcpCount}/${totalMcpCount || 0} 可用`,
          status: statusLabel(
            totalMcpCount > 0 && readyMcpCount === totalMcpCount,
          ),
        },
        {
          label: '最近问数执行',
          value: executionSummary.total
            ? `${executionSummary.succeeded}/${executionSummary.total} 成功`
            : '暂无执行记录',
          status: !executionSummary.total
            ? '暂无执行'
            : executionSummary.running > 0
              ? `${executionSummary.running} 个运行中`
              : executionSummary.failed > 0
                ? `${executionSummary.failed} 次失败`
                : '执行正常',
        },
        {
          label: '工具与产物',
          value: `${executionSummary.toolLogCount || 0} 次工具 / ${
            executionSummary.artifactCount || 0
          } 个产物`,
          status: executionSummary.artifactCount > 0 ? '可追溯' : '暂无产物',
        },
        {
          label: '问数验收流',
          value: acceptanceSummary.total
            ? `${acceptanceSummary.passed}/${acceptanceSummary.total} 通过`
            : '未开始',
          status: acceptanceSummary.ready ? '可试用' : '待补齐',
        },
      ]}
    />
  );
};

const formatBytes = (value?: number) => {
  const number = Number(value || 0);
  if (!number) return '-';
  if (number < 1024) return `${number} B`;
  if (number < 1024 * 1024) return `${(number / 1024).toFixed(1)} KB`;
  if (number < 1024 * 1024 * 1024) {
    return `${(number / 1024 / 1024).toFixed(1)} MB`;
  }
  return `${(number / 1024 / 1024 / 1024).toFixed(1)} GB`;
};

const formatDuration = (value?: number) => {
  const number = Number(value || 0);
  if (!number) return '-';
  if (number < 1000) return `${number} ms`;
  return `${(number / 1000).toFixed(1)} 秒`;
};

const runtimeActivityStatusColor = (status?: string) => {
  if (status === 'active') return 'green';
  if (status === 'warning') return 'orange';
  if (status === 'error') return 'red';
  if (status === 'exited') return 'default';
  return 'blue';
};

const runtimeLogLevelColor = (level?: string) => {
  if (level === 'error') return 'red';
  if (level === 'warning') return 'orange';
  if (level === 'success') return 'green';
  return 'blue';
};

const runtimeExecutionStatusColor = (status?: string) => {
  const normalized = String(status || '').toUpperCase();
  if (['SUCCEEDED', 'FINISHED', 'SUCCESS'].includes(normalized)) return 'green';
  if (['RUNNING', 'CREATED'].includes(normalized)) return 'blue';
  if (['FAILED', 'ERROR'].includes(normalized)) return 'red';
  if (['CANCELLED', 'STOPPED'].includes(normalized)) return 'default';
  return 'default';
};

const RuntimeClusterPanel = () => {
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [runtimes, setRuntimes] = useState<any[]>([]);
  const [runtimeEvents, setRuntimeEvents] = useState<any[]>([]);
  const [runtimeEventSummary, setRuntimeEventSummary] = useState<any>({});
  const [manager, setManager] = useState<any>({});
  const [detail, setDetail] = useState<any>(null);

  const load = () => {
    setLoading(true);
    return Promise.all([
      fetch('/api/ask-plus/runtimes').then((response) => response.json()),
      fetch('/api/ask-plus/runtime-events?scope=system&limit=50').then(
        (response) => response.json(),
      ),
    ])
      .then(([runtimeData, eventData]) => {
        if (runtimeData.error) throw new Error(runtimeData.error);
        if (eventData.error) throw new Error(eventData.error);
        setRuntimes(runtimeData.items || []);
        setManager(runtimeData.manager || {});
        setRuntimeEvents(eventData.items || []);
        setRuntimeEventSummary(eventData.summary || {});
      })
      .catch((error) => {
        message.error(error.message || '容器日志加载失败');
        setRuntimes([]);
        setRuntimeEvents([]);
        setRuntimeEventSummary({});
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const openDetail = async (row: any) => {
    setDetailLoading(true);
    try {
      const params = new URLSearchParams();
      if (row.id) params.set('containerId', row.id);
      if (!row.id && row.sessionId) params.set('sessionId', row.sessionId);
      if (!row.id && row.runtimeKey) params.set('runtimeKey', row.runtimeKey);
      if (row.runtimeManagerNodeKey) {
        params.set('nodeKey', row.runtimeManagerNodeKey);
      }
      params.set('tail', '240');
      const response = await fetch(`/api/ask-plus/runtimes?${params}`);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '读取容器日志失败');
      setDetail(body);
    } catch (error: any) {
      message.error(error.message || '读取容器日志失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const stopRuntime = async (row: any) => {
    if (!row.canManualStop) {
      message.warning('只有动态分析容器可以手工停止');
      return;
    }
    try {
      const params = new URLSearchParams();
      params.set('containerId', row.id);
      if (row.runtimeManagerNodeKey) {
        params.set('nodeKey', row.runtimeManagerNodeKey);
      }
      const response = await fetch(`/api/ask-plus/runtimes?${params}`, {
        method: 'DELETE',
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '停止 Runtime 失败');
      message.success('Runtime 已停止');
      await load();
    } catch (error: any) {
      message.error(error.message || '停止 Runtime 失败');
    }
  };

  const managerPolicy = manager.policy || {};
  const managerSecurityPosture = manager.securityPosture || {};
  const detailSummary = detail?.summary || {};
  const detailStats = detail?.stats || {};
  const detailInspect = detail?.inspect || {};
  const detailProcesses = detail?.processes || {};
  const detailDiagnostics = detail?.diagnostics || {};
  const detailSecurityPosture = detail?.securityPosture || {};
  const detailActivity = detail?.activity || {};
  const detailActivityEvents = detailActivity.logEvents || [];
  const detailActiveProcesses = detailActivity.processActivity?.active || [];
  const detailLogLevelCounts = detailActivity.logLevelCounts || {};
  const detailCorrelation = detail?.correlation || {};
  const detailCorrelationTotals = detailCorrelation.totals || {};
  const detailCorrelationSteps = detailCorrelation.steps || [];
  const detailCorrelationTimeline = detailCorrelation.timeline || [];
  const detailStepLogRows = buildRuntimeDetailStepRows({
    activity: detailActivity,
    correlation: detailCorrelation,
  });
  const detailWarnings = detailDiagnostics.warnings || [];

  return (
    <div className="p-6">
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <PlaceholderCard>
          <div className="d-flex justify-space-between align-center mb-4">
            <div>
              <Tag color="blue">容器日志</Tag>
              <Title level={4} className="mt-3 mb-2">
                容器日志中心
              </Title>
              <Paragraph type="secondary" className="mb-0">
                容器日志与动态容器控制。
              </Paragraph>
            </div>
            <Button icon={<ReloadOutlined />} onClick={load}>
              刷新
            </Button>
          </div>
          <OverviewGrid>
            <MetricCard>
              <MetricLabel>Goose Manager</MetricLabel>
              <MetricValue>{manager.status || '未配置'}</MetricValue>
              <Tag className="mt-2">
                节点 {manager.nodeCount || manager.nodes?.length || 0}
              </Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>Runtime 镜像</MetricLabel>
              <MetricValue>{manager.runtimeImage || '-'}</MetricValue>
              <Tag className="mt-2">{manager.gooseVersion || 'unknown'}</Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>运行中容器</MetricLabel>
              <MetricValue>
                {
                  runtimes.filter(
                    (item) =>
                      item.state === 'running' || item.status === 'RUNNING',
                  ).length
                }
              </MetricValue>
              <Tag className="mt-2">
                动态 {runtimes.filter((item) => item.isDynamic).length} / 总数{' '}
                {runtimes.length}
              </Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>资源默认值</MetricLabel>
              <MetricValue>
                {formatBytes(managerPolicy.runtimeMemoryBytes)} /{' '}
                {managerPolicy.runtimeNanoCpus
                  ? managerPolicy.runtimeNanoCpus / 1_000_000_000
                  : '-'}{' '}
                CPU
              </MetricValue>
              <Tag className="mt-2">
                Pids {managerPolicy.runtimePidsLimit || '-'}
              </Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>回收策略</MetricLabel>
              <MetricValue>
                {managerPolicy.idleTimeoutMs
                  ? `${Math.round(managerPolicy.idleTimeoutMs / 60000)} 分钟`
                  : '-'}
              </MetricValue>
              <Tag className="mt-2">
                预热池 {managerPolicy.warmPoolEnabled ? '开启' : '关闭'}
              </Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>平均启动</MetricLabel>
              <MetricValue>
                {formatDuration(runtimeEventSummary.avgInteractiveStartMs)}
              </MetricValue>
              <Tag className="mt-2">
                P95 {formatDuration(runtimeEventSummary.p95InteractiveStartMs)}
              </Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>预热复用</MetricLabel>
              <MetricValue>
                {runtimeEventSummary.prewarmedReuseRate ?? '-'}%
              </MetricValue>
              <Tag className="mt-2">
                慢启动 {runtimeEventSummary.slowInteractiveStartCount || 0} 次
              </Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>安全基线</MetricLabel>
              <MetricValue>
                {managerPolicy.runtimeReadOnlyRootfs
                  ? '只读根文件系统'
                  : '可写根文件系统'}
              </MetricValue>
              <Tag className="mt-2">
                {managerPolicy.runtimeNoNewPrivileges
                  ? '禁止提权'
                  : '未限制提权'}{' '}
                · CapDrop{' '}
                {(managerPolicy.runtimeCapDrop || []).join(',') || '-'}
              </Tag>
              <Tag
                color={
                  managerSecurityPosture.status === 'hardened'
                    ? 'green'
                    : managerSecurityPosture.status === 'warning'
                      ? 'orange'
                      : 'red'
                }
                className="mt-2"
              >
                {managerSecurityPosture.score ?? '-'} 分
              </Tag>
            </MetricCard>
          </OverviewGrid>
          {Array.isArray(manager.nodes) && manager.nodes.length > 0 && (
            <Space size={[8, 8]} wrap className="mt-4">
              {manager.nodes.map((node: any) => (
                <Tag
                  key={node.key || node.endpoint}
                  color={
                    node.status === 'ok'
                      ? 'green'
                      : node.status === 'error'
                        ? 'red'
                        : 'orange'
                  }
                >
                  {node.label || node.key || node.endpoint} ·{' '}
                  {node.status || 'unknown'}
                  {node.runtimeImage ? ` · ${node.runtimeImage}` : ''}
                </Tag>
              ))}
            </Space>
          )}
        </PlaceholderCard>

        <PlaceholderCard>
          <Table
            loading={loading}
            rowKey={(row: any) => row.runtimeKey || row.id}
            dataSource={runtimes}
            pagination={{ pageSize: 8 }}
            columns={[
              {
                title: '容器',
                render: (_, row: any) => (
                  <div>
                    <Text strong>{row.name || row.runtimeKey}</Text>
                    <div className="gray-6 text-sm">
                      {row.image || row.runtimeKey || row.id}
                    </div>
                    <Tag className="mt-1">
                      {row.kindLabel || row.kind || '容器'}
                    </Tag>
                    {row.sessionTitle && (
                      <div className="gray-6 text-sm">{row.sessionTitle}</div>
                    )}
                  </div>
                ),
              },
              {
                title: '归属',
                render: (_, row: any) => (
                  <div>
                    <Text>
                      {row.isDynamic
                        ? `项目 ${row.projectId || '-'}`
                        : row.composeService || row.kindLabel || '-'}
                    </Text>
                    <div className="gray-6 text-sm">
                      {row.isDynamic
                        ? row.userEmail || row.userId
                        : row.composeProject || row.id?.slice(0, 12)}
                    </div>
                  </div>
                ),
              },
              {
                title: '运行节点',
                width: 150,
                render: (_, row: any) => (
                  <div>
                    <Tag>{row.runtimeManagerNodeLabel || '-'}</Tag>
                    <div className="gray-6 text-sm">
                      {row.runtimeManagerNodeKey || '-'}
                    </div>
                  </div>
                ),
              },
              {
                title: '状态',
                width: 140,
                render: (_, row: any) => (
                  <Space direction="vertical" size={4}>
                    <Tag color={row.state === 'running' ? 'green' : 'default'}>
                      {row.state || row.status || '-'}
                    </Tag>
                    {row.warmPool?.prewarmed && <Tag color="blue">已预热</Tag>}
                  </Space>
                ),
              },
              {
                title: '日志线索',
                render: (_, row: any) => {
                  if (!row.isDynamic) {
                    return (
                      <Text type="secondary">
                        {row.composeService || row.status || '点击查看核心日志'}
                      </Text>
                    );
                  }
                  const summary = row.executionSummary || {};
                  const latestStep = summary.latestStep || {};
                  const totals = summary.totals || {};
                  const latestText =
                    latestStep.question || latestStep.answer || '';
                  if (!latestStep.status && !totals.executionCount) {
                    return <Text type="secondary">暂无执行记录</Text>;
                  }
                  return (
                    <div className="text-sm">
                      <Space size={[4, 4]} wrap>
                        <Tag
                          color={runtimeExecutionStatusColor(latestStep.status)}
                        >
                          {latestStep.status || 'UNKNOWN'}
                        </Tag>
                        {totals.runningExecutionCount > 0 && (
                          <Tag color="blue">
                            运行中 {totals.runningExecutionCount}
                          </Tag>
                        )}
                        {totals.failedExecutionCount > 0 && (
                          <Tag color="red">
                            失败 {totals.failedExecutionCount}
                          </Tag>
                        )}
                      </Space>
                      {latestText && (
                        <div
                          className="gray-8 mt-1"
                          style={{ maxWidth: 320, wordBreak: 'break-word' }}
                        >
                          {latestText}
                        </div>
                      )}
                      <div className="gray-6 mt-1">
                        执行 {totals.executionCount || 0} · 工具{' '}
                        {totals.toolCallCount || 0} · 产物{' '}
                        {totals.artifactCount || 0}
                      </div>
                    </div>
                  );
                },
              },
              {
                title: '启动指标',
                render: (_, row: any) => {
                  const metrics = row.warmPool?.startupMetrics;
                  return metrics ? (
                    <div className="text-sm">
                      <div>总耗时：{metrics.totalMs || 0} ms</div>
                      <div className="gray-6">
                        创建 {metrics.createMs || 0} / 健康检查{' '}
                        {metrics.healthMs || 0} ms
                      </div>
                    </div>
                  ) : (
                    <Text type="secondary">暂无</Text>
                  );
                },
              },
              {
                title: '空闲回收',
                render: (_, row: any) => (
                  <div className="text-sm">
                    <div>
                      剩余{' '}
                      {row.idleRemainingMs === null ||
                      row.idleRemainingMs === undefined
                        ? '-'
                        : `${Math.max(0, Math.round(row.idleRemainingMs / 1000))} 秒`}
                    </div>
                    <div className="gray-6">{row.idleExpiresAt || '-'}</div>
                  </div>
                ),
              },
              {
                title: '操作',
                width: 150,
                render: (_, row: any) => (
                  <Space>
                    <Button size="small" onClick={() => openDetail(row)}>
                      日志
                    </Button>
                    {row.canManualStop && (
                      <Button
                        size="small"
                        danger
                        onClick={() => stopRuntime(row)}
                      >
                        停止
                      </Button>
                    )}
                  </Space>
                ),
              },
            ]}
          />
        </PlaceholderCard>

        <PlaceholderCard>
          <div className="d-flex justify-space-between align-center mb-3">
            <div>
              <Title level={4} className="mb-1">
                启动效率
              </Title>
              <Paragraph type="secondary" className="mb-0">
                跟踪预热、复用和交互启动耗时，定位慢启动阶段。
              </Paragraph>
            </div>
            <Space>
              <Tag>预热 {runtimeEventSummary.prewarmCount || 0}</Tag>
              <Tag>
                交互启动 {runtimeEventSummary.interactiveStartCount || 0}
              </Tag>
            </Space>
          </div>
          <Table
            loading={loading}
            rowKey={(row: any) => row.id}
            dataSource={runtimeEvents}
            pagination={{ pageSize: 8 }}
            columns={[
              {
                title: '时间',
                width: 180,
                render: (_, row: any) => row.created_at || row.createdAt || '-',
              },
              {
                title: '类型',
                width: 140,
                render: (_, row: any) => (
                  <Tag color={row.event_type === 'prewarm' ? 'blue' : 'green'}>
                    {row.event_type || '-'}
                  </Tag>
                ),
              },
              {
                title: '耗时',
                width: 120,
                render: (_, row: any) => formatDuration(row.total_ms),
              },
              {
                title: '结果',
                width: 180,
                render: (_, row: any) => (
                  <Space size={[4, 4]} wrap>
                    {row.created && <Tag color="blue">新建</Tag>}
                    {row.reused && <Tag color="green">复用</Tag>}
                    {row.was_prewarmed && <Tag color="cyan">预热命中</Tag>}
                  </Space>
                ),
              },
              {
                title: '阶段耗时',
                render: (_, row: any) => {
                  const metrics = row.metrics || {};
                  return (
                    <div className="text-sm">
                      <div>
                        查找 {formatDuration(metrics.findExistingMs)} / 创建{' '}
                        {formatDuration(metrics.createMs)} / 启动{' '}
                        {formatDuration(metrics.startMs)}
                      </div>
                      <div className="gray-6">
                        健康检查 {formatDuration(metrics.healthMs)} / 锁等待{' '}
                        {formatDuration(metrics.lockWaitMs)}
                      </div>
                    </div>
                  );
                },
              },
            ]}
          />
        </PlaceholderCard>
      </Space>

      <Modal
        width={920}
        visible={Boolean(detail)}
        title="容器日志"
        footer={null}
        onCancel={() => setDetail(null)}
      >
        {detailLoading ? (
          <div className="d-flex justify-center p-6">
            <Spin />
          </div>
        ) : (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <PlaceholderCard>
              <div className="d-flex justify-space-between align-center mb-3">
                <div>
                  <Title level={5} className="mb-1">
                    核心日志
                  </Title>
                  <Text type="secondary">
                    {detailSummary.name || detailSummary.id || '-'}
                  </Text>
                </div>
                <Space>
                  <Tag>
                    {detailSummary.kindLabel || detailSummary.kind || '容器'}
                  </Tag>
                  {detailSummary.runtimeManagerNodeKey && (
                    <Tag>
                      {detailSummary.runtimeManagerNodeLabel ||
                        detailSummary.runtimeManagerNodeKey}
                    </Tag>
                  )}
                </Space>
              </div>
              <RuntimeLogBlock>{detail?.logs || '暂无日志'}</RuntimeLogBlock>
            </PlaceholderCard>
            <OverviewGrid>
              <MetricCard>
                <MetricLabel>CPU</MetricLabel>
                <MetricValue>{detailStats.cpuPercent ?? '-'}%</MetricValue>
              </MetricCard>
              <MetricCard>
                <MetricLabel>内存</MetricLabel>
                <MetricValue>
                  {formatBytes(detailStats.memoryUsage)} /{' '}
                  {formatBytes(detailStats.memoryLimit)}
                </MetricValue>
                <Tag className="mt-2">{detailStats.memoryPercent ?? '-'}%</Tag>
              </MetricCard>
              <MetricCard>
                <MetricLabel>Pids</MetricLabel>
                <MetricValue>{detailStats.pidsCurrent ?? '-'}</MetricValue>
              </MetricCard>
              <MetricCard>
                <MetricLabel>进程快照</MetricLabel>
                <MetricValue>{detailProcesses.count ?? '-'}</MetricValue>
                <Tag className="mt-2">
                  {detailDiagnostics.status || 'unknown'}
                </Tag>
              </MetricCard>
              <MetricCard>
                <MetricLabel>网络</MetricLabel>
                <MetricValue>
                  {formatBytes(detailStats.networkRxBytes)} /{' '}
                  {formatBytes(detailStats.networkTxBytes)}
                </MetricValue>
              </MetricCard>
              <MetricCard>
                <MetricLabel>状态</MetricLabel>
                <MetricValue>
                  {detailInspect.status || detailSummary.state}
                </MetricValue>
                <Tag className="mt-2">
                  {detailInspect.oomKilled ? 'OOMKilled' : '正常退出检查'}
                </Tag>
              </MetricCard>
              <MetricCard>
                <MetricLabel>安全评分</MetricLabel>
                <MetricValue>{detailSecurityPosture.score ?? '-'}%</MetricValue>
                <Tag
                  color={
                    detailSecurityPosture.status === 'hardened'
                      ? 'green'
                      : detailSecurityPosture.status === 'warning'
                        ? 'orange'
                        : 'red'
                  }
                  className="mt-2"
                >
                  {detailSecurityPosture.passed || 0}/
                  {detailSecurityPosture.total || 0}
                </Tag>
              </MetricCard>
              <MetricCard>
                <MetricLabel>执行态势</MetricLabel>
                <MetricValue>{detailActivity.status || '-'}</MetricValue>
                <Space size={[4, 4]} wrap className="mt-2">
                  <Tag
                    color={runtimeActivityStatusColor(detailActivity.status)}
                  >
                    {detailActivity.status || 'unknown'}
                  </Tag>
                  <Tag>错误 {detailLogLevelCounts.error || 0}</Tag>
                  <Tag>告警 {detailLogLevelCounts.warning || 0}</Tag>
                </Space>
              </MetricCard>
              <MetricCard>
                <MetricLabel>分析链路</MetricLabel>
                <MetricValue>
                  {detailCorrelationTotals.executionCount || 0} 次执行
                </MetricValue>
                <Space size={[4, 4]} wrap className="mt-2">
                  <Tag>工具 {detailCorrelationTotals.toolCallCount || 0}</Tag>
                  <Tag>产物 {detailCorrelationTotals.artifactCount || 0}</Tag>
                  {detailCorrelationTotals.failedToolCallCount > 0 && (
                    <Tag color="red">
                      失败工具 {detailCorrelationTotals.failedToolCallCount}
                    </Tag>
                  )}
                </Space>
              </MetricCard>
            </OverviewGrid>
            {detailActivity.latestMessage && (
              <Alert
                type={
                  detailActivity.status === 'error'
                    ? 'error'
                    : detailActivity.status === 'warning'
                      ? 'warning'
                      : 'info'
                }
                showIcon
                message="最近执行日志"
                description={detailActivity.latestMessage}
              />
            )}
            {detailWarnings.length > 0 && (
              <Alert
                type={
                  detailDiagnostics.status === 'error' ? 'error' : 'warning'
                }
                showIcon
                message="Runtime 诊断"
                description={
                  <Space direction="vertical" size={4}>
                    {detailWarnings.map((warning: any, index: number) => (
                      <Text key={`${warning.message}-${index}`}>
                        {warning.message}
                      </Text>
                    ))}
                  </Space>
                }
              />
            )}
            <Collapse defaultActiveKey={['activity']}>
              <Collapse.Panel header="详细步骤日志" key="step-log">
                <Table
                  size="small"
                  rowKey={(row: any) => row.key}
                  dataSource={detailStepLogRows}
                  pagination={{ pageSize: 10 }}
                  columns={[
                    {
                      title: '时间',
                      width: 190,
                      render: (_, row: any) => row.at || '-',
                    },
                    {
                      title: '来源',
                      width: 150,
                      render: (_, row: any) => (
                        <Space size={[4, 4]} wrap>
                          <Tag>
                            {row.type === 'container_log'
                              ? '容器日志'
                              : row.type === 'ask_plus_timeline'
                                ? 'Ask+ 链路'
                                : '进程'}
                          </Tag>
                          <Tag>{row.status || '-'}</Tag>
                        </Space>
                      ),
                    },
                    {
                      title: '步骤',
                      width: 180,
                      dataIndex: 'label',
                      ellipsis: true,
                    },
                    {
                      title: '详情',
                      render: (_, row: any) => (
                        <Text style={{ wordBreak: 'break-word' }}>
                          {row.message || '-'}
                        </Text>
                      ),
                    },
                  ]}
                  locale={{ emptyText: '暂无详细步骤日志' }}
                />
              </Collapse.Panel>
              <Collapse.Panel header="执行时间线" key="activity">
                {detailActivityEvents.length ? (
                  <Space
                    direction="vertical"
                    size={8}
                    style={{ width: '100%' }}
                  >
                    {detailActivityEvents.map((event: any) => (
                      <div
                        key={event.id}
                        className="rounded border border-gray-4 bg-gray-1 p-3"
                      >
                        <div className="d-flex justify-space-between align-center mb-2">
                          <Space size={6} wrap>
                            <Tag color={runtimeLogLevelColor(event.level)}>
                              {event.level || 'info'}
                            </Tag>
                            <Tag>{event.source || 'runtime'}</Tag>
                          </Space>
                          <Text type="secondary" className="text-xs">
                            {event.timestamp || '-'}
                          </Text>
                        </div>
                        <Paragraph
                          className="mb-0"
                          style={{ wordBreak: 'break-word' }}
                        >
                          {event.message}
                        </Paragraph>
                      </div>
                    ))}
                  </Space>
                ) : (
                  <Empty description="暂无执行时间线" />
                )}
              </Collapse.Panel>
              <Collapse.Panel header="容器进程" key="processes">
                <Table
                  size="small"
                  rowKey={(row: any, index) =>
                    `${row.pid || row.command || 'process'}-${index}`
                  }
                  dataSource={detailProcesses.items || []}
                  pagination={{ pageSize: 8 }}
                  columns={[
                    {
                      title: 'PID',
                      width: 90,
                      dataIndex: 'pid',
                    },
                    {
                      title: 'CPU',
                      width: 90,
                      render: (_, row: any) => row.cpu || '-',
                    },
                    {
                      title: 'MEM',
                      width: 90,
                      render: (_, row: any) => row.memory || '-',
                    },
                    {
                      title: 'TIME',
                      width: 120,
                      dataIndex: 'time',
                    },
                    {
                      title: '命令',
                      ellipsis: true,
                      render: (_, row: any) =>
                        row.command || row.cmd || row.args || '-',
                    },
                  ]}
                />
                {detailActiveProcesses.length > 0 && (
                  <Alert
                    className="mt-3"
                    type="info"
                    showIcon
                    message="活跃执行进程"
                    description={
                      <Space direction="vertical" size={4}>
                        {detailActiveProcesses.map((process: any) => (
                          <Text
                            key={`${process.pid}-${process.command}`}
                            className="text-sm"
                          >
                            [{process.kind}] {process.command}
                          </Text>
                        ))}
                      </Space>
                    }
                  />
                )}
              </Collapse.Panel>
              <Collapse.Panel header="关联 Ask+ 步骤" key="correlation">
                <Table
                  size="small"
                  rowKey={(row: any) => row.executionId || row.messageId}
                  dataSource={detailCorrelationSteps}
                  pagination={{ pageSize: 8 }}
                  columns={[
                    {
                      title: '状态',
                      width: 120,
                      render: (_, row: any) => (
                        <Tag
                          color={
                            row.error
                              ? 'red'
                              : row.status === 'SUCCEEDED' ||
                                  row.status === 'FINISHED'
                                ? 'green'
                                : row.status === 'RUNNING'
                                  ? 'blue'
                                  : 'default'
                          }
                        >
                          {row.status || '-'}
                        </Tag>
                      ),
                    },
                    {
                      title: '问题 / 回答',
                      render: (_, row: any) => (
                        <div>
                          <Text>{row.question || row.answer || '-'}</Text>
                          {row.error && (
                            <Text type="danger" className="d-block text-xs">
                              {row.error}
                            </Text>
                          )}
                        </div>
                      ),
                    },
                    {
                      title: '工具 / 产物',
                      width: 120,
                      render: (_, row: any) =>
                        `${row.toolCallCount || 0} / ${row.artifactCount || 0}`,
                    },
                    {
                      title: '耗时',
                      width: 110,
                      render: (_, row: any) =>
                        row.latencyMs ? `${row.latencyMs} ms` : '-',
                    },
                  ]}
                />
              </Collapse.Panel>
              <Collapse.Panel header="链路时间线" key="correlation-timeline">
                {detailCorrelationTimeline.length ? (
                  <Space
                    direction="vertical"
                    size={8}
                    style={{ width: '100%' }}
                  >
                    {detailCorrelationTimeline.map((event: any) => (
                      <div
                        key={`${event.type}-${event.at}-${event.label}`}
                        className="rounded border border-gray-4 bg-gray-1 p-3"
                      >
                        <div className="d-flex justify-space-between align-center mb-2">
                          <Space size={6} wrap>
                            <Tag>{event.type}</Tag>
                            <Tag>{event.status}</Tag>
                            <Text strong>{event.label}</Text>
                          </Space>
                          <Text type="secondary" className="text-xs">
                            {event.at || '-'}
                          </Text>
                        </div>
                        <Paragraph
                          className="mb-0"
                          style={{ wordBreak: 'break-word' }}
                        >
                          {event.message}
                        </Paragraph>
                      </div>
                    ))}
                  </Space>
                ) : (
                  <Empty description="暂无链路时间线" />
                )}
              </Collapse.Panel>
              <Collapse.Panel header="安全基线" key="security">
                <Table
                  size="small"
                  rowKey={(row: any) => row.key}
                  dataSource={detailSecurityPosture.checks || []}
                  pagination={false}
                  columns={[
                    {
                      title: '检查项',
                      dataIndex: 'label',
                    },
                    {
                      title: '状态',
                      width: 100,
                      render: (_, row: any) => (
                        <Tag color={row.ok ? 'green' : 'red'}>
                          {row.ok ? '通过' : '待加固'}
                        </Tag>
                      ),
                    },
                    {
                      title: '详情',
                      dataIndex: 'detail',
                    },
                  ]}
                />
              </Collapse.Panel>
              <Collapse.Panel header="容器元数据" key="inspect">
                <RuntimeLogBlock>
                  {JSON.stringify(
                    {
                      summary: detailSummary,
                      session: detail?.session,
                      inspect: detailInspect,
                      stats: detailStats,
                      processes: detailProcesses,
                      activity: detailActivity,
                      correlation: detailCorrelation,
                      diagnostics: detailDiagnostics,
                      securityPosture: detailSecurityPosture,
                    },
                    null,
                    2,
                  )}
                </RuntimeLogBlock>
              </Collapse.Panel>
            </Collapse>
          </Space>
        )}
      </Modal>
    </div>
  );
};

const RuntimeToolsPanel = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [tools, setTools] = useState<any[]>([]);
  const [adapters, setAdapters] = useState<any[]>([]);

  const load = () => {
    setLoading(true);
    return fetch('/api/config-center/runtime-tools')
      .then((response) => response.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setTools(data.items || []);
        setAdapters(data.adapters || []);
      })
      .catch((error) => {
        message.error(error.message || '工具注册表加载失败');
        setTools([]);
        setAdapters([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const updateTool = (toolIndex: number, patch: Record<string, any>) => {
    setTools((previous) =>
      previous.map((tool, index) =>
        index === toolIndex ? { ...tool, ...patch } : tool,
      ),
    );
  };

  const updateProvider = (
    toolIndex: number,
    providerIndex: number,
    patch: Record<string, any>,
  ) => {
    setTools((previous) =>
      previous.map((tool, index) => {
        if (index !== toolIndex) return tool;
        return {
          ...tool,
          providers: (tool.providers || []).map(
            (provider: any, itemIndex: number) =>
              itemIndex === providerIndex
                ? { ...provider, ...patch }
                : provider,
          ),
        };
      }),
    );
  };

  const addTool = () => {
    setEditing(true);
    setTools((previous) => [
      ...previous,
      {
        toolId: 'custom.tool',
        displayName: '自定义工具',
        category: 'custom',
        riskLevel: 'L2',
        defaultEnabled: false,
        status: 'CANDIDATE',
        providers: [],
      },
    ]);
  };

  const addProvider = (toolIndex: number) => {
    setTools((previous) =>
      previous.map((tool, index) => {
        if (index !== toolIndex) return tool;
        const provider = {
          id: `${tool.toolId}:provider:0.1.0`,
          toolId: tool.toolId,
          toolApiVersion: '1.0.0',
          provider: 'provider',
          providerVersion: '0.1.0',
          sourceType: 'workspace',
          sourceRef: '',
          sourceRevision: 'workspace',
          runtimeProfile: 'askone',
          runtimeImage: '',
          runtimeImageVersion: 'workspace',
          adapter: '',
          validationSuite: `${tool.toolId}.v1`,
          status: 'CANDIDATE',
        };
        return {
          ...tool,
          providers: [...(tool.providers || []), provider],
        };
      }),
    );
  };

  const removeTool = (toolIndex: number) => {
    setTools((previous) => previous.filter((_, index) => index !== toolIndex));
  };

  const removeProvider = (toolIndex: number, providerIndex: number) => {
    setTools((previous) =>
      previous.map((tool, index) => {
        if (index !== toolIndex) return tool;
        return {
          ...tool,
          providers: (tool.providers || []).filter(
            (_provider: any, itemIndex: number) => itemIndex !== providerIndex,
          ),
        };
      }),
    );
  };

  const save = async () => {
    setSaving(true);
    try {
      const response = await fetch('/api/config-center/runtime-tools', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tools }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '保存工具注册表失败');
      message.success('工具注册表已保存');
      setEditing(false);
      await load();
    } catch (error: any) {
      message.error(error.message || '保存工具注册表失败');
    } finally {
      setSaving(false);
    }
  };

  const providerRows = tools.flatMap((tool) =>
    (tool.providers || []).map((provider: any) => ({
      ...provider,
      displayName: tool.displayName,
      category: tool.category,
      riskLevel: tool.riskLevel,
      defaultEnabled: tool.defaultEnabled,
      toolStatus: tool.status,
    })),
  );
  const activeToolCount = tools.filter((tool) =>
    isActiveStatus(tool.status),
  ).length;
  const activeProviderCount = providerRows.filter((provider) =>
    isActiveStatus(provider.status),
  ).length;
  const highRiskDefaultEnabledCount = tools.filter(
    (tool) => isHighRiskTool(tool) && tool.defaultEnabled,
  ).length;
  const providerMissingRuntimeCount = providerRows.filter(
    (provider) => provider.status !== 'REMOVED' && !provider.runtimeImage,
  ).length;
  const providerAcceptanceAttentionCount = providerRows.filter((provider) => {
    const acceptance = getProviderAcceptanceMeta(provider);
    return (
      String(provider.status || '').toUpperCase() !== 'REMOVED' &&
      ['attention', 'block'].includes(acceptance.severity)
    );
  }).length;

  return (
    <div className="p-6">
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <PlaceholderCard>
          <div className="d-flex justify-space-between align-center mb-4">
            <div>
              <Tag color="blue">Tool Registry</Tag>
              <Title level={4} className="mt-3 mb-2">
                工具注册表
              </Title>
              <Paragraph type="secondary" className="mb-0">
                统一维护 Runtime 工具能力、Provider
                版本、镜像版本、风险等级和验收状态。项目级策略只绑定这里的
                provider_id。
              </Paragraph>
            </div>
            <Space>
              <Button icon={<ReloadOutlined />} onClick={load}>
                刷新
              </Button>
              <Button onClick={addTool}>新增工具</Button>
              {editing ? (
                <>
                  <Button
                    onClick={() => {
                      setEditing(false);
                      load();
                    }}
                  >
                    取消
                  </Button>
                  <Button type="primary" loading={saving} onClick={save}>
                    保存注册表
                  </Button>
                </>
              ) : (
                <Button type="primary" onClick={() => setEditing(true)}>
                  编辑注册表
                </Button>
              )}
            </Space>
          </div>
          <OverviewGrid>
            <MetricCard>
              <MetricLabel>工具数量</MetricLabel>
              <MetricValue>{tools.length}</MetricValue>
              <Tag className="mt-2">{activeToolCount} 个可用</Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>Provider 数量</MetricLabel>
              <MetricValue>{providerRows.length}</MetricValue>
              <Tag className="mt-2">{activeProviderCount} 个可用</Tag>
            </MetricCard>
            <MetricCard>
              <MetricLabel>默认启用</MetricLabel>
              <MetricValue>
                {tools.filter((tool) => tool.defaultEnabled).length}
              </MetricValue>
              {highRiskDefaultEnabledCount > 0 && (
                <Tag color="orange" className="mt-2">
                  高风险 {highRiskDefaultEnabledCount}
                </Tag>
              )}
            </MetricCard>
            <MetricCard>
              <MetricLabel>高风险工具</MetricLabel>
              <MetricValue>
                {
                  tools.filter((tool) => ['L3', 'L4'].includes(tool.riskLevel))
                    .length
                }
              </MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>验收待处理</MetricLabel>
              <MetricValue>{providerAcceptanceAttentionCount}</MetricValue>
              <Tag className="mt-2">Adapter {adapters.length}</Tag>
            </MetricCard>
          </OverviewGrid>
          {(highRiskDefaultEnabledCount > 0 ||
            providerMissingRuntimeCount > 0 ||
            providerAcceptanceAttentionCount > 0) && (
            <Alert
              className="mt-4"
              type="warning"
              showIcon
              message="注册表治理提醒"
              description={[
                highRiskDefaultEnabledCount
                  ? `${highRiskDefaultEnabledCount} 个 L3/L4 工具默认启用，建议改为项目级显式授权并要求确认。`
                  : '',
                providerMissingRuntimeCount
                  ? `${providerMissingRuntimeCount} 个 Provider 缺少 Runtime 镜像，生产环境可能无法调度。`
                  : '',
                providerAcceptanceAttentionCount
                  ? `${providerAcceptanceAttentionCount} 个 Provider 仍处于待验收、验收中或阻断状态。`
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          )}
        </PlaceholderCard>

        {editing && (
          <PlaceholderCard>
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
              <Alert
                type="info"
                showIcon
                message="工具注册表编辑"
                description="这里维护系统级工具定义和 Provider 版本。保存后，项目工具策略会自动读取最新 Provider；高风险工具建议默认关闭或要求确认。"
              />
              {tools.map((tool, toolIndex) => (
                <Card
                  key={`${tool.toolId}-${toolIndex}`}
                  size="small"
                  className="portal-panel"
                >
                  <div className="d-flex justify-space-between align-center mb-3">
                    <Text strong>{tool.displayName || tool.toolId}</Text>
                    <Space>
                      <Button
                        size="small"
                        onClick={() => addProvider(toolIndex)}
                      >
                        添加 Provider
                      </Button>
                      <Button
                        danger
                        size="small"
                        onClick={() => removeTool(toolIndex)}
                      >
                        移除工具
                      </Button>
                    </Space>
                  </div>
                  <div className="d-grid grid-columns-3 g-4">
                    <Input
                      addonBefore="工具 ID"
                      value={tool.toolId}
                      onChange={(event) =>
                        updateTool(toolIndex, { toolId: event.target.value })
                      }
                    />
                    <Input
                      addonBefore="名称"
                      value={tool.displayName}
                      onChange={(event) =>
                        updateTool(toolIndex, {
                          displayName: event.target.value,
                        })
                      }
                    />
                    <Input
                      addonBefore="分类"
                      value={tool.category}
                      onChange={(event) =>
                        updateTool(toolIndex, { category: event.target.value })
                      }
                    />
                    <Select
                      value={tool.riskLevel}
                      options={riskLevelOptions}
                      onChange={(value) =>
                        updateTool(toolIndex, { riskLevel: value })
                      }
                    />
                    <Select
                      value={tool.status}
                      options={toolStatusOptions}
                      onChange={(value) =>
                        updateTool(toolIndex, { status: value })
                      }
                    />
                    <Space>
                      <Text>默认启用</Text>
                      <Switch
                        checked={Boolean(tool.defaultEnabled)}
                        onChange={(checked) =>
                          updateTool(toolIndex, { defaultEnabled: checked })
                        }
                      />
                    </Space>
                  </div>
                  <Collapse className="mt-4" ghost>
                    {(tool.providers || []).map(
                      (provider: any, providerIndex: number) => (
                        <Collapse.Panel
                          key={`${provider.id}-${providerIndex}`}
                          header={`${provider.provider || 'Provider'} · ${
                            provider.providerVersion || '-'
                          }`}
                          extra={
                            <Button
                              danger
                              size="small"
                              type="link"
                              onClick={(event) => {
                                event.stopPropagation();
                                removeProvider(toolIndex, providerIndex);
                              }}
                            >
                              移除
                            </Button>
                          }
                        >
                          <div className="d-grid grid-columns-3 g-4">
                            <Input
                              addonBefore="Provider ID"
                              value={provider.id}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  id: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="Provider"
                              value={provider.provider}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  provider: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="版本"
                              value={provider.providerVersion}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  providerVersion: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="API"
                              value={provider.toolApiVersion}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  toolApiVersion: event.target.value,
                                })
                              }
                            />
                            <Select
                              value={provider.status}
                              options={toolStatusOptions}
                              onChange={(value) =>
                                updateProvider(toolIndex, providerIndex, {
                                  status: value,
                                })
                              }
                            />
                            <Input
                              addonBefore="Adapter"
                              value={provider.adapter}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  adapter: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="镜像"
                              value={provider.runtimeImage}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  runtimeImage: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="镜像版本"
                              value={provider.runtimeImageVersion}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  runtimeImageVersion: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="Runtime"
                              value={provider.runtimeProfile}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  runtimeProfile: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="来源类型"
                              value={provider.sourceType}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  sourceType: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="来源"
                              value={provider.sourceRef}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  sourceRef: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="验收套件"
                              value={provider.validationSuite}
                              onChange={(event) =>
                                updateProvider(toolIndex, providerIndex, {
                                  validationSuite: event.target.value,
                                })
                              }
                            />
                          </div>
                        </Collapse.Panel>
                      ),
                    )}
                  </Collapse>
                </Card>
              ))}
            </Space>
          </PlaceholderCard>
        )}

        <PlaceholderCard>
          <Table
            loading={loading}
            rowKey={(row: any) => row.id}
            dataSource={providerRows}
            pagination={false}
            expandable={{
              expandedRowRender: (row: any) => (
                <RuntimeLogBlock>
                  {JSON.stringify(
                    {
                      providerId: row.id,
                      toolId: row.toolId,
                      source: {
                        type: row.sourceType,
                        ref: row.sourceRef,
                        revision: row.sourceRevision,
                      },
                      runtime: {
                        profile: row.runtimeProfile,
                        image: row.runtimeImage,
                        imageVersion: row.runtimeImageVersion,
                      },
                      adapter: row.adapter,
                      governance: {
                        lifecycle: getLifecycleMeta(row.status).label,
                        acceptance: getProviderAcceptanceMeta(row).label,
                        riskLevel: row.riskLevel,
                        defaultEnabled: row.defaultEnabled,
                        validationSuite: row.validationSuite,
                      },
                    },
                    null,
                    2,
                  )}
                </RuntimeLogBlock>
              ),
            }}
            columns={[
              {
                title: '工具',
                render: (_, row: any) => (
                  <div>
                    <Text strong>{row.displayName}</Text>
                    <div className="gray-6 text-sm">{row.toolId}</div>
                    <div className="mt-1">
                      <GovernanceTags
                        riskLevel={row.riskLevel}
                        lifecycleStatus={row.toolStatus}
                        defaultEnabled={Boolean(row.defaultEnabled)}
                      />
                    </div>
                  </div>
                ),
              },
              {
                title: 'Provider',
                render: (_, row: any) => (
                  <div>
                    <Text>{row.provider}</Text>
                    <div className="gray-6 text-sm">
                      {row.providerVersion} · API {row.toolApiVersion}
                    </div>
                  </div>
                ),
              },
              {
                title: 'Runtime',
                render: (_, row: any) => (
                  <div>
                    <Text>{row.runtimeImage || '未配置镜像'}</Text>
                    <div className="gray-6 text-sm">
                      {row.runtimeProfile} · {row.runtimeImageVersion}
                    </div>
                  </div>
                ),
              },
              {
                title: '来源',
                render: (_, row: any) => (
                  <div>
                    <Text>{row.sourceType}</Text>
                    <div className="gray-6 text-sm">{row.sourceRevision}</div>
                  </div>
                ),
              },
              {
                title: '治理状态',
                width: 230,
                render: (_, row: any) => (
                  <GovernanceTags
                    lifecycleStatus={row.status}
                    acceptance={getProviderAcceptanceMeta(row)}
                  />
                ),
              },
            ]}
          />
        </PlaceholderCard>
      </Space>
    </div>
  );
};

const ProjectToolPolicyPanel = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(
    null,
  );
  const [projects, setProjects] = useState<any[]>([]);
  const [tools, setTools] = useState<any[]>([]);
  const [policies, setPolicies] = useState<Record<string, any>>({});

  const buildDefaultPolicies = (nextTools: any[], savedPolicies: any = {}) =>
    nextTools.reduce((record: Record<string, any>, tool: any) => {
      const defaultProvider =
        (tool.providers || []).find(
          (provider: any) => provider.status === 'ACTIVE',
        ) ||
        (tool.providers || []).find(
          (provider: any) => provider.status === 'TESTING',
        ) ||
        tool.providers?.[0];
      record[tool.toolId] = {
        toolId: tool.toolId,
        providerId: defaultProvider?.id || '',
        enabled: true,
        requireConfirmation: false,
        timeoutMs: 15 * 60 * 1000,
        maxArtifactSizeMb: 16,
        ...(savedPolicies[tool.toolId] || {}),
      };
      return record;
    }, {});

  const load = (projectIdOverride?: number | null) => {
    setLoading(true);
    return Promise.all([
      fetch('/api/projects').then((response) => response.json()),
      fetch('/api/config-center/runtime-tools').then((response) =>
        response.json(),
      ),
    ])
      .then(async ([projectResult, toolResult]) => {
        const currentId = projectResult.currentProjectId || null;
        const projectId = projectIdOverride || selectedProjectId || currentId;
        setProjects(projectResult.items || []);
        setSelectedProjectId(projectId);
        const nextTools = toolResult.items || [];
        setTools(nextTools);
        if (!projectId) {
          setPolicies({});
          return;
        }
        const policyResult = await getConfigValue(
          'project_tool_policy',
          String(projectId),
        );
        const savedPolicies = policyResult.policies || {};
        setPolicies(buildDefaultPolicies(nextTools, savedPolicies));
      })
      .catch((error) => {
        message.error(error.message || '项目工具策略加载失败');
        setTools([]);
        setPolicies({});
      })
      .finally(() => setLoading(false));
  };

  const enableAllTools = () => {
    setPolicies(
      Object.fromEntries(
        Object.entries(buildDefaultPolicies(tools, policies)).map(
          ([toolId, policy]: [string, any]) => [
            toolId,
            {
              ...policy,
              enabled: true,
              requireConfirmation: false,
            },
          ],
        ),
      ),
    );
  };

  useEffect(() => {
    load();
  }, []);

  const updatePolicy = (toolId: string, patch: any) => {
    setPolicies((previous) => ({
      ...previous,
      [toolId]: {
        ...(previous[toolId] || { toolId }),
        ...patch,
      },
    }));
  };

  const getSelectedProvider = (tool: any) => {
    const providerId = policies[tool.toolId]?.providerId;
    return (tool.providers || []).find(
      (provider: any) => provider.id === providerId,
    );
  };

  const getRuntimeBlockerReason = (tool: any) => {
    const policy = policies[tool.toolId] || {};
    if (!policy.enabled) return '';
    const provider = getSelectedProvider(tool);
    if (tool.status === 'REMOVED') return '工具已移除';
    if (!policy.providerId || !provider) return 'Provider 缺失';
    if (provider.status === 'REMOVED') return 'Provider 已移除';
    return '';
  };

  const save = async () => {
    if (!selectedProjectId) return;
    if (runtimeBlockedPolicyRows.length > 0) {
      message.warning(
        `请先修复运行时会阻断的策略：${runtimeBlockedPolicyRows
          .slice(0, 3)
          .map(
            (tool) =>
              `${tool.displayName || tool.toolId}（${getRuntimeBlockerReason(
                tool,
              )}）`,
          )
          .join('、')}`,
      );
      return;
    }
    setSaving(true);
    try {
      await putConfig('project_tool_policy', String(selectedProjectId), {
        projectId: selectedProjectId,
        policies,
        updatedAt: new Date().toISOString(),
      });
      message.success('项目工具策略已保存');
    } catch (error: any) {
      message.error(error.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };
  const enabledPolicyCount = tools.filter(
    (tool) => policies[tool.toolId]?.enabled,
  ).length;
  const missingProviderPolicyCount = tools.filter((tool) => {
    const providerId = policies[tool.toolId]?.providerId;
    return (
      policies[tool.toolId]?.enabled &&
      (!providerId ||
        !(tool.providers || []).some(
          (provider: any) => provider.id === providerId,
        ))
    );
  }).length;
  const runtimeBlockedPolicyRows = tools.filter((tool) =>
    Boolean(getRuntimeBlockerReason(tool)),
  );
  const policyAcceptanceAttentionCount = tools.filter((tool) => {
    const policy = policies[tool.toolId] || {};
    if (!policy.enabled) return false;
    const acceptance = getPolicyAcceptanceMeta(tool, policy);
    return ['attention', 'block'].includes(acceptance.severity);
  }).length;

  return (
    <div className="p-6">
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <PlaceholderCard>
          <div className="d-flex justify-space-between align-center mb-4">
            <div>
              <Tag color="blue">项目级</Tag>
              <Title level={4} className="mt-3 mb-2">
                项目工具策略
              </Title>
              <Paragraph type="secondary" className="mb-0">
                为当前项目选择允许使用的 Runtime
                工具、Provider、人工确认和资源限制。保存后可被分析助手 prompt
                和工具网关读取。
              </Paragraph>
            </div>
            <Space>
              <Select
                style={{ minWidth: 260 }}
                value={selectedProjectId || undefined}
                placeholder="选择项目"
                options={projects.map((project) => ({
                  label: `${project.displayName} · #${project.id} · ${project.type}`,
                  value: Number(project.id),
                }))}
                onChange={(value) => load(Number(value))}
              />
              <Button onClick={enableAllTools} disabled={!tools.length}>
                全部启用
              </Button>
              <Button icon={<ReloadOutlined />} onClick={() => load()}>
                刷新
              </Button>
              <Button
                type="primary"
                loading={saving}
                disabled={!selectedProjectId}
                onClick={save}
              >
                保存策略
              </Button>
            </Space>
          </div>
          <OverviewGrid>
            <MetricCard>
              <MetricLabel>可配置工具</MetricLabel>
              <MetricValue>{tools.length}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>已启用</MetricLabel>
              <MetricValue>{enabledPolicyCount}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>验收待处理</MetricLabel>
              <MetricValue>{policyAcceptanceAttentionCount}</MetricValue>
              {missingProviderPolicyCount > 0 && (
                <Tag color="red" className="mt-2">
                  Provider {missingProviderPolicyCount}
                </Tag>
              )}
            </MetricCard>
            <MetricCard>
              <MetricLabel>运行阻断</MetricLabel>
              <MetricValue>{runtimeBlockedPolicyRows.length}</MetricValue>
              {runtimeBlockedPolicyRows.length > 0 && (
                <Tag color="red" className="mt-2">
                  不可上线
                </Tag>
              )}
            </MetricCard>
          </OverviewGrid>
          {(missingProviderPolicyCount > 0 ||
            policyAcceptanceAttentionCount > 0 ||
            runtimeBlockedPolicyRows.length > 0) && (
            <Alert
              className="mt-4"
              type={runtimeBlockedPolicyRows.length ? 'error' : 'warning'}
              showIcon
              message="策略风险提示"
              description={[
                missingProviderPolicyCount
                  ? `${missingProviderPolicyCount} 个启用策略引用了不存在的 Provider。`
                  : '',
                runtimeBlockedPolicyRows.length
                  ? `${runtimeBlockedPolicyRows.length} 个策略会被运行时网关阻断。`
                  : '',
                policyAcceptanceAttentionCount
                  ? `${policyAcceptanceAttentionCount} 个启用策略仍未达到可上线验收状态。`
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          )}
        </PlaceholderCard>
        <PlaceholderCard>
          <Table
            loading={loading}
            rowKey={(row: any) => row.toolId}
            dataSource={tools}
            pagination={false}
            columns={[
              {
                title: '工具',
                render: (_, row: any) => (
                  <div>
                    <Text strong>{row.displayName}</Text>
                    <div className="gray-6 text-sm">{row.toolId}</div>
                    <Space size={[4, 4]} wrap className="mt-1">
                      <Tag>{row.category}</Tag>
                      <GovernanceTags riskLevel={row.riskLevel} />
                    </Space>
                  </div>
                ),
              },
              {
                title: '启用',
                width: 90,
                render: (_, row: any) => (
                  <Switch
                    checked={Boolean(policies[row.toolId]?.enabled)}
                    onChange={(checked) => {
                      updatePolicy(row.toolId, {
                        enabled: checked,
                      });
                    }}
                  />
                ),
              },
              {
                title: 'Provider',
                render: (_, row: any) => (
                  <Select
                    style={{ minWidth: 260 }}
                    value={policies[row.toolId]?.providerId}
                    status={getRuntimeBlockerReason(row) ? 'error' : undefined}
                    options={(row.providers || []).map((provider: any) => ({
                      label: `${provider.provider}@${provider.providerVersion} · ${
                        getLifecycleMeta(provider.status).label
                      }`,
                      value: provider.id,
                      disabled:
                        policies[row.toolId]?.enabled &&
                        provider.status === 'REMOVED',
                    }))}
                    placeholder="选择 Provider"
                    onChange={(value) =>
                      updatePolicy(row.toolId, { providerId: value })
                    }
                  />
                ),
              },
              {
                title: '治理状态',
                width: 280,
                render: (_, row: any) => {
                  const policy = policies[row.toolId] || {};
                  const provider = (row.providers || []).find(
                    (provider: any) => provider.id === policy.providerId,
                  );
                  const providerMissing =
                    Boolean(policy.enabled) &&
                    (!policy.providerId || !provider);
                  const blockerReason = getRuntimeBlockerReason(row);
                  return (
                    <Space direction="vertical" size={4}>
                      <GovernanceTags
                        lifecycleStatus={
                          policy.enabled
                            ? provider?.status || row.status || 'CANDIDATE'
                            : 'DISABLED'
                        }
                        acceptance={getPolicyAcceptanceMeta(row, policy)}
                        missingProvider={providerMissing}
                      />
                      {blockerReason && <Tag color="red">{blockerReason}</Tag>}
                    </Space>
                  );
                },
              },
              {
                title: '限制',
                render: (_, row: any) => (
                  <Space size={8}>
                    <Input
                      style={{ width: 120 }}
                      type="number"
                      min={1000}
                      value={policies[row.toolId]?.timeoutMs}
                      addonAfter="ms"
                      onChange={(event) =>
                        updatePolicy(row.toolId, {
                          timeoutMs: Number(event.target.value) || 120000,
                        })
                      }
                    />
                    <Input
                      style={{ width: 120 }}
                      type="number"
                      min={1}
                      value={policies[row.toolId]?.maxArtifactSizeMb}
                      addonAfter="MB"
                      onChange={(event) =>
                        updatePolicy(row.toolId, {
                          maxArtifactSizeMb: Number(event.target.value) || 16,
                        })
                      }
                    />
                  </Space>
                ),
              },
            ]}
          />
        </PlaceholderCard>
      </Space>
    </div>
  );
};

const getAuditGovernance = (row: any) =>
  row?.metadata?.governance ||
  row?.metadata?.policy?.governance ||
  row?.metadata?.toolGovernance ||
  null;

const AuditGovernanceTags = ({ governance }: { governance?: any }) => {
  if (!governance) return <Text type="secondary">-</Text>;
  return (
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
      {(governance.providerName || governance.providerId) && (
        <Tag>
          Provider {governance.providerName || governance.providerId}
          {governance.providerStatus ? ` · ${governance.providerStatus}` : ''}
        </Tag>
      )}
      {governance.timeoutMs !== undefined && (
        <Tag>超时 {governance.timeoutMs}ms</Tag>
      )}
      {governance.maxArtifactSizeMb !== undefined && (
        <Tag>产物 {governance.maxArtifactSizeMb}MB</Tag>
      )}
    </Space>
  );
};

const AuditPanel = () => {
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);
  const [historyItems, setHistoryItems] = useState<any[]>([]);
  const [eventType, setEventType] = useState<string | undefined>();

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({ limit: '100' });
    if (eventType) params.set('eventType', eventType);
    return fetch(`/api/config-center/audit-events?${params.toString()}`)
      .then((response) => response.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        if (data.warning) message.warning(data.warning);
        setItems(data.items || []);
      })
      .catch((error) => {
        message.error(error.message || '审计日志加载失败');
        setItems([]);
      })
      .finally(() => setLoading(false));
  };

  const loadHistory = () => {
    setHistoryLoading(true);
    return fetch('/api/config-center/config-history?limit=80')
      .then((response) => response.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setHistoryItems(data.items || []);
      })
      .catch((error) => {
        message.error(error.message || '配置历史加载失败');
        setHistoryItems([]);
      })
      .finally(() => setHistoryLoading(false));
  };

  const rollbackHistory = (row: any) => {
    Modal.confirm({
      title: '确认回滚配置？',
      content: `将 ${row.namespace}/${row.key} 回滚到 ${new Date(
        row.createdAt,
      ).toLocaleString()} 之前的版本。`,
      okText: '回滚',
      cancelText: '取消',
      onOk: async () => {
        const response = await fetch('/api/config-center/config-history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ historyId: row.id }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || '配置回滚失败');
        message.success('配置已回滚');
        await Promise.all([load(), loadHistory()]);
      },
    });
  };

  useEffect(() => {
    load();
  }, [eventType]);

  useEffect(() => {
    loadHistory();
  }, []);
  const failedAuditCount = items.filter((item) =>
    ['failed', 'blocked'].includes(item.status),
  ).length;
  const configAuditCount = items.filter(
    (item) => item.eventType === 'platform_config',
  ).length;
  const runtimeAuditCount = items.filter(
    (item) => item.eventType === 'runtime',
  ).length;
  const toolAuditCount = items.filter(
    (item) => item.eventType === 'mcp_tool',
  ).length;
  const governanceSnapshotCount = items.filter((item) =>
    Boolean(getAuditGovernance(item)),
  ).length;
  const latestHistory = historyItems[0];

  return (
    <div className="p-6">
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <PlaceholderCard>
          <div className="d-flex justify-space-between align-center mb-4">
            <div>
              <Tag color="blue">治理留痕</Tag>
              <Title level={4} className="mt-3 mb-2">
                审计日志
              </Title>
              <Paragraph type="secondary" className="mb-0">
                配置变更、工具调用和安全阻断记录。
              </Paragraph>
            </div>
            <Space>
              <Select
                allowClear
                placeholder="事件类型"
                style={{ width: 180 }}
                value={eventType}
                onChange={setEventType}
                options={[
                  { label: '配置变更', value: 'platform_config' },
                  { label: '工具调用', value: 'mcp_tool' },
                  { label: 'Runtime 管理', value: 'runtime' },
                ]}
              />
              <Button icon={<ReloadOutlined />} onClick={load}>
                刷新
              </Button>
            </Space>
          </div>
          <OverviewGrid className="mb-4">
            <MetricCard>
              <MetricLabel>审计事件</MetricLabel>
              <MetricValue>{items.length}</MetricValue>
              {eventType && <Tag className="mt-2">{eventType}</Tag>}
            </MetricCard>
            <MetricCard>
              <MetricLabel>异常事件</MetricLabel>
              <MetricValue>{failedAuditCount}</MetricValue>
              {failedAuditCount > 0 && (
                <Tag color="orange" className="mt-2">
                  需关注
                </Tag>
              )}
            </MetricCard>
            <MetricCard>
              <MetricLabel>配置变更</MetricLabel>
              <MetricValue>{configAuditCount}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>Runtime 操作</MetricLabel>
              <MetricValue>{runtimeAuditCount}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>工具调用</MetricLabel>
              <MetricValue>{toolAuditCount}</MetricValue>
              {governanceSnapshotCount > 0 && (
                <Tag className="mt-2">治理快照 {governanceSnapshotCount}</Tag>
              )}
            </MetricCard>
            <MetricCard>
              <MetricLabel>配置历史</MetricLabel>
              <MetricValue>{historyItems.length}</MetricValue>
              {latestHistory?.createdAt && (
                <Tag className="mt-2">
                  {new Date(latestHistory.createdAt).toLocaleString()}
                </Tag>
              )}
            </MetricCard>
          </OverviewGrid>
          <Table
            loading={loading}
            rowKey={(row: any) => row.id || `${row.eventType}-${row.createdAt}`}
            dataSource={items}
            pagination={{ pageSize: 10 }}
            expandable={{
              expandedRowRender: (row: any) => (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <AuditGovernanceTags governance={getAuditGovernance(row)} />
                  <RuntimeLogBlock>{renderJson(row.metadata)}</RuntimeLogBlock>
                </Space>
              ),
            }}
            columns={[
              {
                title: '时间',
                dataIndex: 'createdAt',
                width: 190,
                render: (value: string) =>
                  value ? new Date(value).toLocaleString() : '-',
              },
              {
                title: '类型',
                dataIndex: 'eventType',
                width: 140,
                render: (value: string) => <Tag color="blue">{value}</Tag>,
              },
              {
                title: '动作',
                dataIndex: 'action',
                width: 140,
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 110,
                render: (value: string) => (
                  <Tag
                    color={
                      value === 'success'
                        ? 'green'
                        : value === 'blocked'
                          ? 'orange'
                          : 'red'
                    }
                  >
                    {value || '-'}
                  </Tag>
                ),
              },
              {
                title: '对象',
                render: (_, row: any) => (
                  <div>
                    <Text>{row.resourceType || '-'}</Text>
                    <div className="gray-6 text-sm">
                      {row.resourceId || '-'}
                    </div>
                  </div>
                ),
              },
              {
                title: '治理',
                width: 260,
                render: (_, row: any) =>
                  row.eventType === 'mcp_tool' ? (
                    <AuditGovernanceTags governance={getAuditGovernance(row)} />
                  ) : (
                    <Text type="secondary">-</Text>
                  ),
              },
              {
                title: '操作者',
                dataIndex: 'actorId',
                width: 220,
                render: (value: string) => value || 'internal',
              },
              {
                title: '项目',
                dataIndex: 'projectId',
                width: 100,
                render: (value: string) => value || '-',
              },
            ]}
          />
        </PlaceholderCard>

        <PlaceholderCard>
          <div className="d-flex justify-space-between align-center mb-4">
            <div>
              <Tag color="blue">配置版本</Tag>
              <Title level={4} className="mt-3 mb-2">
                配置历史
              </Title>
              <Paragraph type="secondary" className="mb-0">
                配置快照、差异和回滚。
              </Paragraph>
            </div>
            <Button icon={<ReloadOutlined />} onClick={loadHistory}>
              刷新
            </Button>
          </div>
          <Table
            loading={historyLoading}
            rowKey={(row: any) => row.id}
            dataSource={historyItems}
            pagination={{ pageSize: 8 }}
            expandable={{
              expandedRowRender: (row: any) => (
                <RuntimeLogBlock>
                  {renderJson({
                    previousValue: row.previousValue,
                    nextValue: row.nextValue,
                    metadata: row.metadata,
                  })}
                </RuntimeLogBlock>
              ),
            }}
            columns={[
              {
                title: '时间',
                dataIndex: 'createdAt',
                width: 190,
                render: (value: string) =>
                  value ? new Date(value).toLocaleString() : '-',
              },
              {
                title: '配置项',
                render: (_, row: any) => (
                  <div>
                    <Text strong>{row.namespace}</Text>
                    <div className="gray-6 text-sm">{row.key}</div>
                  </div>
                ),
              },
              {
                title: '动作',
                dataIndex: 'action',
                width: 120,
                render: (value: string) => <Tag>{value}</Tag>,
              },
              {
                title: '操作者',
                dataIndex: 'actorId',
                width: 220,
                render: (value: string) => value || '-',
              },
              {
                title: '操作',
                width: 110,
                render: (_, row: any) => (
                  <Button
                    size="small"
                    disabled={!row.previousValue}
                    onClick={() => rollbackHistory(row)}
                  >
                    回滚
                  </Button>
                ),
              },
            ]}
          />
        </PlaceholderCard>
      </Space>
    </div>
  );
};

const NEW_LLM_PROFILE_KEY = '__new_llm_profile__';

const LlmProviderOption = styled.div`
  display: grid;
  gap: 3px;
  padding: 4px 0;

  .provider-title {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--askone-text-primary);
    font-weight: 650;
    line-height: 20px;
  }

  .provider-desc {
    color: var(--askone-text-muted);
    font-size: 12px;
    line-height: 18px;
    white-space: normal;
  }
`;

const findLlmProviderPreset = (provider?: any) =>
  LLM_PROVIDER_PRESETS.find((preset) => preset.value === provider);

const getLlmProviderLabel = (provider?: any) => {
  const value = String(provider || '').trim();
  return findLlmProviderPreset(value)?.label || value || '-';
};

const getLlmProviderCompatibility = (provider?: any) =>
  findLlmProviderPreset(String(provider || '').trim())?.compatibilityLabel ||
  '';

const getLlmFormValues = (item: any) => {
  const value = item?.value || {};
  const provider = inferLlmProvider(value);
  const defaults = getDefaultLlmValue(provider);
  return {
    key: item?.key || DEFAULT_LLM_PROFILE_KEY,
    displayName: value.displayName || value.name || item?.key || '',
    provider,
    model: value.model || defaults.model,
    apiBase: value.apiBase || value.api_base || defaults.apiBase,
    secretRef: value.secretRef || defaults.secretRef,
    temperature: value.temperature ?? 0,
    maxTokens: value.maxTokens ?? 4096,
  };
};

const buildNewLlmFormValues = (provider?: string) => ({
  key: '',
  displayName: '',
  ...getDefaultLlmValue(provider),
});

const ModelPanel = () => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState(DEFAULT_LLM_PROFILE_KEY);
  const [form] = Form.useForm();

  const load = (preferredKey = activeKey) => {
    setLoading(true);
    return fetch('/api/config-center/llms')
      .then((res) => res.json())
      .then((data) => {
        const nextItems = data.items || [];
        setItems(nextItems);
        const nextActive =
          nextItems.find((item: any) => item.key === preferredKey) ||
          nextItems.find((item: any) => item.key === DEFAULT_LLM_PROFILE_KEY) ||
          nextItems[0];
        if (nextActive) {
          setActiveKey(nextActive.key);
          form.setFieldsValue(getLlmFormValues(nextActive));
        }
      })
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const isCreating = activeKey === NEW_LLM_PROFILE_KEY;
  const activeItem = items.find((item: any) => item.key === activeKey);
  const activeModelConfig: any = isCreating ? {} : activeItem?.value || {};
  const activeSecretRef = activeModelConfig.secretRef || '';
  const activeSecretStatus = activeSecretRef.startsWith('env://')
    ? '环境变量引用'
    : activeSecretRef
      ? '非标准引用'
      : '未配置';
  const profileOptions = [
    ...(isCreating
      ? [{ label: '新建大模型', value: NEW_LLM_PROFILE_KEY }]
      : []),
    ...items.map((item: any) => ({
      label: `${item.value?.displayName || item.key} · ${item.value?.model || '-'}`,
      value: item.key,
    })),
  ];

  const createProfile = () => {
    setActiveKey(NEW_LLM_PROFILE_KEY);
    form.setFieldsValue(buildNewLlmFormValues());
  };

  const applyProviderPreset = (provider: string) => {
    const current = form.getFieldsValue();
    const previousPreset = getLlmProviderPreset(current.provider);
    const nextPreset = getLlmProviderPreset(provider);
    form.setFieldsValue({
      provider,
      model:
        !current.model || current.model === previousPreset.defaultModel
          ? nextPreset.defaultModel
          : current.model,
      apiBase:
        !current.apiBase || current.apiBase === previousPreset.defaultApiBase
          ? nextPreset.defaultApiBase
          : current.apiBase,
      secretRef:
        !current.secretRef ||
        current.secretRef === previousPreset.defaultSecretRef
          ? nextPreset.defaultSecretRef
          : current.secretRef,
    });
  };

  const save = async () => {
    const values = await form.validateFields();
    const key = isCreating ? values.key : activeKey;
    setSaving(true);
    try {
      const response = await fetch('/api/config-center/llms', {
        method: isCreating ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key,
          value: {
            ...values,
            key,
          },
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || '保存失败');
      }
      message.success(isCreating ? '大模型配置已新增' : '大模型配置已保存');
      await load(key);
    } catch (error: any) {
      message.error(error.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const deleteProfile = (key: string) => {
    Modal.confirm({
      title: '删除大模型配置',
      content: key,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setDeletingKey(key);
        try {
          const response = await fetch(
            `/api/config-center/llms?key=${encodeURIComponent(key)}`,
            { method: 'DELETE' },
          );
          if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(body.error || '删除失败');
          }
          message.success('大模型配置已删除');
          setActiveKey(DEFAULT_LLM_PROFILE_KEY);
          await load(DEFAULT_LLM_PROFILE_KEY);
        } catch (error: any) {
          message.error(error.message || '删除失败');
        } finally {
          setDeletingKey(null);
        }
      },
    });
  };

  return (
    <div className="p-6">
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <PlaceholderCard>
          <div className="d-flex justify-space-between align-center mb-4">
            <div>
              <Tag color="blue">默认生成模型</Tag>
              <Title level={4} className="mt-3 mb-2">
                大模型配置
              </Title>
              <Paragraph type="secondary" className="mb-0">
                配置会保存到元数据服务的 llm/default_generation。当前 AI
                服务仍以启动配置为主；重启或接入动态读取后会使用这里的配置。
              </Paragraph>
            </div>
            <Space>
              <Select
                style={{ width: 260 }}
                value={activeKey}
                options={profileOptions}
                onChange={(value) => {
                  if (value === NEW_LLM_PROFILE_KEY) {
                    createProfile();
                    return;
                  }
                  setActiveKey(value);
                  const nextItem = items.find(
                    (item: any) => item.key === value,
                  );
                  form.setFieldsValue(getLlmFormValues(nextItem));
                }}
                disabled={loading || (!items.length && !isCreating)}
              />
              <Button icon={<PlusOutlined />} onClick={createProfile}>
                新增
              </Button>
              <Button
                danger
                icon={<DeleteOutlined />}
                disabled={
                  isCreating ||
                  activeKey === DEFAULT_LLM_PROFILE_KEY ||
                  !activeItem
                }
                loading={deletingKey === activeKey}
                onClick={() => deleteProfile(activeKey)}
              >
                删除
              </Button>
              <Button type="primary" loading={saving} onClick={save}>
                保存配置
              </Button>
            </Space>
          </div>
          <OverviewGrid className="mb-4">
            <MetricCard>
              <MetricLabel>配置记录</MetricLabel>
              <MetricValue>{items.length}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>当前供应商</MetricLabel>
              <MetricValue>
                {getLlmProviderLabel(
                  activeModelConfig.provider || activeModelConfig.type,
                )}
              </MetricValue>
              {getLlmProviderCompatibility(
                activeModelConfig.provider || activeModelConfig.type,
              ) && (
                <Tag className="mt-2">
                  {getLlmProviderCompatibility(
                    activeModelConfig.provider || activeModelConfig.type,
                  )}
                </Tag>
              )}
            </MetricCard>
            <MetricCard>
              <MetricLabel>当前模型</MetricLabel>
              <MetricValue>{activeModelConfig.model || '-'}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>密钥引用</MetricLabel>
              <MetricValue>{activeSecretStatus}</MetricValue>
              {activeSecretRef && (
                <Tag
                  color={
                    activeSecretRef.startsWith('env://') ? 'green' : 'orange'
                  }
                  className="mt-2"
                >
                  {maskSecretRef(activeSecretRef)}
                </Tag>
              )}
            </MetricCard>
            <MetricCard>
              <MetricLabel>生成参数</MetricLabel>
              <MetricValue>
                T {activeModelConfig.temperature ?? '-'} /{' '}
                {activeModelConfig.maxTokens ?? '-'}
              </MetricValue>
            </MetricCard>
          </OverviewGrid>
          <Alert
            className="mb-4"
            type="info"
            showIcon
            message="密钥不在配置中心明文保存"
            description="使用 env://OPENAI_API_KEY 这类引用，真实密钥放在环境变量或密钥系统中。"
          />
          <Form form={form} layout="vertical">
            <div className="d-grid grid-columns-2 g-4">
              <Form.Item
                label="Profile Key"
                name="key"
                rules={[{ required: true }]}
              >
                <Input
                  disabled={!isCreating}
                  placeholder="default_generation"
                />
              </Form.Item>
              <Form.Item
                label="显示名称"
                name="displayName"
                rules={[{ required: true }]}
              >
                <Input placeholder="默认生成模型" />
              </Form.Item>
              <Form.Item
                label="供应商"
                name="provider"
                rules={[{ required: true }]}
              >
                <Select
                  showSearch
                  optionFilterProp="searchText"
                  optionLabelProp="label"
                  onSelect={applyProviderPreset}
                >
                  {LLM_PROVIDER_PRESETS.map((preset) => (
                    <Select.Option
                      key={preset.value}
                      value={preset.value}
                      label={preset.label}
                      searchText={[
                        preset.label,
                        preset.value,
                        preset.compatibilityLabel,
                        preset.gooseProviderId,
                        preset.description,
                      ].join(' ')}
                    >
                      <LlmProviderOption>
                        <div className="provider-title">
                          <span>{preset.label}</span>
                          <Tag>{preset.compatibilityLabel}</Tag>
                        </div>
                        <div className="provider-desc">
                          Goose provider：{preset.gooseProviderId} ·{' '}
                          {preset.description}
                        </div>
                      </LlmProviderOption>
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
              <Form.Item
                label="模型名称"
                name="model"
                rules={[{ required: true }]}
              >
                <Input placeholder="openai/gpt-4.1-mini" />
              </Form.Item>
              <Form.Item
                label="API Base"
                name="apiBase"
                rules={[{ required: true }]}
              >
                <Input placeholder="https://api.openai.com/v1" />
              </Form.Item>
              <Form.Item
                label="密钥引用"
                name="secretRef"
                rules={[{ required: true }]}
              >
                <Input.Password placeholder="env://OPENAI_API_KEY" />
              </Form.Item>
              <Form.Item label="Temperature" name="temperature">
                <Input type="number" min={0} max={1} step={0.1} />
              </Form.Item>
              <Form.Item label="Max Tokens" name="maxTokens">
                <Input type="number" min={1} max={128000} />
              </Form.Item>
            </div>
          </Form>
        </PlaceholderCard>

        <PlaceholderCard>
          <Space direction="vertical" size={18} style={{ width: '100%' }}>
            <div>
              <Text strong>配置记录</Text>
              <Paragraph type="secondary" className="mb-0 mt-1">
                当前模型配置来源。
              </Paragraph>
            </div>
            <Table
              loading={loading}
              rowKey={(row: any) => row.key}
              dataSource={items}
              pagination={false}
              columns={[
                {
                  title: '显示名称',
                  render: (_, row: any) =>
                    row.value?.displayName || row.value?.name || row.key,
                },
                {
                  title: 'Profile Key',
                  dataIndex: 'key',
                },
                {
                  title: '供应商',
                  render: (_, row: any) => {
                    const provider = row.value?.provider || row.value?.type;
                    const compatibility = getLlmProviderCompatibility(provider);
                    return (
                      <div>
                        <Text>{getLlmProviderLabel(provider)}</Text>
                        {compatibility && (
                          <div className="mt-1">
                            <Tag>{compatibility}</Tag>
                          </div>
                        )}
                      </div>
                    );
                  },
                },
                {
                  title: '模型',
                  render: (_, row: any) => row.value?.model || '-',
                },
                {
                  title: 'API 地址',
                  render: (_, row: any) =>
                    row.value?.apiBase || row.value?.api_base || '-',
                },
                {
                  title: '密钥来源',
                  render: (_, row: any) => maskSecretRef(row.value?.secretRef),
                },
                {
                  title: '配置来源',
                  render: (_, row: any) =>
                    row.value?.source || 'metadata-service',
                },
                {
                  title: '操作',
                  width: 190,
                  render: (_, row: any) => (
                    <Space>
                      <Button
                        size="small"
                        onClick={() => {
                          setActiveKey(row.key);
                          form.setFieldsValue(getLlmFormValues(row));
                        }}
                      >
                        编辑
                      </Button>
                      {row.key === DEFAULT_LLM_PROFILE_KEY ? (
                        <Tag>默认保护</Tag>
                      ) : (
                        <Button
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          loading={deletingKey === row.key}
                          onClick={() => deleteProfile(row.key)}
                        >
                          删除
                        </Button>
                      )}
                    </Space>
                  ),
                },
              ]}
            />
          </Space>
        </PlaceholderCard>
      </Space>
    </div>
  );
};

const putConfig = async (namespace: string, key: string, value: any) => {
  const response = await fetch(`/api/config-center/${namespace}/${key}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || '保存失败');
  }
  return response.json();
};

const getConfigValue = async (namespace: string, key: string) => {
  const response = await fetch(`/api/config-center/${namespace}/${key}`);
  if (!response.ok) return {};
  const data = await response.json();
  return data.value || {};
};

const useConfigCenterList = (path: string) => {
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => {
    fetch(path)
      .then((response) => response.json())
      .then((data) => setItems(data.items || []))
      .catch(() => setItems([]));
  }, [path]);

  return items;
};

const ConfigFormPanel = ({
  namespace,
  configKey = 'default',
  title,
  tag,
  description,
  initialValues,
  children,
}: {
  namespace: string;
  configKey?: string;
  title: string;
  tag: string;
  description: string;
  initialValues: any;
  children: ReactNode;
}) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadConfig = () => {
    setLoading(true);
    return getConfigValue(namespace, configKey)
      .then((value) => form.setFieldsValue({ ...initialValues, ...value }))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadConfig();
  }, [namespace, configKey]);

  const save = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      await putConfig(namespace, configKey, values);
      message.success(`${title}已保存`);
      if (['permission', 'user', 'project'].includes(namespace)) {
        clearAppContextCache();
        window.dispatchEvent(new CustomEvent('askone:access-config-updated'));
      }
      await loadConfig();
    } catch (error: any) {
      message.error(error.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6">
      <PlaceholderCard>
        <div className="d-flex justify-space-between align-center mb-4">
          <div>
            <Tag color="blue">{tag}</Tag>
            <Title level={4} className="mt-3 mb-2">
              {title}
            </Title>
            <Paragraph type="secondary" className="mb-0">
              {description}
            </Paragraph>
            <ConfigHeaderMeta>
              <Tag>{namespace}</Tag>
              <Tag>{configKey}</Tag>
            </ConfigHeaderMeta>
          </div>
          <Space>
            <Button icon={<ReloadOutlined />} onClick={loadConfig}>
              刷新
            </Button>
            <Button type="primary" loading={saving} onClick={save}>
              保存配置
            </Button>
          </Space>
        </div>
        {loading ? (
          <div className="d-flex justify-center p-6">
            <Spin />
          </div>
        ) : (
          <Form form={form} layout="vertical">
            {children}
          </Form>
        )}
      </PlaceholderCard>
    </div>
  );
};

const UsersPanel = () => <UserConfigPanel />;

const dataAccessReadinessColor = (status?: string) => {
  if (status === 'PASS' || status === 'READY') return 'green';
  if (status === 'WARNING' || status === 'READY_WITH_WARNINGS') return 'orange';
  if (status === 'MISSING' || status === 'INCOMPLETE') return 'red';
  return 'default';
};

const useProjectOptions = () => {
  const [projectOptions, setProjectOptions] = useState<
    { label: string; value: number }[]
  >([]);

  useEffect(() => {
    fetch('/api/projects')
      .then((response) => response.json())
      .then((data) => {
        setProjectOptions(
          (data.items || []).map((project: any) => ({
            label: `${project.displayName} · ${project.type}`,
            value: project.id,
          })),
        );
      })
      .catch(() => setProjectOptions([]));
  }, []);

  return projectOptions;
};

type ModelSelectOption = {
  label: string;
  value: number;
  searchText: string;
};

const buildModelOptionLabel = (model: any) => {
  const parts = [
    model.displayName || model.referenceName || model.sourceTableName,
    model.sourceTableName,
    model.referenceName,
  ]
    .map((part) => String(part || '').trim())
    .filter(Boolean);
  const uniqueParts = Array.from(new Set(parts));
  return `${uniqueParts.join(' · ')} · #${model.id}`;
};

const filterModelOption = (input: string, option?: any) =>
  String(option?.searchText || option?.label || '')
    .toLowerCase()
    .includes(input.trim().toLowerCase());

const useModelOptions = () => {
  const [modelOptions, setModelOptions] = useState<ModelSelectOption[]>([]);

  useEffect(() => {
    fetch('/api/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query: `query PermissionDataModels {
          listModels {
            id
            displayName
            referenceName
            sourceTableName
          }
        }`,
      }),
    })
      .then((response) => response.json())
      .then((data) => {
        const options: ModelSelectOption[] = (data.data?.listModels || []).map(
          (model: any) => ({
            label: buildModelOptionLabel(model),
            value: model.id,
            searchText: [
              model.id,
              model.displayName,
              model.referenceName,
              model.sourceTableName,
            ]
              .map((value) => String(value || '').trim())
              .filter(Boolean)
              .join(' '),
          }),
        );
        setModelOptions(
          Array.from(
            new Map(options.map((option) => [option.value, option])).values(),
          ),
        );
      })
      .catch(() => setModelOptions([]));
  }, []);

  return modelOptions;
};

const UserConfigPanel = () => {
  const projectOptions = useProjectOptions();
  const modelOptions = useModelOptions();

  return (
    <ConfigFormPanel
      namespace="user"
      title="用户与成员"
      tag="账号治理"
      description="成员、角色和项目范围。"
      initialValues={{
        adminUsername: 'admin',
        defaultRole: 'analyst',
        allowSelfService: false,
        members: [
          {
            username: 'u0001',
            displayName: '分析师',
            roles: ['analyst'],
            projectIds: [],
            projectPermissions: [],
          },
        ],
      }}
    >
      <Form.Item shouldUpdate noStyle>
        {({ getFieldValue }) => {
          const members = getFieldValue('members') || [];
          const roleSet = new Set(
            members.flatMap((member: any) => member?.roles || []),
          );
          const projectPermissionCount = members.reduce(
            (sum: number, member: any) =>
              sum + Number((member?.projectPermissions || []).length || 0),
            0,
          );
          const unscopedMembers = members.filter(
            (member: any) =>
              !(member?.projectIds || []).length &&
              !(member?.projectPermissions || []).length,
          );
          return (
            <>
              <OverviewGrid className="mb-4">
                <MetricCard>
                  <MetricLabel>成员数量</MetricLabel>
                  <MetricValue>{members.length}</MetricValue>
                </MetricCard>
                <MetricCard>
                  <MetricLabel>默认角色</MetricLabel>
                  <MetricValue>
                    {getFieldValue('defaultRole') || '-'}
                  </MetricValue>
                </MetricCard>
                <MetricCard>
                  <MetricLabel>使用中角色</MetricLabel>
                  <MetricValue>{roleSet.size}</MetricValue>
                </MetricCard>
                <MetricCard>
                  <MetricLabel>项目授权缺失</MetricLabel>
                  <MetricValue>{unscopedMembers.length}</MetricValue>
                  {unscopedMembers.length > 0 && (
                    <Tag color="orange" className="mt-2">
                      需确认范围
                    </Tag>
                  )}
                </MetricCard>
                <MetricCard>
                  <MetricLabel>细粒度项目策略</MetricLabel>
                  <MetricValue>{projectPermissionCount}</MetricValue>
                </MetricCard>
              </OverviewGrid>
              {unscopedMembers.length > 0 && (
                <Alert
                  className="mb-4"
                  type="warning"
                  showIcon
                  message="成员项目范围待确认"
                  description="存在成员未选择可访问项目。生产环境建议明确项目范围，避免后续授权语义不清。"
                />
              )}
            </>
          );
        }}
      </Form.Item>
      <div className="d-grid grid-columns-2 g-4">
        <Form.Item
          label="管理员用户名"
          name="adminUsername"
          rules={[{ required: true }]}
        >
          <Input placeholder="admin" />
        </Form.Item>
        <Form.Item
          label="默认角色"
          name="defaultRole"
          rules={[{ required: true }]}
        >
          <Select options={[...ROLE_OPTIONS]} />
        </Form.Item>
        <Form.Item
          label="允许成员自助加入"
          name="allowSelfService"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
      </div>

      <Form.List name="members">
        {(fields, { add, remove }) => (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <div className="d-flex justify-space-between align-center">
              <Text strong>成员项目授权</Text>
              <Button
                size="small"
                onClick={() =>
                  add({
                    username: '',
                    displayName: '',
                    roles: ['analyst'],
                    projectIds: [],
                    projectPermissions: [],
                  })
                }
              >
                添加成员
              </Button>
            </div>
            {fields.map((field) => (
              <Card key={field.key} size="small" className="portal-panel">
                <div className="d-grid grid-columns-2 g-4">
                  <Form.Item
                    label="工号/用户名"
                    name={[field.name, 'username']}
                    rules={[{ required: true }]}
                  >
                    <Input placeholder="u0001" />
                  </Form.Item>
                  <Form.Item label="姓名" name={[field.name, 'displayName']}>
                    <Input placeholder="显示名称" />
                  </Form.Item>
                  <Form.Item
                    label="角色"
                    name={[field.name, 'roles']}
                    rules={[{ required: true }]}
                  >
                    <Select mode="multiple" options={[...ROLE_OPTIONS]} />
                  </Form.Item>
                  <Form.Item label="临时密码" name={[field.name, 'password']}>
                    <Input.Password placeholder="留空不修改" />
                  </Form.Item>
                  <Form.Item
                    label="可访问项目"
                    name={[field.name, 'projectIds']}
                  >
                    <Select
                      mode="multiple"
                      options={projectOptions}
                      placeholder="选择一个或多个项目"
                    />
                  </Form.Item>
                </div>
                <Form.List name={[field.name, 'projectPermissions']}>
                  {(permissionFields, permissionActions) => (
                    <Space
                      direction="vertical"
                      size={10}
                      style={{ width: '100%' }}
                    >
                      <div className="d-flex justify-space-between align-center">
                        <Text type="secondary">项目级细粒度权限</Text>
                        <Button
                          size="small"
                          htmlType="button"
                          onClick={() =>
                            permissionActions.add({
                              projectId: undefined,
                              functionalModules: ['dashboard', 'ask'],
                              modelIds: [],
                              llmProfile: '',
                            })
                          }
                        >
                          添加项目策略
                        </Button>
                      </div>
                      {permissionFields.map((permissionField) => (
                        <ProjectPermissionPanel key={permissionField.key}>
                          <div className="d-grid grid-columns-2 g-4">
                            <Form.Item
                              label="项目"
                              name={[permissionField.name, 'projectId']}
                              rules={[
                                { required: true, message: '请选择项目' },
                              ]}
                            >
                              <Select
                                options={projectOptions}
                                placeholder="选择项目"
                              />
                            </Form.Item>
                            <Form.Item
                              label="功能模块"
                              name={[permissionField.name, 'functionalModules']}
                            >
                              <Select
                                mode="multiple"
                                options={FUNCTIONAL_MODULE_OPTIONS}
                                placeholder="为空时继承角色与全局权限"
                              />
                            </Form.Item>
                            <Form.Item
                              label="可访问模型"
                              name={[permissionField.name, 'modelIds']}
                            >
                              <Select
                                mode="multiple"
                                options={modelOptions}
                                showSearch
                                optionFilterProp="searchText"
                                filterOption={filterModelOption}
                                placeholder="为空时继承全局/项目模型授权"
                              />
                            </Form.Item>
                            <Form.Item
                              label="LLM Profile"
                              name={[permissionField.name, 'llmProfile']}
                            >
                              <Input placeholder="为空时继承项目绑定" />
                            </Form.Item>
                          </div>
                          <Button
                            danger
                            size="small"
                            htmlType="button"
                            onClick={() =>
                              permissionActions.remove(permissionField.name)
                            }
                          >
                            移除项目策略
                          </Button>
                        </ProjectPermissionPanel>
                      ))}
                    </Space>
                  )}
                </Form.List>
                <Alert
                  className="my-3"
                  type="info"
                  showIcon
                  message="项目级细粒度权限会覆盖同一项目的角色默认入口"
                  description="项目策略可限定入口、模型范围和大模型 profile。"
                />
                <Button danger size="small" onClick={() => remove(field.name)}>
                  移除成员
                </Button>
              </Card>
            ))}
          </Space>
        )}
      </Form.List>
    </ConfigFormPanel>
  );
};

const PermissionPanel = () => {
  const modelOptions = useModelOptions();
  const [readiness, setReadiness] = useState<any>({ summary: {} });
  const [readinessLoading, setReadinessLoading] = useState(true);

  const loadReadiness = () => {
    setReadinessLoading(true);
    fetch('/api/config-center/data-access-readiness')
      .then((response) => response.json())
      .then((data) => {
        if (data.error) throw new Error(data.error);
        setReadiness(data || { summary: {} });
      })
      .catch((error) => {
        message.error(error.message || '数据权限验收加载失败');
        setReadiness({ summary: {} });
      })
      .finally(() => setReadinessLoading(false));
  };

  useEffect(() => {
    loadReadiness();
  }, []);

  const readinessSummary = readiness.summary || {};
  const readinessChecks = readiness.checks || [];

  return (
    <ConfigFormPanel
      namespace="permission"
      title="权限配置"
      tag="功能权限"
      description="角色入口、模型白名单和行列级数据权限。"
      initialValues={{
        roles: ROLE_OPTIONS.map((role) => role.value),
        functionalModules: [
          'ask',
          'modeling',
          'knowledge',
          'dashboard',
          'runtime',
          'settings',
        ],
        modelAuthorizationMode: 'allowlist',
        rowFilters: [],
        columnMasks: [],
      }}
    >
      <Form.Item shouldUpdate noStyle>
        {({ getFieldValue }) => {
          const roles = getFieldValue('roles') || [];
          const modules = getFieldValue('functionalModules') || [];
          const modelIds = getFieldValue('defaultModelIds') || [];
          const rowFilters = getFieldValue('rowFilters') || [];
          const columnMasks = getFieldValue('columnMasks') || [];
          const mode = getFieldValue('modelAuthorizationMode');
          return (
            <>
              <OverviewGrid className="mb-4">
                <MetricCard>
                  <MetricLabel>启用角色</MetricLabel>
                  <MetricValue>{roles.length}</MetricValue>
                </MetricCard>
                <MetricCard>
                  <MetricLabel>功能模块</MetricLabel>
                  <MetricValue>{modules.length}</MetricValue>
                </MetricCard>
                <MetricCard>
                  <MetricLabel>授权模式</MetricLabel>
                  <MetricValue>
                    {mode === 'allowlist' ? '白名单' : '默认允许'}
                  </MetricValue>
                </MetricCard>
                <MetricCard>
                  <MetricLabel>可访问模型</MetricLabel>
                  <MetricValue>{modelIds.length}</MetricValue>
                  {mode === 'allowlist' && modelIds.length === 0 && (
                    <Tag color="red" className="mt-2">
                      可能阻断问数
                    </Tag>
                  )}
                </MetricCard>
                <MetricCard>
                  <MetricLabel>行列策略</MetricLabel>
                  <MetricValue>
                    {rowFilters.length} / {columnMasks.length}
                  </MetricValue>
                </MetricCard>
              </OverviewGrid>
              {mode === 'allowlist' && modelIds.length === 0 && (
                <Alert
                  className="mb-4"
                  type="warning"
                  showIcon
                  message="白名单模式未选择数据模型"
                  description="请至少选择当前项目可问数的核心模型。"
                />
              )}
            </>
          );
        }}
      </Form.Item>
      <Alert
        className="mb-4"
        type="info"
        showIcon
        message="数据模型权限"
        description="控制当前项目默认可访问的数据模型。"
      />
      <Card size="small" className="portal-panel mb-4">
        <div className="d-flex justify-space-between align-center mb-3">
          <Space size={[6, 6]} wrap>
            <Text strong>数据权限上线验收</Text>
            <Tag color={dataAccessReadinessColor(readinessSummary.status)}>
              {readinessSummary.status || 'UNKNOWN'}
            </Tag>
            <Tag>等级 {readinessSummary.grade || '-'}</Tag>
            <Tag>
              {readinessSummary.passed || 0}/{readinessSummary.total || 0} 通过
            </Tag>
            {!!readinessSummary.warnings && (
              <Tag color="orange">警告 {readinessSummary.warnings}</Tag>
            )}
          </Space>
          <Button
            size="small"
            htmlType="button"
            loading={readinessLoading}
            onClick={loadReadiness}
          >
            重新验收
          </Button>
        </div>
        {readinessLoading ? (
          <Spin size="small" />
        ) : (
          <AcceptanceGrid>
            {readinessChecks.map((check: any) => (
              <ReadinessRow key={check.key}>
                <ReadinessIcon $ok={check.status === 'PASS'}>
                  {check.status === 'PASS' ? (
                    <CheckCircleOutlined />
                  ) : (
                    <ExclamationCircleOutlined />
                  )}
                </ReadinessIcon>
                <div>
                  <Space size={[6, 6]} wrap>
                    <Text strong>{check.label}</Text>
                    <Tag color={dataAccessReadinessColor(check.status)}>
                      {check.status === 'PASS'
                        ? '通过'
                        : check.status === 'WARNING'
                          ? '需关注'
                          : '缺失'}
                    </Tag>
                  </Space>
                  <div className="mt-1">
                    <Text type="secondary" className="text-xs">
                      {check.detail}
                    </Text>
                  </div>
                </div>
                <Tag color={dataAccessReadinessColor(check.status)}>
                  {check.status}
                </Tag>
              </ReadinessRow>
            ))}
          </AcceptanceGrid>
        )}
      </Card>
      <div className="d-grid grid-columns-2 g-4">
        <Form.Item label="启用角色" name="roles" rules={[{ required: true }]}>
          <Select mode="multiple" options={ROLE_OPTIONS} />
        </Form.Item>
        <Form.Item
          label="功能权限模块"
          name="functionalModules"
          rules={[{ required: true }]}
        >
          <Select mode="multiple" options={FUNCTIONAL_MODULE_OPTIONS} />
        </Form.Item>
        <Form.Item
          label="模型授权模式"
          name="modelAuthorizationMode"
          rules={[{ required: true }]}
        >
          <Select
            options={[
              { label: '白名单授权', value: 'allowlist' },
              { label: '默认允许，按需拒绝', value: 'denylist' },
            ]}
          />
        </Form.Item>
        <Form.Item label="默认可访问数据模型" name="defaultModelIds">
          <Select
            mode="multiple"
            placeholder="选择当前项目的数据模型"
            options={modelOptions}
            showSearch
            optionFilterProp="searchText"
            filterOption={filterModelOption}
          />
        </Form.Item>
      </div>
      <Alert
        className="my-4"
        type="info"
        showIcon
        message="行列级数据权限"
        description="行级过滤在查询前注入，字段脱敏在结果返回前应用。"
      />
      <Form.List name="rowFilters">
        {(fields, { add, remove }) => (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <div className="d-flex justify-space-between align-center">
              <Text strong>行级过滤策略</Text>
              <Button
                size="small"
                onClick={() => add({ modelKey: '', predicate: '' })}
              >
                添加策略
              </Button>
            </div>
            {fields.map((field) => (
              <Card key={field.key} size="small" className="portal-panel">
                <div className="d-grid grid-columns-2 g-4">
                  <Form.Item
                    label="模型 ID/名称"
                    name={[field.name, 'modelKey']}
                  >
                    <Input placeholder="例如 orders 或模型 ID" />
                  </Form.Item>
                  <Form.Item label="过滤条件" name={[field.name, 'predicate']}>
                    <Input placeholder="例如 region = ${user.region}" />
                  </Form.Item>
                </div>
                <Button danger size="small" onClick={() => remove(field.name)}>
                  移除策略
                </Button>
              </Card>
            ))}
          </Space>
        )}
      </Form.List>
      <Form.List name="columnMasks">
        {(fields, { add, remove }) => (
          <Space
            className="mt-4"
            direction="vertical"
            size={12}
            style={{ width: '100%' }}
          >
            <div className="d-flex justify-space-between align-center">
              <Text strong>字段脱敏策略</Text>
              <Button
                size="small"
                onClick={() =>
                  add({ modelKey: '', columnName: '', maskType: 'partial' })
                }
              >
                添加策略
              </Button>
            </div>
            {fields.map((field) => (
              <Card key={field.key} size="small" className="portal-panel">
                <div className="d-grid grid-columns-3 g-4">
                  <Form.Item
                    label="模型 ID/名称"
                    name={[field.name, 'modelKey']}
                  >
                    <Input placeholder="例如 customers" />
                  </Form.Item>
                  <Form.Item label="字段名" name={[field.name, 'columnName']}>
                    <Input placeholder="例如 phone" />
                  </Form.Item>
                  <Form.Item label="脱敏方式" name={[field.name, 'maskType']}>
                    <Select
                      options={[
                        { label: '部分遮罩', value: 'partial' },
                        { label: '哈希', value: 'hash' },
                        { label: '隐藏', value: 'redact' },
                      ]}
                    />
                  </Form.Item>
                </div>
                <Button danger size="small" onClick={() => remove(field.name)}>
                  移除策略
                </Button>
              </Card>
            ))}
          </Space>
        )}
      </Form.List>
    </ConfigFormPanel>
  );
};

const ProjectBindingPanel = () => {
  const [items, setItems] = useState<any[]>([]);
  const [runtimeManagerNodes, setRuntimeManagerNodes] = useState<any[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const llmItems = useConfigCenterList('/api/config-center/llms');

  const load = () => {
    setLoading(true);
    return Promise.all([
      fetch('/api/config-center/project-bindings').then((response) =>
        response.json(),
      ),
      fetch('/api/projects').then((response) => response.json()),
    ])
      .then(([bindingsResult, projectsResult]) => {
        const nextCurrentProjectId = projectsResult.currentProjectId || null;
        setCurrentProjectId(nextCurrentProjectId);
        setRuntimeManagerNodes(bindingsResult.runtimeManagerNodes || []);
        setItems(
          [...(bindingsResult.items || [])].sort((left, right) => {
            if (Number(left.projectId) === Number(nextCurrentProjectId)) {
              return -1;
            }
            if (Number(right.projectId) === Number(nextCurrentProjectId)) {
              return 1;
            }
            return Number(left.projectId) - Number(right.projectId);
          }),
        );
      })
      .catch(() => {
        setItems([]);
        setRuntimeManagerNodes([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const updateItem = (projectId: number, patch: any) => {
    setItems((previous) =>
      previous.map((item) =>
        item.projectId === projectId ? { ...item, ...patch } : item,
      ),
    );
  };

  const save = async () => {
    setSaving(true);
    try {
      const response = await fetch('/api/config-center/project-bindings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '保存失败');
      message.success('项目运行配置已保存');
      await load();
    } catch (error: any) {
      message.error(error.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6">
      <PlaceholderCard>
        <div className="d-flex justify-space-between align-center mb-4">
          <div>
            <Tag color="blue">大模型路由</Tag>
            <Title level={4} className="mt-3 mb-2">
              项目运行绑定
            </Title>
            <Paragraph type="secondary" className="mb-0">
              按项目配置问数、图表和总结使用的大模型，指定深度分析容器优先落在哪个运行节点，并为智能报表绑定
              Superset dataset/database 目标。
            </Paragraph>
          </div>
          <Button type="primary" loading={saving} onClick={save}>
            保存绑定
          </Button>
        </div>
        <Table
          loading={loading}
          rowKey={(row: any) => row.projectId}
          dataSource={items}
          pagination={false}
          columns={[
            {
              title: '项目',
              render: (_, row: any) => (
                <div>
                  <Text strong>{row.projectName}</Text>
                  {Number(row.projectId) === Number(currentProjectId) && (
                    <Tag color="blue" className="ml-2">
                      当前项目
                    </Tag>
                  )}
                  <div className="gray-6 text-sm">{row.datasourceType}</div>
                </div>
              ),
            },
            {
              title: '数据源配置',
              render: (_, row: any) => (
                <div>
                  <Text>
                    {row.datasourceName ||
                      row.datasourceKey ||
                      '未找到数据源配置'}
                  </Text>
                  <div className="mt-1">
                    <Space size={[4, 4]} wrap>
                      <Tag color={row.datasourceConfigExists ? 'green' : 'red'}>
                        {row.datasourceConfigExists ? '已配置' : '缺失'}
                      </Tag>
                      {row.datasourceKey && (
                        <Tag color="default">{row.datasourceKey}</Tag>
                      )}
                    </Space>
                  </div>
                </div>
              ),
            },
            {
              title: '大模型配置',
              render: (_, row: any) => (
                <Select
                  style={{ minWidth: 180 }}
                  value={row.llmProfile || 'default_generation'}
                  options={llmItems.map((item) => ({
                    label: `${item.key} · ${item.value?.model || '-'}`,
                    value: item.key,
                  }))}
                  onChange={(value) =>
                    updateItem(row.projectId, { llmProfile: value })
                  }
                />
              ),
            },
            {
              title: 'Superset 目标',
              render: (_, row: any) => (
                <div style={{ minWidth: 240 }}>
                  <Space
                    direction="vertical"
                    size={8}
                    style={{ width: '100%' }}
                  >
                    <Space size={8} wrap>
                      <Input
                        style={{ width: 96 }}
                        value={row.supersetTarget?.datasetId || ''}
                        placeholder="Dataset ID"
                        onChange={(event) =>
                          updateItem(row.projectId, {
                            supersetTarget: {
                              ...(row.supersetTarget || {}),
                              datasetId: event.target.value,
                            },
                          })
                        }
                      />
                      <Input
                        style={{ width: 104 }}
                        value={row.supersetTarget?.databaseId || ''}
                        placeholder="Database ID"
                        onChange={(event) =>
                          updateItem(row.projectId, {
                            supersetTarget: {
                              ...(row.supersetTarget || {}),
                              databaseId: event.target.value,
                            },
                          })
                        }
                      />
                    </Space>
                    <Input
                      value={row.supersetTarget?.datasetName || ''}
                      placeholder="可选：dataset 名称"
                      onChange={(event) =>
                        updateItem(row.projectId, {
                          supersetTarget: {
                            ...(row.supersetTarget || {}),
                            datasetName: event.target.value,
                          },
                        })
                      }
                    />
                    <Space size={[4, 4]} wrap>
                      <Tag color={row.supersetConfigured ? 'green' : 'default'}>
                        {row.supersetConfigured ? '已配置' : '未配置'}
                      </Tag>
                      {row.supersetTarget?.datasetId ? (
                        <Tag color="default">
                          dataset:{row.supersetTarget.datasetId}
                        </Tag>
                      ) : null}
                      {row.supersetTarget?.databaseId ? (
                        <Tag color="default">
                          database:{row.supersetTarget.databaseId}
                        </Tag>
                      ) : null}
                    </Space>
                  </Space>
                </div>
              ),
            },
            {
              title: '运行节点',
              render: (_, row: any) => {
                const nodeKey =
                  row.runtimePlacement?.mode === 'node'
                    ? row.runtimePlacement?.nodeKey || row.runtimeManagerNodeKey
                    : '';
                const placementStatus = row.runtimePlacementStatus || {};
                const statusColor =
                  placementStatus.status === 'ready'
                    ? 'green'
                    : placementStatus.status === 'missing' ||
                        placementStatus.status === 'disabled'
                      ? 'red'
                      : 'default';
                const statusText =
                  placementStatus.status === 'ready'
                    ? placementStatus.nodeLabel || nodeKey
                    : placementStatus.status === 'missing'
                      ? '节点缺失'
                      : placementStatus.status === 'disabled'
                        ? '节点停用'
                        : '自动';
                return (
                  <div>
                    <Select
                      style={{ minWidth: 200 }}
                      value={nodeKey || ''}
                      options={[
                        { label: '自动（默认节点）', value: '' },
                        ...runtimeManagerNodes
                          .filter((node) => node.enabled !== false)
                          .map((node) => ({
                            label: `${node.label || node.key}${node.default ? ' · 默认' : ''}`,
                            value: node.key,
                          })),
                      ]}
                      onChange={(value) =>
                        updateItem(row.projectId, {
                          runtimeManagerNodeKey: value,
                          runtimePlacement: value
                            ? { mode: 'node', nodeKey: value }
                            : { mode: 'auto', nodeKey: '' },
                        })
                      }
                    />
                    <Space size={[4, 4]} wrap className="mt-1">
                      <Tag color={statusColor}>{statusText}</Tag>
                      <Text type="secondary" className="text-sm">
                        {nodeKey ? `固定到 ${nodeKey}` : '跟随平台默认运行节点'}
                      </Text>
                    </Space>
                  </div>
                );
              },
            },
          ]}
        />
      </PlaceholderCard>
    </div>
  );
};

const mcpStatusOptions = [
  { label: '可用', value: 'ready' },
  { label: '暂无数据', value: 'empty' },
  { label: '缺失', value: 'missing' },
  { label: '已停用', value: 'disabled' },
  { label: '测试中', value: 'testing' },
  { label: '异常', value: 'error' },
];

const mcpTypeOptions = [
  { label: '元数据', value: 'metadata' },
  { label: '业务术语', value: 'business_terms' },
  { label: 'SQL 案例', value: 'sql_pairs' },
  { label: '数据源', value: 'datasource' },
  { label: 'Skill', value: 'skill' },
  { label: '工具包', value: 'toolkit' },
  { label: '外部 MCP', value: 'external' },
];

const mcpTransportOptions = [
  { label: '内部', value: 'internal' },
  { label: 'HTTP', value: 'http' },
  { label: 'SSE', value: 'sse' },
  { label: 'STDIO', value: 'stdio' },
];

const mcpAuthOptions = [
  { label: '平台托管', value: 'managed' },
  { label: '无认证', value: 'none' },
  { label: 'Bearer', value: 'bearer' },
  { label: '密钥引用', value: 'secretRef' },
  { label: 'OAuth', value: 'oauth' },
];

const mcpValidationOptions = [
  { label: '未验收', value: 'untested' },
  { label: '通过', value: 'passed' },
  { label: '警告', value: 'warning' },
  { label: '失败', value: 'failed' },
];

const mcpStatusTag = (status: string) => {
  const color =
    status === 'ready'
      ? 'green'
      : status === 'missing' || status === 'error'
        ? 'red'
        : status === 'testing'
          ? 'blue'
          : status === 'disabled'
            ? 'default'
            : 'gold';
  const label =
    mcpStatusOptions.find((option) => option.value === status)?.label ||
    status ||
    '-';
  return <Tag color={color}>{label}</Tag>;
};

const mcpValidationStatusTag = (status: string) => {
  const color =
    status === 'passed'
      ? 'green'
      : status === 'failed'
        ? 'red'
        : status === 'warning'
          ? 'orange'
          : 'default';
  const label =
    mcpValidationOptions.find((option) => option.value === status)?.label ||
    status ||
    '未验收';
  return <Tag color={color}>{label}</Tag>;
};

const authNeedsSecretRef = (authType?: string) =>
  ['bearer', 'secretRef', 'oauth'].includes(String(authType || ''));

const mcpCredentialTag = (row: any) => {
  if (!authNeedsSecretRef(row.authType)) {
    return <Tag>无需凭据</Tag>;
  }
  const status = row.credentialStatus?.status;
  if (status === 'resolved') return <Tag color="green">凭据已解析</Tag>;
  if (status === 'missing') return <Tag color="red">缺少凭据</Tag>;
  if (status === 'unresolved') return <Tag color="orange">凭据未解析</Tag>;
  if (status === 'unsupported') return <Tag color="red">引用不支持</Tag>;
  return row.secretRef ? (
    <Tag color="orange">待校验凭据</Tag>
  ) : (
    <Tag color="red">缺少凭据</Tag>
  );
};

const isInternalMcpRow = (row: any) =>
  row.transport === 'internal' ||
  String(row.endpoint || '').startsWith('internal://askdata/') ||
  String(row.endpoint || '').startsWith('internal://askone/');

const isRuntimeLoadableMcpRow = (row: any) => {
  if (
    row.enabled === false ||
    ['disabled', 'missing', 'error'].includes(row.status)
  ) {
    return false;
  }
  if (row.validationStatus === 'failed') return false;
  if (
    !isInternalMcpRow(row) &&
    !['passed', 'warning'].includes(row.validationStatus)
  ) {
    return false;
  }
  if (!authNeedsSecretRef(row.authType)) return true;
  return row.credentialStatus?.status === 'resolved';
};

const validationStatusColor = (status?: string) => {
  if (status === 'passed') return 'green';
  if (status === 'failed') return 'red';
  if (status === 'warning') return 'orange';
  return 'default';
};

const validationCheckStatusColor = (status?: string) => {
  if (status === 'passed') return 'green';
  if (status === 'failed') return 'red';
  if (status === 'warning') return 'orange';
  return 'default';
};

const ProjectMcpValidationReport = ({ server }: { server: any }) => {
  const report = server.validationReport || {};
  const checks = Array.isArray(report.checks) ? report.checks : [];
  const tools = Array.isArray(report.tools) ? report.tools : [];
  const credential = server.credentialStatus || report.credentialStatus;
  const hasReport =
    checks.length ||
    tools.length ||
    credential ||
    server.lastValidatedAt ||
    server.validationStatus;

  if (!hasReport) return null;

  return (
    <ValidationReportShell>
      <ValidationReportHeader>
        <Space size={[6, 6]} wrap>
          <Text strong>验收报告</Text>
          <Tag color={validationStatusColor(server.validationStatus)}>
            {mcpValidationOptions.find(
              (option) => option.value === server.validationStatus,
            )?.label ||
              server.validationStatus ||
              '未验收'}
          </Tag>
          {report.durationMs !== undefined && (
            <Tag>耗时 {formatDuration(report.durationMs)}</Tag>
          )}
          {server.lastValidatedAt && (
            <Tag>{new Date(server.lastValidatedAt).toLocaleString()}</Tag>
          )}
        </Space>
        {server.lastValidatedBy && (
          <Text type="secondary" className="text-xs">
            {server.lastValidatedBy}
          </Text>
        )}
      </ValidationReportHeader>
      <div className="p-3">
        {credential && (
          <Alert
            className="mb-3"
            type={
              credential.status === 'resolved' ||
              credential.status === 'not_required'
                ? 'success'
                : credential.status === 'missing' ||
                    credential.status === 'unsupported'
                  ? 'error'
                  : 'warning'
            }
            showIcon
            message="凭据解析"
            description={
              <Space size={[6, 6]} wrap>
                {mcpCredentialTag(server)}
                <Text>{credential.message}</Text>
                {credential.envName && <Tag>{credential.envName}</Tag>}
              </Space>
            }
          />
        )}
        {checks.length > 0 ? (
          <ReadinessList>
            {checks.map((check: any, index: number) => (
              <ReadinessRow key={`${check.name || 'check'}-${index}`}>
                <ReadinessIcon $ok={check.status === 'passed'}>
                  {check.status === 'passed' ? (
                    <CheckCircleOutlined />
                  ) : (
                    <ExclamationCircleOutlined />
                  )}
                </ReadinessIcon>
                <div>
                  <Text strong>{check.name || `检查项 ${index + 1}`}</Text>
                  <div className="mt-1">
                    <Text type="secondary" className="text-sm">
                      {check.message || '-'}
                    </Text>
                  </div>
                  {check.sampleSize !== undefined && (
                    <Tag className="mt-2">样本 {check.sampleSize}</Tag>
                  )}
                </div>
                <Tag color={validationCheckStatusColor(check.status)}>
                  {check.status || '-'}
                </Tag>
              </ReadinessRow>
            ))}
          </ReadinessList>
        ) : (
          <Empty description="暂无检查项" />
        )}
        {tools.length > 0 && (
          <div className="mt-3">
            <Text strong>发现工具</Text>
            <div className="mt-2">
              <Space size={[4, 4]} wrap>
                {tools.map((tool: string) => (
                  <Tag key={tool}>{tool}</Tag>
                ))}
              </Space>
            </div>
          </div>
        )}
        <Collapse className="mt-3" ghost>
          <Collapse.Panel header="原始报告" key="raw">
            <RuntimeLogBlock>
              {renderJson({
                validationStatus: server.validationStatus,
                lastValidatedAt: server.lastValidatedAt,
                lastValidatedBy: server.lastValidatedBy,
                credentialStatus: credential,
                validationReport: report,
              })}
            </RuntimeLogBlock>
          </Collapse.Panel>
        </Collapse>
      </div>
    </ValidationReportShell>
  );
};

const ProjectMcpPanel = () => {
  const [items, setItems] = useState<any[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<number | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [validatingKey, setValidatingKey] = useState('');

  const sortItems = (
    nextItems: any[],
    nextCurrentProjectId = currentProjectId,
  ) =>
    [...(nextItems || [])].sort((left, right) => {
      if (Number(left.projectId) === Number(nextCurrentProjectId)) {
        return -1;
      }
      if (Number(right.projectId) === Number(nextCurrentProjectId)) {
        return 1;
      }
      return Number(left.projectId) - Number(right.projectId);
    });

  const load = () => {
    setLoading(true);
    return Promise.all([
      fetch('/api/config-center/project-mcps').then((response) =>
        response.json(),
      ),
      fetch('/api/projects').then((response) => response.json()),
    ])
      .then(([mcpResult, projectResult]) => {
        if (mcpResult.error) throw new Error(mcpResult.error);
        const nextCurrentProjectId = projectResult.currentProjectId || null;
        setCurrentProjectId(nextCurrentProjectId);
        setSelectedProjectId((previous) => previous || nextCurrentProjectId);
        setItems(sortItems(mcpResult.items || [], nextCurrentProjectId));
      })
      .catch((error) => {
        message.error(error.message || '项目 MCP 清单加载失败');
        setItems([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const visibleItems = selectedProjectId
    ? items.filter(
        (project) => Number(project.projectId) === Number(selectedProjectId),
      )
    : items;
  const rows = visibleItems.flatMap((project) =>
    (project.servers || []).map((server: any) => ({
      ...server,
      isCurrentProject: Number(project.projectId) === Number(currentProjectId),
      projectId: project.projectId,
      projectName: project.projectName,
      datasourceType: project.datasourceType,
      datasourceKey: project.datasourceKey,
      llmProfile: project.llmProfile,
      generatedAt: project.generatedAt,
      updatedAt: project.updatedAt,
    })),
  );

  const updateServer = (
    projectId: number,
    serverKey: string,
    patch: Record<string, any>,
  ) => {
    setEditing(true);
    setItems((previous) =>
      previous.map((project) => {
        if (Number(project.projectId) !== Number(projectId)) return project;
        return {
          ...project,
          servers: (project.servers || []).map((server: any) =>
            server.key === serverKey ? { ...server, ...patch } : server,
          ),
        };
      }),
    );
  };

  const addServer = (
    project: any,
    type: 'external' | 'skill' | 'toolkit' = 'external',
  ) => {
    const projectId = Number(project.projectId);
    const timestamp = Date.now().toString(36);
    const defaults = {
      external: {
        key: `askdata-project-${projectId}-external-${timestamp}`,
        name: '外部 MCP',
        endpoint: '',
        transport: 'http',
        authType: 'secretRef',
        toolNames: [],
        skillNames: [],
      },
      skill: {
        key: `askdata-project-${projectId}-skill-${timestamp}`,
        name: '自定义 Skill',
        endpoint: `internal://askone/skills/custom-${timestamp}`,
        transport: 'internal',
        authType: 'managed',
        toolNames: [],
        skillNames: [`custom-${timestamp}`],
      },
      toolkit: {
        key: `askdata-project-${projectId}-toolkit-${timestamp}`,
        name: '工具包',
        endpoint: '',
        transport: 'http',
        authType: 'secretRef',
        toolNames: [],
        skillNames: [],
      },
    }[type];
    setEditing(true);
    setItems((previous) =>
      previous.map((item) => {
        if (Number(item.projectId) !== projectId) return item;
        return {
          ...item,
          servers: [
            ...(item.servers || []),
            {
              ...defaults,
              type,
              enabled: false,
              status: 'testing',
              secretRef: '',
              resourceCount: 0,
              validationStatus: 'untested',
              validationReport: {},
              lastValidatedAt: '',
              lastValidatedBy: '',
              description: '',
            },
          ],
        };
      }),
    );
  };

  const removeServer = (projectId: number, serverKey: string) => {
    setEditing(true);
    setItems((previous) =>
      previous.map((project) => {
        if (Number(project.projectId) !== Number(projectId)) return project;
        return {
          ...project,
          servers: (project.servers || []).filter(
            (server: any) => server.key !== serverKey,
          ),
        };
      }),
    );
  };

  const save = async () => {
    const duplicateKeys = items.flatMap((project) => {
      const seen = new Set<string>();
      const duplicates = new Set<string>();
      (project.servers || []).forEach((server: any) => {
        if (seen.has(server.key)) duplicates.add(server.key);
        seen.add(server.key);
      });
      return Array.from(duplicates).map(
        (key) => `${project.projectName || project.projectId}: ${key}`,
      );
    });
    if (duplicateKeys.length) {
      message.error(`MCP Key 重复：${duplicateKeys.slice(0, 3).join('、')}`);
      return;
    }
    const missingSecretRefs = rows.filter(
      (row: any) =>
        row.enabled !== false &&
        authNeedsSecretRef(row.authType) &&
        !row.secretRef,
    );
    if (missingSecretRefs.length) {
      message.error(
        `请补齐密钥引用：${missingSecretRefs
          .slice(0, 3)
          .map((row: any) => row.name || row.key)
          .join('、')}`,
      );
      return;
    }
    setSaving(true);
    try {
      const response = await fetch('/api/config-center/project-mcps', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map((item) => ({
            projectId: item.projectId,
            servers: item.servers || [],
          })),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || '保存项目 MCP 失败');
      message.success('项目 MCP 配置已保存');
      setEditing(false);
      setItems(sortItems(body.items || items));
    } catch (error: any) {
      message.error(error.message || '保存项目 MCP 失败');
    } finally {
      setSaving(false);
    }
  };

  const patchServer = (
    projectId: number,
    serverKey: string,
    patch: Record<string, any>,
  ) => {
    setItems((previous) =>
      previous.map((project) => {
        if (Number(project.projectId) !== Number(projectId)) return project;
        return {
          ...project,
          servers: (project.servers || []).map((server: any) =>
            server.key === serverKey ? { ...server, ...patch } : server,
          ),
        };
      }),
    );
  };

  const validateServer = async (projectId: number, serverKey: string) => {
    const runtimeKey = `${projectId}:${serverKey}`;
    setValidatingKey(runtimeKey);
    try {
      const response = await fetch('/api/config-center/project-mcps/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, serverKey }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'MCP 验收失败');
      patchServer(projectId, serverKey, body.server || {});
      if (body.validation?.status === 'failed') {
        message.error('MCP 验收未通过');
      } else if (body.validation?.status === 'warning') {
        message.warning('MCP 验收存在警告');
      } else {
        message.success('MCP 验收通过');
      }
    } catch (error: any) {
      message.error(error.message || 'MCP 验收失败');
    } finally {
      setValidatingKey('');
    }
  };

  const enabledRows = rows.filter((row: any) => row.enabled !== false);
  const externalRows = rows.filter((row: any) =>
    ['external', 'skill', 'toolkit'].includes(row.type),
  );
  const passedValidationCount = rows.filter(
    (row: any) => row.validationStatus === 'passed',
  ).length;
  const attentionValidationCount = rows.filter((row: any) =>
    ['failed', 'warning', 'untested'].includes(row.validationStatus),
  ).length;
  const credentialRefCount = rows.filter(
    (row: any) => authNeedsSecretRef(row.authType) && row.secretRef,
  ).length;
  const missingCredentialCount = enabledRows.filter(
    (row: any) => authNeedsSecretRef(row.authType) && !row.secretRef,
  ).length;
  const unresolvedCredentialCount = enabledRows.filter(
    (row: any) =>
      authNeedsSecretRef(row.authType) &&
      row.secretRef &&
      row.credentialStatus?.status !== 'resolved',
  ).length;
  const runtimeLoadableRows = enabledRows.filter(isRuntimeLoadableMcpRow);
  const runtimeBlockedRows = enabledRows.filter(
    (row: any) => !isRuntimeLoadableMcpRow(row),
  );

  return (
    <div className="p-6">
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <PlaceholderCard>
          <div className="d-flex justify-space-between align-center mb-4">
            <div>
              <Tag color="blue">项目级</Tag>
              <Title level={4} className="mt-3 mb-2">
                项目 MCP 与 Skill 清单
              </Title>
              <Paragraph type="secondary" className="mb-0">
                项目级 MCP、Skill、工具包和验收状态。
              </Paragraph>
            </div>
            <Space>
              <Select
                style={{ minWidth: 240 }}
                value={selectedProjectId || undefined}
                placeholder="选择项目"
                options={items.map((project) => ({
                  label: `${project.projectName} · #${project.projectId}`,
                  value: Number(project.projectId),
                }))}
                onChange={(value) => setSelectedProjectId(Number(value))}
              />
              <Button onClick={() => setSelectedProjectId(null)}>
                全部项目
              </Button>
              <Button icon={<ReloadOutlined />} onClick={load}>
                刷新
              </Button>
              {editing ? (
                <>
                  <Button
                    onClick={() => {
                      setEditing(false);
                      load();
                    }}
                  >
                    取消
                  </Button>
                  <Button type="primary" loading={saving} onClick={save}>
                    保存配置
                  </Button>
                </>
              ) : (
                <Button type="primary" onClick={() => setEditing(true)}>
                  编辑清单
                </Button>
              )}
            </Space>
          </div>
          <OverviewGrid>
            <MetricCard>
              <MetricLabel>项目数</MetricLabel>
              <MetricValue>{visibleItems.length}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>MCP / Skill</MetricLabel>
              <MetricValue>{rows.length}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>已启用</MetricLabel>
              <MetricValue>{enabledRows.length}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>可用</MetricLabel>
              <MetricValue>
                {rows.filter((row: any) => row.status === 'ready').length}
              </MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>外部能力</MetricLabel>
              <MetricValue>{externalRows.length}</MetricValue>
            </MetricCard>
            <MetricCard>
              <MetricLabel>验收通过</MetricLabel>
              <MetricValue>{passedValidationCount}</MetricValue>
              {attentionValidationCount > 0 && (
                <Tag className="mt-2" color="orange">
                  {attentionValidationCount} 项待处理
                </Tag>
              )}
            </MetricCard>
            <MetricCard>
              <MetricLabel>凭据引用</MetricLabel>
              <MetricValue>{credentialRefCount}</MetricValue>
              {missingCredentialCount > 0 && (
                <Tag className="mt-2" color="red">
                  {missingCredentialCount} 项缺失
                </Tag>
              )}
              {!missingCredentialCount && unresolvedCredentialCount > 0 && (
                <Tag className="mt-2" color="orange">
                  {unresolvedCredentialCount} 项未解析
                </Tag>
              )}
            </MetricCard>
            <MetricCard>
              <MetricLabel>运行时可加载</MetricLabel>
              <MetricValue>{runtimeLoadableRows.length}</MetricValue>
              {runtimeBlockedRows.length > 0 && (
                <Tag className="mt-2" color="orange">
                  {runtimeBlockedRows.length} 项阻断
                </Tag>
              )}
            </MetricCard>
          </OverviewGrid>
          {runtimeBlockedRows.length > 0 && (
            <Alert
              className="mt-4"
              type="warning"
              showIcon
              message="部分 MCP / Skill 不会进入运行时"
              description="需完成验收并解析凭据后才会加载。"
            />
          )}
        </PlaceholderCard>

        {editing && (
          <PlaceholderCard>
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
              <Alert
                type="info"
                showIcon
                message="项目能力治理"
                description="按项目启停内置 MCP、Skill 和外部能力。"
              />
              <Collapse
                defaultActiveKey={[
                  String(
                    selectedProjectId ||
                      currentProjectId ||
                      items[0]?.projectId ||
                      '',
                  ),
                ]}
              >
                {visibleItems.map((project) => (
                  <Collapse.Panel
                    key={String(project.projectId)}
                    header={`${project.projectName} · #${project.projectId}`}
                    extra={
                      <Space>
                        <Button
                          size="small"
                          onClick={(event) => {
                            event.stopPropagation();
                            addServer(project, 'external');
                          }}
                        >
                          新增 MCP
                        </Button>
                        <Button
                          size="small"
                          onClick={(event) => {
                            event.stopPropagation();
                            addServer(project, 'skill');
                          }}
                        >
                          新增 Skill
                        </Button>
                        <Button
                          size="small"
                          onClick={(event) => {
                            event.stopPropagation();
                            addServer(project, 'toolkit');
                          }}
                        >
                          新增工具包
                        </Button>
                      </Space>
                    }
                  >
                    <Space
                      direction="vertical"
                      size={14}
                      style={{ width: '100%' }}
                    >
                      {(project.servers || []).map((server: any) => (
                        <div
                          key={server.key}
                          className="portal-panel"
                          style={{
                            border: '1px solid var(--portal-border)',
                            borderRadius: 8,
                            padding: 14,
                          }}
                        >
                          <div className="d-flex justify-space-between align-center mb-3">
                            <Space size={[6, 6]} wrap>
                              <Text strong>{server.name}</Text>
                              {mcpStatusTag(server.status)}
                              {mcpValidationStatusTag(server.validationStatus)}
                              <Tag>{server.type}</Tag>
                              {mcpCredentialTag(server)}
                            </Space>
                            <Space>
                              <Button
                                size="small"
                                loading={
                                  validatingKey ===
                                  `${project.projectId}:${server.key}`
                                }
                                onClick={() =>
                                  validateServer(project.projectId, server.key)
                                }
                              >
                                验收
                              </Button>
                              <Text type="secondary">启用</Text>
                              <Switch
                                checked={server.enabled !== false}
                                onChange={(checked) =>
                                  updateServer(project.projectId, server.key, {
                                    enabled: checked,
                                    status: checked ? 'testing' : 'disabled',
                                  })
                                }
                              />
                              {['external', 'skill', 'toolkit'].includes(
                                server.type,
                              ) && (
                                <Button
                                  danger
                                  size="small"
                                  onClick={() =>
                                    removeServer(project.projectId, server.key)
                                  }
                                >
                                  移除
                                </Button>
                              )}
                            </Space>
                          </div>
                          <div className="d-grid grid-columns-3 g-4">
                            <Input
                              addonBefore="Key"
                              value={server.key}
                              onChange={(event) =>
                                updateServer(project.projectId, server.key, {
                                  key: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="名称"
                              value={server.name}
                              onChange={(event) =>
                                updateServer(project.projectId, server.key, {
                                  name: event.target.value,
                                })
                              }
                            />
                            <Select
                              value={server.type}
                              options={mcpTypeOptions}
                              onChange={(value) =>
                                updateServer(project.projectId, server.key, {
                                  type: value,
                                })
                              }
                            />
                            <Select
                              value={server.status}
                              options={mcpStatusOptions}
                              onChange={(value) =>
                                updateServer(project.projectId, server.key, {
                                  status: value,
                                  enabled: value !== 'disabled',
                                })
                              }
                            />
                            <Select
                              value={server.transport}
                              options={mcpTransportOptions}
                              onChange={(value) =>
                                updateServer(project.projectId, server.key, {
                                  transport: value,
                                })
                              }
                            />
                            <Select
                              value={server.authType}
                              options={mcpAuthOptions}
                              onChange={(value) =>
                                updateServer(project.projectId, server.key, {
                                  authType: value,
                                })
                              }
                            />
                            <Input
                              addonBefore="端点"
                              value={server.endpoint}
                              onChange={(event) =>
                                updateServer(project.projectId, server.key, {
                                  endpoint: event.target.value,
                                })
                              }
                            />
                            <Input
                              addonBefore="密钥引用"
                              value={server.secretRef}
                              onChange={(event) =>
                                updateServer(project.projectId, server.key, {
                                  secretRef: event.target.value,
                                })
                              }
                            />
                            <Select
                              value={server.validationStatus}
                              options={mcpValidationOptions}
                              onChange={(value) =>
                                updateServer(project.projectId, server.key, {
                                  validationStatus: value,
                                })
                              }
                            />
                            <Input
                              addonBefore={
                                server.type === 'skill' ? 'Skill' : '工具'
                              }
                              value={
                                server.type === 'skill'
                                  ? (server.skillNames || []).join(', ')
                                  : (server.toolNames || []).join(', ')
                              }
                              onChange={(event) => {
                                const names = event.target.value
                                  .split(',')
                                  .map((item) => item.trim())
                                  .filter(Boolean);
                                updateServer(project.projectId, server.key, {
                                  ...(server.type === 'skill'
                                    ? { skillNames: names }
                                    : { toolNames: names }),
                                });
                              }}
                            />
                            <Input
                              addonBefore="资源"
                              type="number"
                              min={0}
                              value={server.resourceCount}
                              onChange={(event) =>
                                updateServer(project.projectId, server.key, {
                                  resourceCount:
                                    Number(event.target.value) || 0,
                                })
                              }
                            />
                          </div>
                          <Input.TextArea
                            className="mt-3"
                            rows={server.type === 'skill' ? 4 : 2}
                            placeholder={
                              server.type === 'skill'
                                ? '填写这个 Skill 的触发场景和执行约束；自定义 Skill 会用这里的内容生成 SKILL.md'
                                : '填写能力说明、使用边界或验收备注'
                            }
                            value={server.description}
                            onChange={(event) =>
                              updateServer(project.projectId, server.key, {
                                description: event.target.value,
                              })
                            }
                          />
                          <div className="mt-3">
                            <ProjectMcpValidationReport server={server} />
                          </div>
                        </div>
                      ))}
                    </Space>
                  </Collapse.Panel>
                ))}
              </Collapse>
            </Space>
          </PlaceholderCard>
        )}

        <PlaceholderCard>
          <Table
            loading={loading}
            rowKey={(row: any) => `${row.projectId}-${row.key}`}
            dataSource={rows}
            pagination={false}
            scroll={{ x: 1540 }}
            tableLayout="fixed"
            expandable={{
              expandedRowRender: (row: any) => (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <ProjectMcpValidationReport server={row} />
                  <RuntimeLogBlock>
                    {renderJson({
                      key: row.key,
                      type: row.type,
                      endpoint: row.endpoint,
                      transport: row.transport,
                      authType: row.authType,
                      secretRef: row.secretRef,
                      credentialStatus: row.credentialStatus,
                      skillNames: row.skillNames,
                      generatedAt: row.generatedAt,
                      updatedAt: row.updatedAt,
                    })}
                  </RuntimeLogBlock>
                </Space>
              ),
            }}
            columns={[
              {
                title: '项目',
                width: 220,
                render: (_, row: any) => (
                  <div>
                    <Text strong>{row.projectName}</Text>
                    {row.isCurrentProject && (
                      <Tag color="blue" className="ml-2">
                        当前项目
                      </Tag>
                    )}
                    <div className="gray-6 text-sm">
                      #{row.projectId} · {row.datasourceType}
                    </div>
                  </div>
                ),
              },
              {
                title: 'MCP / Skill',
                width: 240,
                render: (_, row: any) => (
                  <div>
                    <Text strong>{row.name}</Text>
                    <div className="gray-6 text-sm">{row.key}</div>
                    <Space size={[4, 4]} wrap className="mt-1">
                      <Tag>{row.type}</Tag>
                      <Tag>{row.transport}</Tag>
                      <Tag>{row.authType}</Tag>
                    </Space>
                  </div>
                ),
              },
              {
                title: '启用',
                width: 90,
                render: (_, row: any) => (
                  <Tag color={row.enabled !== false ? 'green' : 'default'}>
                    {row.enabled !== false ? '启用' : '停用'}
                  </Tag>
                ),
              },
              {
                title: '状态',
                width: 110,
                render: (_, row: any) => mcpStatusTag(row.status),
              },
              {
                title: '资源数',
                dataIndex: 'resourceCount',
                width: 90,
              },
              {
                title: '工具 / Skill',
                width: 240,
                render: (_, row: any) => (
                  <Space size={[4, 4]} wrap>
                    {(row.toolNames || []).map((tool: string) => (
                      <Tag key={tool}>{tool}</Tag>
                    ))}
                    {(row.skillNames || []).map((skill: string) => (
                      <Tag color="purple" key={skill}>
                        {skill}
                      </Tag>
                    ))}
                  </Space>
                ),
              },
              {
                title: '端点',
                width: 300,
                render: (_, row: any) => (
                  <div className="text-sm">
                    <Text ellipsis title={row.endpoint || '-'}>
                      {row.endpoint || '-'}
                    </Text>
                    <div className="gray-6">
                      <Space size={[4, 4]} wrap>
                        {mcpValidationStatusTag(row.validationStatus)}
                        {mcpCredentialTag(row)}
                        {isRuntimeLoadableMcpRow(row) ? (
                          <Tag color="green">运行时加载</Tag>
                        ) : (
                          <Tag color="orange">运行时阻断</Tag>
                        )}
                        {row.lastValidatedAt && (
                          <span>
                            {new Date(row.lastValidatedAt).toLocaleString()}
                          </span>
                        )}
                      </Space>
                    </div>
                  </div>
                ),
              },
              {
                title: '大模型配置',
                dataIndex: 'llmProfile',
                width: 150,
              },
              {
                title: '说明',
                dataIndex: 'description',
                width: 280,
                render: (value: string) => (
                  <Text ellipsis title={value || '-'}>
                    {value || '-'}
                  </Text>
                ),
              },
              {
                title: '操作',
                width: 100,
                render: (_, row: any) => (
                  <Button
                    size="small"
                    loading={validatingKey === `${row.projectId}:${row.key}`}
                    onClick={() => validateServer(row.projectId, row.key)}
                  >
                    验收
                  </Button>
                ),
              },
            ]}
          />
        </PlaceholderCard>
      </Space>
    </div>
  );
};

const AppearancePanel = () => (
  <ConfigFormPanel
    namespace="ui"
    title="外观设置"
    tag="品牌展示"
    description="统一平台名称、主题色和默认入口。"
    initialValues={{
      productName: 'AskOne',
      primaryColor: '#1677ff',
      landingPage: '/home',
      locale: 'zh-CN',
    }}
  >
    <div className="d-grid grid-columns-2 g-4">
      <Form.Item
        label="平台名称"
        name="productName"
        rules={[{ required: true }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="主题色"
        name="primaryColor"
        rules={[{ required: true }]}
      >
        <Input />
      </Form.Item>
      <Form.Item
        label="默认入口"
        name="landingPage"
        rules={[{ required: true }]}
      >
        <Input />
      </Form.Item>
      <Form.Item label="默认语言" name="locale" rules={[{ required: true }]}>
        <Select
          options={[
            { label: '简体中文', value: 'zh-CN' },
            { label: 'English', value: 'en-US' },
          ]}
        />
      </Form.Item>
    </div>
  </ConfigFormPanel>
);

const SystemPanel = () => (
  <>
    <ConfigFormPanel
      namespace="system"
      title="系统参数"
      tag="运行控制"
      description="保存问数、SQL、审计和平台运行开关。"
      initialValues={{
        rowLimit: 500,
        showSqlByDefault: false,
        auditEnabled: true,
        agentRuntimeEnabled: false,
        enableColumnPruning: false,
        useDryPlan: false,
        allowDryPlanFallback: true,
        customInstruction: '',
      }}
    >
      <Form.Item shouldUpdate noStyle>
        {({ getFieldValue }) => {
          const rowLimit = Number(getFieldValue('rowLimit') || 0);
          const auditEnabled = Boolean(getFieldValue('auditEnabled'));
          const dryPlanEnabled = Boolean(getFieldValue('useDryPlan'));
          const dryPlanFallback = Boolean(
            getFieldValue('allowDryPlanFallback'),
          );
          const agentRuntimeEnabled = Boolean(
            getFieldValue('agentRuntimeEnabled'),
          );
          const customInstruction = String(
            getFieldValue('customInstruction') || '',
          ).trim();
          return (
            <>
              <OverviewGrid className="mb-4">
                <MetricCard>
                  <MetricLabel>默认行数</MetricLabel>
                  <MetricValue>{rowLimit || '-'}</MetricValue>
                  {rowLimit > 1000 && (
                    <Tag color="orange" className="mt-2">
                      偏高
                    </Tag>
                  )}
                </MetricCard>
                <MetricCard>
                  <MetricLabel>审计</MetricLabel>
                  <MetricValue>{auditEnabled ? '开启' : '关闭'}</MetricValue>
                </MetricCard>
                <MetricCard>
                  <MetricLabel>Dry Plan</MetricLabel>
                  <MetricValue>{dryPlanEnabled ? '开启' : '关闭'}</MetricValue>
                  {dryPlanEnabled && dryPlanFallback && (
                    <Tag className="mt-2">失败回退</Tag>
                  )}
                </MetricCard>
                <MetricCard>
                  <MetricLabel>扩展分析</MetricLabel>
                  <MetricValue>
                    {agentRuntimeEnabled ? '开启' : '关闭'}
                  </MetricValue>
                </MetricCard>
                <MetricCard>
                  <MetricLabel>自定义指令</MetricLabel>
                  <MetricValue>
                    {customInstruction ? '已配置' : '未配置'}
                  </MetricValue>
                </MetricCard>
              </OverviewGrid>
              {!auditEnabled && (
                <Alert
                  className="mb-4"
                  type="warning"
                  showIcon
                  message="审计已关闭"
                  description="生产环境建议启用审计，保证配置变更、工具调用和运行时操作可追溯。"
                />
              )}
            </>
          );
        }}
      </Form.Item>
      <div className="d-grid grid-columns-2 g-4">
        <Form.Item
          label="问数默认行数限制"
          name="rowLimit"
          rules={[{ required: true }]}
        >
          <Input type="number" min={1} />
        </Form.Item>
        <Form.Item
          label="默认展示 SQL"
          name="showSqlByDefault"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
        <Form.Item label="启用审计" name="auditEnabled" valuePropName="checked">
          <Switch />
        </Form.Item>
        <Form.Item
          label="启用扩展分析能力"
          name="agentRuntimeEnabled"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
        <Form.Item
          label="启用列裁剪"
          name="enableColumnPruning"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
        <Form.Item
          label="启用 Dry Plan"
          name="useDryPlan"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
        <Form.Item
          label="Dry Plan 失败时回退"
          name="allowDryPlanFallback"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
        <Form.Item label="问数自定义指令" name="customInstruction">
          <Input.TextArea rows={2} />
        </Form.Item>
      </div>
    </ConfigFormPanel>
    <div className="px-6 pb-6">
      <PlaceholderCard>
        <Title level={4}>服务连通性</Title>
        <Paragraph type="secondary">
          检查 AI Service 和 Metadata Service 是否可访问。
        </Paragraph>
        <Button
          onClick={async () => {
            const response = await fetch('/api/config-center/status');
            const body = await response.json();
            const failed = Object.entries(body).filter(
              ([, value]: any) => !value.ok,
            );
            if (failed.length === 0) message.success('核心服务连接正常');
            else
              message.warning(
                `存在异常服务：${failed.map(([key]) => key).join(', ')}`,
              );
          }}
        >
          检查服务状态
        </Button>
      </PlaceholderCard>
    </div>
  </>
);

const ApiPanel = () => <ApiManagementPanel />;

const DynamicComponent = ({
  menu,
  data,
  refetch,
  closeModal,
  switchMenu,
}: {
  menu: SETTINGS;
  data?: GetSettingsQuery['settings'];
  refetch: () => void;
  closeModal: () => void;
  switchMenu: (menu: SETTINGS) => void;
}) => {
  const { dataSource, language } = data || {};
  return (
    {
      [SETTINGS.DATA_SOURCE]: (
        <DataSourceSettings
          type={dataSource?.type}
          sampleDataset={dataSource?.sampleDataset}
          properties={dataSource?.properties}
          refetchSettings={refetch}
          closeModal={closeModal}
          switchMenu={switchMenu}
        />
      ),
      [SETTINGS.SYSTEM_OVERVIEW]: <SystemOverviewPanel />,
      [SETTINGS.SYSTEM_RUNTIME]: <RuntimeClusterPanel />,
      [SETTINGS.SYSTEM_TOOLS]: <RuntimeToolsPanel />,
      [SETTINGS.SYSTEM_AUDIT]: <AuditPanel />,
      [SETTINGS.PROJECT_OVERVIEW]: <ProjectOverviewPanel />,
      [SETTINGS.CAPABILITY_CENTER]: <CapabilityCenterPanel />,
      [SETTINGS.PROJECT]: <ProjectSettings data={{ language }} />,
      [SETTINGS.PROJECT_BINDINGS]: <ProjectBindingPanel />,
      [SETTINGS.PROJECT_MCPS]: <ProjectMcpPanel />,
      [SETTINGS.PROJECT_TOOLS]: <ProjectToolPolicyPanel />,
      [SETTINGS.AI_MODEL]: <ModelPanel />,
      [SETTINGS.API]: <ApiPanel />,
      [SETTINGS.USERS]: <UsersPanel />,
      [SETTINGS.PERMISSION]: <PermissionPanel />,
      [SETTINGS.APPEARANCE]: <AppearancePanel />,
      [SETTINGS.SYSTEM]: <SystemPanel />,
    }[menu] || null
  );
};

const MenuTemplate = ({ currentMenu, value, onClick }) => {
  const current = getSettingMenu(value);
  return (
    <MenuButton
      $active={currentMenu === value}
      type="text"
      block
      onClick={() => onClick({ value })}
    >
      <current.icon className="mr-2 mt-1 text-md" />
      <span className="d-block">
        <span className="d-flex align-center">
          <Text strong>{current.label}</Text>
        </span>
      </span>
    </MenuButton>
  );
};

const MenuIterator = makeIterable(MenuTemplate);

export function SettingsWorkspace(props: SettingsWorkspaceProps) {
  const { visible = true, onClose, className, style } = props;
  const [menu, setMenu] = useState<SETTINGS>(SETTINGS.SYSTEM_OVERVIEW);
  const [access, setAccess] = useState<{
    loaded: boolean;
    roles: string[];
    modules: string[];
  }>({ loaded: false, roles: [], modules: [] });
  const current = getSettingMenu(menu);
  const [fetchSettings, { data, refetch }] = useGetSettingsLazyQuery({
    fetchPolicy: 'cache-and-network',
  });

  const productVersion = useMemo(() => {
    return data?.settings?.productVersion;
  }, [data?.settings]);
  const canViewSystemSettings = access.roles.includes('admin');
  const canViewProjectSettings =
    canViewSystemSettings || access.modules.includes('settings');
  const visibleSystemMenus = canViewSystemSettings ? systemMenus : [];
  const visibleProjectMenus = canViewProjectSettings ? projectMenus : [];
  const visibleMenus = [...visibleSystemMenus, ...visibleProjectMenus];
  useEffect(() => {
    if (!visible) return;
    fetchSettings();
    fetch('/api/auth/me')
      .then((response) => response.json())
      .then((body) => {
        setAccess({
          loaded: true,
          roles: body.user?.roles || [],
          modules: body.permissions?.modules || [],
        });
      })
      .catch(() => {
        setAccess({ loaded: true, roles: [], modules: [] });
      });
  }, [visible]);

  useEffect(() => {
    if (!access.loaded || !visibleMenus.length) return;
    if (!visibleMenus.includes(menu)) {
      setMenu(visibleMenus[0]);
    }
  }, [access.loaded, visibleMenus.join(','), menu]);

  const onMenuClick = ({ value }) => setMenu(value);

  return (
    <SettingsWorkspaceLayout
      className={className}
      style={{ height: '100%', ...style }}
    >
      <StyledSider width={264}>
        <div className="flex-grow-1 settings-sidebar-scroll">
          <MenuGroupTitle>系统级</MenuGroupTitle>
          <MenuIterator
            data={visibleSystemMenus.map((value) => ({ key: value, value }))}
            currentMenu={menu}
            onClick={onMenuClick}
          />
          <MenuGroupTitle>项目级</MenuGroupTitle>
          <MenuIterator
            data={visibleProjectMenus.map((value) => ({ key: value, value }))}
            currentMenu={menu}
            onClick={onMenuClick}
          />
        </div>
        {!!productVersion && (
          <div className="gray-7 d-flex align-center px-4 py-3">
            <InfoCircleOutlined className="mr-2 text-sm" />
            <span style={{ color: 'var(--portal-text-secondary)' }}>
              AskOne 版本：{productVersion}
            </span>
          </div>
        )}
      </StyledSider>
      <Content
        className="d-flex flex-column"
        style={{
          background:
            'linear-gradient(180deg, rgba(248, 252, 255, 0.92), #f4f7fb)',
        }}
      >
        <ContentHeader>
          <div className="d-flex align-center justify-space-between">
            <div>
              <div className="d-flex align-center mb-1">
                <current.icon className="mr-2 text-md" />
                <Title level={4} className="mb-0">
                  {current.label}
                </Title>
              </div>
              <Text type="secondary" className="text-sm">
                {current.description}
              </Text>
            </div>
          </div>
        </ContentHeader>
        <div className="flex-grow-1 settings-content-scroll">
          {access.loaded && !visibleMenus.length ? (
            <SettingsPage>
              <Alert
                type="warning"
                showIcon
                message="无权访问配置中心"
                description="请联系管理员补充分级授权。"
              />
            </SettingsPage>
          ) : (
            <DynamicComponent
              menu={menu}
              data={data?.settings}
              refetch={refetch}
              closeModal={onClose || (() => undefined)}
              switchMenu={setMenu}
            />
          )}
        </div>
      </Content>
    </SettingsWorkspaceLayout>
  );
}

export default function Settings(props: Props) {
  const { onClose, visible } = props;

  return (
    <StyledModal
      width={1280}
      bodyStyle={{ padding: 0, height: 'min(780px, calc(100vh - 48px))' }}
      visible={visible}
      footer={null}
      onCancel={onClose}
      destroyOnClose
      centered
    >
      <SettingsWorkspace visible={visible} onClose={onClose} />
    </StyledModal>
  );
}
