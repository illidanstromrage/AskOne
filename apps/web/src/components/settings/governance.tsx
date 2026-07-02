import { Space, Tag } from 'antd';

const riskColorMap: Record<string, string> = {
  L0: 'green',
  L1: 'cyan',
  L2: 'blue',
  L3: 'orange',
  L4: 'red',
};

const riskLabelMap: Record<string, string> = {
  L0: '只读',
  L1: '低',
  L2: '标准',
  L3: '高',
  L4: '敏感',
};

const lifecycleLabelMap: Record<string, string> = {
  ACTIVE: '已启用',
  TESTING: '验收中',
  CANDIDATE: '候选',
  DEPRECATED: '已弃用',
  REMOVED: '已移除',
  DISABLED: '未启用',
};

export const toolStatusOptions = [
  'CANDIDATE',
  'TESTING',
  'ACTIVE',
  'DEPRECATED',
  'REMOVED',
].map((value) => ({ label: lifecycleLabelMap[value] || value, value }));

export const riskLevelOptions = ['L0', 'L1', 'L2', 'L3', 'L4'].map((value) => ({
  label: `${value} · ${riskLabelMap[value] || value}`,
  value,
}));

export const isHighRiskTool = (tool: any) =>
  ['L3', 'L4'].includes(tool?.riskLevel);

export const isActiveStatus = (status?: string) =>
  ['ACTIVE', 'TESTING', 'ready', 'passed'].includes(String(status || ''));

export type GovernanceMeta = {
  label: string;
  color: string;
  severity: 'pass' | 'attention' | 'block' | 'neutral';
};

export const getLifecycleMeta = (status?: string): GovernanceMeta => {
  const normalized = String(status || 'DISABLED').toUpperCase();
  if (normalized === 'ACTIVE') {
    return { label: '已启用', color: 'green', severity: 'pass' };
  }
  if (normalized === 'TESTING') {
    return { label: '验收中', color: 'blue', severity: 'attention' };
  }
  if (normalized === 'CANDIDATE') {
    return { label: '候选', color: 'orange', severity: 'attention' };
  }
  if (normalized === 'DEPRECATED') {
    return { label: '已弃用', color: 'default', severity: 'attention' };
  }
  if (normalized === 'REMOVED') {
    return { label: '已移除', color: 'red', severity: 'block' };
  }
  return { label: '未启用', color: 'default', severity: 'neutral' };
};

export const getProviderAcceptanceMeta = (provider: any): GovernanceMeta => {
  const status = String(provider?.status || '').toUpperCase();
  if (status === 'REMOVED') {
    return { label: '已下线', color: 'default', severity: 'neutral' };
  }
  if (!provider?.runtimeImage) {
    return { label: '缺少镜像', color: 'red', severity: 'block' };
  }
  if (!provider?.validationSuite) {
    return { label: '缺少套件', color: 'orange', severity: 'attention' };
  }
  if (status === 'ACTIVE') {
    return { label: '已通过', color: 'green', severity: 'pass' };
  }
  if (status === 'TESTING') {
    return { label: '验收中', color: 'blue', severity: 'attention' };
  }
  if (status === 'CANDIDATE') {
    return { label: '待验收', color: 'orange', severity: 'attention' };
  }
  if (status === 'DEPRECATED') {
    return { label: '需复核', color: 'default', severity: 'attention' };
  }
  return { label: '待登记', color: 'default', severity: 'neutral' };
};

export const getPolicyAcceptanceMeta = (
  tool: any,
  policy: any,
): GovernanceMeta => {
  if (!policy?.enabled) {
    return { label: '未启用', color: 'default', severity: 'neutral' };
  }
  const provider = (tool.providers || []).find(
    (item: any) => item.id === policy.providerId,
  );
  if (!policy.providerId || !provider) {
    return { label: 'Provider 缺失', color: 'red', severity: 'block' };
  }
  return getProviderAcceptanceMeta(provider);
};

export const GovernanceTags = ({
  riskLevel,
  lifecycleStatus,
  acceptance,
  requireConfirmation,
  defaultEnabled,
  missingProvider,
}: {
  riskLevel?: string;
  lifecycleStatus?: string;
  acceptance?: GovernanceMeta;
  requireConfirmation?: boolean;
  defaultEnabled?: boolean;
  missingProvider?: boolean;
}) => {
  const lifecycle = getLifecycleMeta(lifecycleStatus);
  return (
    <Space size={[4, 4]} wrap>
      {riskLevel && (
        <Tag color={riskColorMap[riskLevel] || 'default'}>
          风险 {riskLevel} · {riskLabelMap[riskLevel] || riskLevel}
        </Tag>
      )}
      {lifecycleStatus && (
        <Tag color={lifecycle.color}>启停 {lifecycle.label}</Tag>
      )}
      {acceptance && (
        <Tag color={acceptance.color}>验收 {acceptance.label}</Tag>
      )}
      {requireConfirmation !== undefined && (
        <Tag color={requireConfirmation ? 'green' : 'orange'}>
          {requireConfirmation ? '人工确认' : '未要求确认'}
        </Tag>
      )}
      {defaultEnabled !== undefined && (
        <Tag color={defaultEnabled ? 'blue' : 'default'}>
          {defaultEnabled ? '默认启用' : '默认关闭'}
        </Tag>
      )}
      {missingProvider && <Tag color="red">Provider 缺失</Tag>}
    </Space>
  );
};
