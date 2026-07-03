export type GooseCapabilityPackId = 'ask_lite' | 'deep_analysis';

export type GooseBuiltinExtensionId =
  | 'skills'
  | 'todo'
  | 'analyze'
  | 'apps'
  | 'developer'
  | 'extensionmanager'
  | 'summon'
  | 'tom'
  | 'chatrecall'
  | 'summarize'
  | 'code_execution'
  | 'autovisualiser'
  | 'memory';

export type PythonRuntimeProfileId = 'none' | 'askone-data-science-v1';

type GooseCapabilityPack = {
  id: GooseCapabilityPackId;
  askOneToolIds: string[];
  runtimeToolIds: string[];
  skillIds: string[];
  resultProductIds: string[];
  gooseBuiltinExtensionIds: GooseBuiltinExtensionId[];
  optionalGooseBuiltinExtensionIds: GooseBuiltinExtensionId[];
  blockedGooseBuiltinExtensionIds: GooseBuiltinExtensionId[];
  pythonRuntimeProfileId: PythonRuntimeProfileId;
  allowExternalMcpProxy: boolean;
  allowExternalMcpDirect: boolean;
};

const ENTERPRISE_BLOCKED_GOOSE_BUILTINS: GooseBuiltinExtensionId[] = [
  'analyze',
  'apps',
  'developer',
  'extensionmanager',
  'summon',
  'tom',
  'chatrecall',
  'summarize',
  'code_execution',
  'autovisualiser',
  'memory',
];

const SUPERSET_REPORT_TOOL_IDS = [
  'superset.auth.exchange',
  'superset.dataset.resolve',
  'superset.sql.validate',
  'superset.chart.create',
  'superset.dashboard.create',
  'superset.dashboard.add_chart',
  'superset.dashboard.get',
];

export const GOOSE_CAPABILITY_PACKS: Record<
  GooseCapabilityPackId,
  GooseCapabilityPack
> = {
  ask_lite: {
    id: 'ask_lite',
    askOneToolIds: [
      'askdata.metadata',
      'askdata.business_terms',
      'askdata.sql_examples',
      'askdata.query',
      ...SUPERSET_REPORT_TOOL_IDS,
    ],
    runtimeToolIds: [],
    skillIds: [
      'askone-intent-router',
      'askone-metadata-grounding',
      'askone-sql-author',
    ],
    resultProductIds: [
      'askone.result.sql',
      'askone.result.table',
      'askone.result.card',
    ],
    gooseBuiltinExtensionIds: [],
    optionalGooseBuiltinExtensionIds: [],
    blockedGooseBuiltinExtensionIds: [
      ...ENTERPRISE_BLOCKED_GOOSE_BUILTINS,
      'skills',
      'todo',
    ],
    pythonRuntimeProfileId: 'none',
    allowExternalMcpProxy: false,
    allowExternalMcpDirect: false,
  },
  deep_analysis: {
    id: 'deep_analysis',
    askOneToolIds: [
      'askdata.metadata',
      'askdata.business_terms',
      'askdata.sql_examples',
      'askdata.query',
      ...SUPERSET_REPORT_TOOL_IDS,
    ],
    runtimeToolIds: ['askdata.python', 'presentation.deck'],
    skillIds: [
      'askone-intent-router',
      'askone-metadata-grounding',
      'askone-data-analyst',
      'askone-sql-author',
      'askone-data-sampler',
      'askone-artifact-producer',
    ],
    resultProductIds: [
      'askone.result.sql',
      'askone.result.table',
      'askone.result.card',
    ],
    gooseBuiltinExtensionIds: ['skills'],
    optionalGooseBuiltinExtensionIds: ['todo'],
    blockedGooseBuiltinExtensionIds: ENTERPRISE_BLOCKED_GOOSE_BUILTINS,
    pythonRuntimeProfileId: 'askone-data-science-v1',
    allowExternalMcpProxy: true,
    allowExternalMcpDirect: true,
  },
};

export const resolveGooseCapabilityPackId = (
  value?: string | null,
): GooseCapabilityPackId => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');
  if (['ask', 'ask_lite', 'lite', 'ordinary_ask'].includes(normalized)) {
    return 'ask_lite';
  }
  return 'deep_analysis';
};

export const getGooseCapabilityPack = (value?: string | null) =>
  GOOSE_CAPABILITY_PACKS[resolveGooseCapabilityPackId(value)];

export const listAllowedToolIdsForCapabilityPack = (value?: string | null) => {
  const pack = getGooseCapabilityPack(value);
  return Array.from(new Set([...pack.askOneToolIds, ...pack.runtimeToolIds]));
};

export const listAllowedSkillIdsForCapabilityPack = (value?: string | null) =>
  getGooseCapabilityPack(value).skillIds;

export const listResultProductIdsForCapabilityPack = (value?: string | null) =>
  getGooseCapabilityPack(value).resultProductIds;

export const listGooseBuiltinExtensionsForCapabilityPack = (
  value?: string | null,
) => getGooseCapabilityPack(value).gooseBuiltinExtensionIds;

export const listOptionalGooseBuiltinExtensionsForCapabilityPack = (
  value?: string | null,
) => getGooseCapabilityPack(value).optionalGooseBuiltinExtensionIds;

export const listBlockedGooseBuiltinExtensionsForCapabilityPack = (
  value?: string | null,
) => getGooseCapabilityPack(value).blockedGooseBuiltinExtensionIds;

export const getPythonRuntimeProfileForCapabilityPack = (
  value?: string | null,
) => getGooseCapabilityPack(value).pythonRuntimeProfileId;

export const filterToolIdsForCapabilityPack = (
  toolIds: string[],
  value?: string | null,
) => {
  const allowed = new Set(listAllowedToolIdsForCapabilityPack(value));
  return Array.from(
    new Set(toolIds.filter((toolId) => allowed.has(String(toolId || '')))),
  );
};

export const filterSkillIdsForCapabilityPack = (
  skillIds: string[],
  value?: string | null,
) => {
  const allowed = new Set(getGooseCapabilityPack(value).skillIds);
  return Array.from(
    new Set(skillIds.filter((skillId) => allowed.has(String(skillId || '')))),
  );
};

export const shouldExposeExternalMcpDirect = (
  value: string | null | undefined,
  externalMcpMode: string,
) =>
  getGooseCapabilityPack(value).allowExternalMcpDirect &&
  externalMcpMode === 'direct';

export const shouldExposeExternalMcpProxy = (
  value: string | null | undefined,
  externalMcpMode: string,
) =>
  getGooseCapabilityPack(value).allowExternalMcpProxy &&
  externalMcpMode === 'proxy';
