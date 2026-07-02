import {
  buildUsageAnalyticsUrl,
  formatAnalyticsBytes,
  formatAnalyticsLatency,
  formatAnalyticsNumber,
  formatAnalyticsPercent,
  formatAnalyticsTokens,
  getAnalyticsProgressPercent,
  getApiSuccessRate,
} from './usageAnalyticsViewModel';

describe('API management usage analytics view model', () => {
  test('formats compact operational metrics consistently', () => {
    expect(formatAnalyticsNumber(1234567)).toBe('1,234,567');
    expect(formatAnalyticsPercent(86.4)).toBe('86%');
    expect(formatAnalyticsTokens(999)).toBe('999');
    expect(formatAnalyticsTokens(12500)).toBe('13K');
    expect(formatAnalyticsTokens(2400000)).toBe('2.4M');
    expect(formatAnalyticsLatency(840)).toBe('840ms');
    expect(formatAnalyticsLatency(1520)).toBe('1.5s');
    expect(formatAnalyticsBytes(1536)).toBe('1.5KB');
    expect(formatAnalyticsBytes(2 * 1024 * 1024)).toBe('2.0MB');
  });

  test('builds a stable analytics API URL and derives API success rate', () => {
    expect(buildUsageAnalyticsUrl({ scope: 'system', range: '90d' })).toBe(
      '/api/api-management/usage-analytics?scope=system&range=90d',
    );
    expect(
      buildUsageAnalyticsUrl({
        scope: 'project',
        range: '7d',
        projectId: 23,
      }),
    ).toBe(
      '/api/api-management/usage-analytics?scope=project&range=7d&projectId=23',
    );
    expect(getApiSuccessRate({ apiCalls: 4, successfulApiCalls: 3 })).toBe(75);
    expect(getApiSuccessRate({ apiCalls: 0, successfulApiCalls: 0 })).toBe(0);
    expect(getAnalyticsProgressPercent(137)).toBe(100);
    expect(getAnalyticsProgressPercent(-8)).toBe(0);
    expect(getAnalyticsProgressPercent('62.5')).toBe(62.5);
  });
});
