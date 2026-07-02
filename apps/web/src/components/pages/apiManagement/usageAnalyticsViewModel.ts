export const formatAnalyticsNumber = (value: any) => {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return '0';
  return number.toLocaleString('zh-CN');
};

export const formatAnalyticsPercent = (value: any) => {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return '0%';
  return `${Math.round(number)}%`;
};

export const formatAnalyticsTokens = (value: any) => {
  const number = Number(value || 0);
  if (!Number.isFinite(number) || number <= 0) return '0';
  if (number >= 1000000) return `${(number / 1000000).toFixed(1)}M`;
  if (number >= 10000) return `${Math.round(number / 1000)}K`;
  if (number >= 1000) return `${(number / 1000).toFixed(1)}K`;
  return number.toLocaleString('zh-CN');
};

export const formatAnalyticsLatency = (value: any) => {
  const number = Number(value || 0);
  if (!Number.isFinite(number) || number <= 0) return '-';
  if (number >= 1000) return `${(number / 1000).toFixed(1)}s`;
  return `${Math.round(number)}ms`;
};

export const formatAnalyticsBytes = (value: any) => {
  const number = Number(value || 0);
  if (!Number.isFinite(number) || number <= 0) return '0B';
  if (number >= 1024 * 1024 * 1024) {
    return `${(number / 1024 / 1024 / 1024).toFixed(1)}GB`;
  }
  if (number >= 1024 * 1024) {
    return `${(number / 1024 / 1024).toFixed(1)}MB`;
  }
  if (number >= 1024) return `${(number / 1024).toFixed(1)}KB`;
  return `${number}B`;
};

export const getApiSuccessRate = (totals: any = {}) =>
  totals.apiCalls
    ? Math.round(
        (Number(totals.successfulApiCalls || 0) /
          Number(totals.apiCalls || 1)) *
          100,
      )
    : 0;

export const getAnalyticsProgressPercent = (value: any) => {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, number));
};

export const buildUsageAnalyticsUrl = ({
  scope = 'system',
  range = '30d',
  projectId,
}: {
  scope?: string;
  range?: string;
  projectId?: number | string | null;
}) => {
  const params = new URLSearchParams();
  params.set('scope', scope || 'system');
  params.set('range', range || '30d');
  if (projectId !== undefined && projectId !== null && projectId !== '') {
    params.set('projectId', String(projectId));
  }
  return `/api/api-management/usage-analytics?${params.toString()}`;
};
