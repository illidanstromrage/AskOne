export const FUNCTIONAL_MODULES = [
  { label: '运营看板', value: 'dashboard' },
  { label: '智能问数', value: 'ask' },
  { label: '数据模型', value: 'modeling' },
  { label: '知识管理', value: 'knowledge' },
  { label: '容器管理', value: 'runtime' },
  { label: 'API 管理', value: 'api-management' },
  { label: '配置中心', value: 'settings' },
] as const;

export type FunctionalModule = (typeof FUNCTIONAL_MODULES)[number]['value'];

export const ALL_FUNCTIONAL_MODULES = FUNCTIONAL_MODULES.map(
  (item) => item.value,
);

export const FUNCTIONAL_MODULE_OPTIONS = FUNCTIONAL_MODULES.map((item) => ({
  label: item.label,
  value: item.value,
}));

export const ROLE_DEFAULT_FUNCTIONAL_MODULES: Record<
  string,
  FunctionalModule[]
> = {
  admin: [...ALL_FUNCTIONAL_MODULES],
  project_admin: [
    'dashboard',
    'ask',
    'modeling',
    'knowledge',
    'runtime',
    'settings',
  ],
  modeler: ['dashboard', 'ask', 'modeling', 'knowledge'],
  analyst: ['dashboard', 'ask'],
  viewer: ['dashboard'],
};

const MODULE_ALIASES: Record<string, FunctionalModule> = {
  api: 'api-management',
  ask_plus: 'ask',
  'ask-plus': 'ask',
  container: 'runtime',
  containers: 'runtime',
  'digital-employees': 'runtime',
  tool: 'runtime',
  tools: 'runtime',
};

export function normalizeFunctionalModules(value: any): FunctionalModule[] {
  const allowed = new Set<string>(ALL_FUNCTIONAL_MODULES);
  const modules = (Array.isArray(value) ? value : [])
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .map((item) => MODULE_ALIASES[item] || item)
    .filter((item) => allowed.has(item));
  return Array.from(new Set(modules)) as FunctionalModule[];
}

export function getRoleDefaultFunctionalModules(
  roles: string[] = [],
): FunctionalModule[] {
  const modules = roles.flatMap(
    (role) => ROLE_DEFAULT_FUNCTIONAL_MODULES[role] || [],
  );
  return Array.from(new Set(modules));
}

export function hasFunctionalModule(
  modules: string[] | undefined,
  module: FunctionalModule,
) {
  return normalizeFunctionalModules(modules).includes(module);
}

export function getFunctionalModuleForPath(pathname = '') {
  const path = pathname.split('?')[0].split('#')[0];

  if (path === '/home/dashboard') return 'dashboard';
  if (
    path === '/home' ||
    path.startsWith('/home/ask-plus') ||
    path.startsWith('/home/reports')
  ) {
    return 'ask';
  }
  if (path.startsWith('/home/')) return 'ask';
  if (path.startsWith('/modeling')) return 'modeling';
  if (path.startsWith('/knowledge')) return 'knowledge';
  if (path.startsWith('/digital-employees')) return 'runtime';
  if (path.startsWith('/api-management')) return 'api-management';
  if (path.startsWith('/settings') || path.startsWith('/app-center')) {
    return 'settings';
  }

  return null;
}

export function getFunctionalModuleForApiPath(pathname = '') {
  const path = pathname.split('?')[0].split('#')[0];

  if (path.startsWith('/api/api-management')) return 'api-management';
  if (path.startsWith('/api/v1/knowledge')) return 'knowledge';
  if (path === '/api/v1/models') return 'modeling';
  if (
    path.startsWith('/api/intelligent-reports') ||
    path === '/api/v1/generate_sql' ||
    path === '/api/v1/generate_summary' ||
    path === '/api/v1/generate_vega_chart' ||
    path === '/api/v1/run_sql' ||
    path === '/api/v1/stream_explanation' ||
    path === '/api/v1/stream/generate_sql'
  ) {
    return 'ask';
  }

  return null;
}

export const FUNCTIONAL_MODULE_LANDING_PATHS: Record<FunctionalModule, string> =
  {
    dashboard: '/home/dashboard',
    ask: '/home',
    modeling: '/modeling',
    knowledge: '/knowledge/question-sql-pairs',
    runtime: '/digital-employees',
    'api-management': '/api-management/history',
    settings: '/settings',
  };

const LANDING_PRIORITY: FunctionalModule[] = [
  'dashboard',
  'ask',
  'modeling',
  'knowledge',
  'runtime',
  'api-management',
  'settings',
];

export function getDefaultLandingPathForModules(modules: string[] = []) {
  const normalized = normalizeFunctionalModules(modules);
  const landingModule = LANDING_PRIORITY.find((item) =>
    normalized.includes(item),
  );
  return landingModule ? FUNCTIONAL_MODULE_LANDING_PATHS[landingModule] : null;
}
