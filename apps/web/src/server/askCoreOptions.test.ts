import { getPlatformConfigValue } from '@/lib/platformConfig';
import {
  mergeAskCoreOptions,
  normalizeAskCoreOptions,
  readAskCoreOptions,
} from './askCoreOptions';

jest.mock('@/lib/platformConfig', () => ({
  getPlatformConfigValue: jest.fn(),
}));

const mockGetPlatformConfigValue = getPlatformConfigValue as jest.Mock;

describe('ask core options', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env.ASK_ENABLE_COLUMN_PRUNING;
    delete process.env.ASK_USE_DRY_PLAN;
    delete process.env.ASK_ALLOW_DRY_PLAN_FALLBACK;
    delete process.env.ASK_CUSTOM_INSTRUCTION;
  });

  test('normalizes direct and nested config values', () => {
    expect(
      normalizeAskCoreOptions({
        askCoreOptions: {
          enableColumnPruning: true,
          useDryPlan: false,
          allowDryPlanFallback: true,
          customInstruction: '  Use fiscal calendar. ',
        },
      }),
    ).toEqual({
      enableColumnPruning: true,
      useDryPlan: false,
      allowDryPlanFallback: true,
      customInstruction: 'Use fiscal calendar.',
    });
  });

  test('merges later options over earlier options', () => {
    expect(
      mergeAskCoreOptions(
        { allowDryPlanFallback: true, useDryPlan: false },
        { useDryPlan: true },
      ),
    ).toMatchObject({
      allowDryPlanFallback: true,
      useDryPlan: true,
    });
  });

  test('reads system, project, env, and explicit options in priority order', async () => {
    process.env.ASK_ENABLE_COLUMN_PRUNING = 'true';
    mockGetPlatformConfigValue.mockImplementation((namespace, key) => {
      if (namespace === 'system' && key === 'default') {
        return Promise.resolve({
          askCoreOptions: {
            useDryPlan: false,
            customInstruction: 'system instruction',
          },
        });
      }
      if (namespace === 'project' && key === '23') {
        return Promise.resolve({
          askCore: {
            useDryPlan: true,
            allowDryPlanFallback: false,
          },
        });
      }
      return Promise.resolve({});
    });

    await expect(
      readAskCoreOptions({
        projectId: 23,
        explicitOptions: { customInstruction: 'explicit instruction' },
      }),
    ).resolves.toEqual({
      enableColumnPruning: true,
      useDryPlan: true,
      allowDryPlanFallback: false,
      customInstruction: 'explicit instruction',
    });
  });
});
