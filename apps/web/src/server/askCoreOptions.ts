import type { AskInput } from '@server/models/adaptor';
import { getPlatformConfigValue } from '@/lib/platformConfig';

export type AskCoreOptions = Pick<
  AskInput,
  | 'enableColumnPruning'
  | 'useDryPlan'
  | 'allowDryPlanFallback'
  | 'customInstruction'
>;

const ASK_CORE_CONFIG_KEYS = ['askCoreOptions', 'askCore', 'ask'];

const parseBoolean = (value: any) =>
  typeof value === 'boolean' ? value : undefined;

const parseString = (value: any) => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
};

const getConfigValue = (
  config: Record<string, any>,
  key: keyof AskCoreOptions,
) => {
  for (const groupKey of ASK_CORE_CONFIG_KEYS) {
    if (config?.[groupKey]?.[key] !== undefined) {
      return config[groupKey][key];
    }
  }
  return config?.[key];
};

export const normalizeAskCoreOptions = (
  config: Record<string, any> = {},
): Partial<AskCoreOptions> => ({
  enableColumnPruning: parseBoolean(
    getConfigValue(config, 'enableColumnPruning'),
  ),
  useDryPlan: parseBoolean(getConfigValue(config, 'useDryPlan')),
  allowDryPlanFallback: parseBoolean(
    getConfigValue(config, 'allowDryPlanFallback'),
  ),
  customInstruction: parseString(getConfigValue(config, 'customInstruction')),
});

export const mergeAskCoreOptions = (
  ...options: Array<Partial<AskCoreOptions> | undefined>
): AskCoreOptions =>
  options.reduce((merged, option) => {
    if (!option) return merged;
    Object.entries(option).forEach(([key, value]) => {
      if (value !== undefined) {
        merged[key] = value;
      }
    });
    return merged;
  }, {} as AskCoreOptions);

const readEnvAskCoreOptions = () =>
  normalizeAskCoreOptions({
    enableColumnPruning:
      process.env.ASK_ENABLE_COLUMN_PRUNING === undefined
        ? undefined
        : process.env.ASK_ENABLE_COLUMN_PRUNING === 'true',
    useDryPlan:
      process.env.ASK_USE_DRY_PLAN === undefined
        ? undefined
        : process.env.ASK_USE_DRY_PLAN === 'true',
    allowDryPlanFallback:
      process.env.ASK_ALLOW_DRY_PLAN_FALLBACK === undefined
        ? undefined
        : process.env.ASK_ALLOW_DRY_PLAN_FALLBACK !== 'false',
    customInstruction: process.env.ASK_CUSTOM_INSTRUCTION,
  });

export const readAskCoreOptions = async ({
  projectId,
  explicitOptions,
}: {
  projectId?: number;
  explicitOptions?: Partial<AskCoreOptions>;
}): Promise<AskCoreOptions> => {
  const [systemConfig, projectConfig] = await Promise.all([
    getPlatformConfigValue('system', 'default').catch(() => ({})),
    projectId
      ? getPlatformConfigValue('project', String(projectId)).catch(() => ({}))
      : Promise.resolve({}),
  ]);

  return mergeAskCoreOptions(
    { allowDryPlanFallback: true },
    readEnvAskCoreOptions(),
    normalizeAskCoreOptions(systemConfig),
    normalizeAskCoreOptions(projectConfig),
    normalizeAskCoreOptions(explicitOptions || {}),
  );
};
