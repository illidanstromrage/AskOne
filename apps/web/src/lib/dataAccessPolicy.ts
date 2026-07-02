import { normalizeFunctionalModules } from '@/lib/functionalModules';

export type ColumnMaskType = 'partial' | 'hash' | 'redact';

export type RowFilterPolicy = {
  modelKey: string;
  predicate: string;
};

export type ColumnMaskPolicy = {
  modelKey: string;
  columnName: string;
  maskType: ColumnMaskType;
};

export type DataAccessPolicy = {
  roles: string[];
  functionalModules: string[];
  modelAuthorizationMode: 'allowlist' | 'denylist';
  defaultModelIds: string[];
  rowFilters: RowFilterPolicy[];
  columnMasks: ColumnMaskPolicy[];
};

export type DataAccessUserContext = {
  userId?: string;
  email?: string;
  roles?: string[];
  workspaceId?: string;
  attributes?: Record<string, any>;
};

export type AppliedRowFilter = {
  modelKey: string;
  modelName: string;
  predicate: string;
};

export type DataAccessReadinessStatus = 'PASS' | 'WARNING' | 'MISSING';

export type DataAccessReadinessCheck = {
  key: string;
  label: string;
  status: DataAccessReadinessStatus;
  detail: string;
  data?: Record<string, any>;
};

const supportedUserVariableExactPaths = new Set([
  'email',
  'user.email',
  'userEmail',
  'user.userEmail',
  'userId',
  'user.id',
  'user.userId',
  'roles',
  'user.roles',
  'role',
  'user.role',
  'workspaceId',
  'workspace.id',
]);

const asArray = (value: any) => (Array.isArray(value) ? value : []);

export const compactStringArray = (value: any) =>
  Array.from(
    new Set(
      asArray(value)
        .map((item) => String(item || '').trim())
        .filter(Boolean),
    ),
  );

export const normalizeDataAccessPolicy = (
  value: any = {},
): DataAccessPolicy => ({
  roles: compactStringArray(value.roles),
  functionalModules: normalizeFunctionalModules(value.functionalModules),
  modelAuthorizationMode:
    value.modelAuthorizationMode === 'denylist' ? 'denylist' : 'allowlist',
  defaultModelIds: compactStringArray(value.defaultModelIds),
  rowFilters: asArray(value.rowFilters)
    .map((item: any) => ({
      modelKey: String(item?.modelKey || '').trim(),
      predicate: String(item?.predicate || '').trim(),
    }))
    .filter((item) => item.modelKey && item.predicate),
  columnMasks: asArray(value.columnMasks)
    .map((item: any) => ({
      modelKey: String(item?.modelKey || '').trim(),
      columnName: String(item?.columnName || '').trim(),
      maskType: ['partial', 'hash', 'redact'].includes(item?.maskType)
        ? item.maskType
        : 'partial',
    }))
    .filter((item) => item.modelKey && item.columnName),
});

const readinessCheck = (
  key: string,
  label: string,
  status: DataAccessReadinessStatus,
  detail: string,
  data: Record<string, any> = {},
): DataAccessReadinessCheck => ({
  key,
  label,
  status,
  detail,
  data,
});

export const summarizeDataAccessPolicyReadiness = (
  value: any = {},
  options: {
    modelCount?: number;
    memberCount?: number;
    projectId?: string | number;
    sampleUserContext?: DataAccessUserContext;
  } = {},
) => {
  const policy = normalizeDataAccessPolicy(value);
  const modelCount = Number(options.modelCount || 0);
  const allowedModelCount = policy.defaultModelIds.length;
  const invalidRowFilters: Array<{ modelKey: string; error: string }> = [];

  policy.rowFilters.forEach((filter) => {
    try {
      materializeRowFilterPredicate(
        filter.predicate,
        options.sampleUserContext || {},
      );
    } catch (error: any) {
      invalidRowFilters.push({
        modelKey: filter.modelKey,
        error: error.message || String(error),
      });
    }
  });

  const checks: DataAccessReadinessCheck[] = [
    readinessCheck(
      'roles',
      '角色基线',
      policy.roles.length ? 'PASS' : 'MISSING',
      policy.roles.length
        ? `已启用 ${policy.roles.length} 个角色：${policy.roles.join(', ')}`
        : '尚未配置任何可用角色',
      { roles: policy.roles },
    ),
    readinessCheck(
      'functional_modules',
      '功能入口',
      policy.functionalModules.includes('ask')
        ? 'PASS'
        : policy.functionalModules.length
          ? 'WARNING'
          : 'MISSING',
      policy.functionalModules.length
        ? `已配置 ${policy.functionalModules.length} 个模块`
        : '尚未配置功能入口模块',
      { functionalModules: policy.functionalModules },
    ),
    readinessCheck(
      'model_authorization',
      '模型授权',
      policy.modelAuthorizationMode === 'allowlist' && allowedModelCount
        ? 'PASS'
        : policy.modelAuthorizationMode === 'denylist'
          ? 'WARNING'
          : 'MISSING',
      policy.modelAuthorizationMode === 'allowlist'
        ? allowedModelCount
          ? `白名单模式已授权 ${allowedModelCount}/${modelCount || '-'} 个模型`
          : '白名单模式下未配置默认可访问模型'
        : '当前为默认允许模式，生产环境建议改为白名单',
      {
        mode: policy.modelAuthorizationMode,
        defaultModelIds: policy.defaultModelIds,
        modelCount,
      },
    ),
    readinessCheck(
      'row_filters',
      '行级过滤',
      policy.rowFilters.length ? 'PASS' : 'WARNING',
      policy.rowFilters.length
        ? `已配置 ${policy.rowFilters.length} 条行级过滤策略`
        : '尚未配置行级过滤；如存在租户、区域或部门隔离，需要补齐',
      { rowFilters: policy.rowFilters },
    ),
    readinessCheck(
      'column_masks',
      '字段脱敏',
      policy.columnMasks.length ? 'PASS' : 'WARNING',
      policy.columnMasks.length
        ? `已配置 ${policy.columnMasks.length} 条字段脱敏策略`
        : '尚未配置字段脱敏；如存在手机号、邮箱、证件号等敏感字段，需要补齐',
      { columnMasks: policy.columnMasks },
    ),
    readinessCheck(
      'predicate_safety',
      '过滤条件安全',
      invalidRowFilters.length ? 'MISSING' : 'PASS',
      invalidRowFilters.length
        ? `${invalidRowFilters.length} 条行级过滤条件未通过安全校验`
        : '行级过滤条件均通过安全校验',
      { invalidRowFilters },
    ),
  ];

  const passed = checks.filter((item) => item.status === 'PASS').length;
  const warnings = checks.filter((item) => item.status === 'WARNING').length;
  const missing = checks.filter((item) => item.status === 'MISSING').length;

  return {
    projectId: options.projectId ?? null,
    generatedAt: new Date().toISOString(),
    policy,
    summary: {
      total: checks.length,
      passed,
      warnings,
      missing,
      ready: missing === 0,
      status:
        missing > 0
          ? 'INCOMPLETE'
          : warnings > 0
            ? 'READY_WITH_WARNINGS'
            : 'READY',
      grade: missing > 0 ? 'C' : warnings > 0 ? 'B' : 'A',
      modelCount,
      memberCount: Number(options.memberCount || 0),
    },
    checks,
  };
};

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const unquoteIdentifier = (value: string) =>
  String(value || '')
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/""/g, '"');

const normalizeIdentifier = (value: any) =>
  unquoteIdentifier(String(value || ''))
    .trim()
    .toLowerCase();

const quoteSqlIdentifier = (value: string) => {
  const identifier = unquoteIdentifier(value);
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) return identifier;
  return `"${identifier.replace(/"/g, '""')}"`;
};

const splitQualifiedIdentifier = (value: string) => {
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === '"') quoted = !quoted;
    if (char === '.' && !quoted) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current) parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
};

const deriveAlias = (relation: string) => {
  const parts = splitQualifiedIdentifier(relation);
  return quoteSqlIdentifier(parts[parts.length - 1] || relation);
};

const sqlLiteral = (value: any): string => {
  if (Array.isArray(value)) {
    return value.map((item) => sqlLiteral(item)).join(', ') || 'NULL';
  }
  if (value === null || value === undefined || value === '') return 'NULL';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return `'${String(value).replace(/'/g, "''")}'`;
};

const readPathValue = (path: string, context: DataAccessUserContext = {}) => {
  const normalized = path.trim();
  const attributes = context.attributes || {};
  const map: Record<string, any> = {
    email: context.email,
    'user.email': context.email,
    userEmail: context.email,
    'user.userEmail': context.email,
    userId: context.userId,
    'user.id': context.userId,
    'user.userId': context.userId,
    roles: context.roles || [],
    'user.roles': context.roles || [],
    role: context.roles?.[0],
    'user.role': context.roles?.[0],
    workspaceId: context.workspaceId,
    'workspace.id': context.workspaceId,
  };
  if (Object.prototype.hasOwnProperty.call(map, normalized)) {
    return map[normalized];
  }
  const attributeMatch = normalized.match(
    /^(?:attr|attrs|attribute|attributes|user\.attributes)\.([A-Za-z0-9_.-]+)$/,
  );
  if (attributeMatch) return attributes[attributeMatch[1]];
  return undefined;
};

const assertSafePredicate = (predicate: string) => {
  if (!predicate.trim()) throw new Error('行级过滤条件不能为空');
  if (predicate.length > 1000) throw new Error('行级过滤条件过长');
  if (/;|--|\/\*|\*\//.test(predicate)) {
    throw new Error('行级过滤条件包含不安全注释或分号');
  }
  if (
    /\b(select|with|insert|update|delete|drop|alter|truncate|create|grant|revoke|merge|call|execute|copy|load|install|attach|detach|pragma|union|intersect|except)\b/i.test(
      predicate,
    )
  ) {
    throw new Error('行级过滤条件只能是布尔表达式，不能包含子查询或写操作');
  }
  if (/\b(information_schema|pg_catalog)\b/i.test(predicate)) {
    throw new Error('行级过滤条件不能访问系统目录');
  }
};

const assertSupportedUserVariablePath = (path: string) => {
  const normalized = String(path || '').trim();
  if (supportedUserVariableExactPaths.has(normalized)) return;
  if (
    /^(?:attr|attrs|attribute|attributes|user\.attributes)\.[A-Za-z0-9_.-]+$/.test(
      normalized,
    )
  ) {
    return;
  }
  throw new Error(`行级过滤条件包含不支持的用户变量：${normalized || '-'}`);
};

export const validateRowFilterPredicateTemplate = (predicate: string) => {
  const raw = String(predicate || '').trim();
  assertSafePredicate(raw);
  const variablePattern = /\$\{([^}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = variablePattern.exec(raw))) {
    assertSupportedUserVariablePath(match[1]);
  }
  return raw;
};

export const validateDataAccessPolicyConfig = (value: any = {}) => {
  const policy = normalizeDataAccessPolicy(value);
  const errors: string[] = [];

  policy.rowFilters.forEach((filter, index) => {
    try {
      validateRowFilterPredicateTemplate(filter.predicate);
    } catch (error: any) {
      errors.push(
        `行级过滤 ${index + 1}${filter.modelKey ? `(${filter.modelKey})` : ''}: ${
          error.message || String(error)
        }`,
      );
    }
  });

  if (errors.length) {
    const error = new Error(
      `数据权限策略不可保存：${errors.join('；')}`,
    ) as Error & { statusCode?: number };
    error.statusCode = 400;
    throw error;
  }

  return policy;
};

export const materializeRowFilterPredicate = (
  predicate: string,
  userContext: DataAccessUserContext = {},
) => {
  const raw = String(predicate || '').trim();
  validateRowFilterPredicateTemplate(raw);
  const materialized = raw.replace(/\$\{([^}]+)\}/g, (_, path) =>
    sqlLiteral(readPathValue(path, userContext)),
  );
  if (/\$\{[^}]+\}/.test(materialized)) {
    throw new Error('行级过滤条件包含未解析的用户变量');
  }
  assertSafePredicate(materialized);
  return materialized;
};

const getManifestModel = (manifest: any, model: any) => {
  const rows = Array.isArray(manifest?.models) ? manifest.models : [];
  return rows.find(
    (item: any) =>
      item.name === model.referenceName ||
      item.referenceName === model.referenceName,
  );
};

const modelIdentities = (model: any, manifestModel: any) =>
  Array.from(
    new Set(
      [
        model.id,
        model.referenceName,
        model.displayName,
        model.sourceTableName,
        manifestModel?.name,
        manifestModel?.referenceName,
        manifestModel?.tableReference
          ? [
              manifestModel.tableReference.catalog,
              manifestModel.tableReference.schema,
              manifestModel.tableReference.table,
            ]
              .filter(Boolean)
              .join('.')
          : '',
      ]
        .map((item) => String(item || '').trim())
        .filter(Boolean),
    ),
  );

const relationAlternatives = (identity: string) => {
  const value = String(identity || '').trim();
  if (!value) return [];
  const parts = splitQualifiedIdentifier(value);
  const quoted = parts.map(quoteSqlIdentifier).join('.');
  const doubleQuoted = parts
    .map((part) => `"${unquoteIdentifier(part).replace(/"/g, '""')}"`)
    .join('.');
  return Array.from(new Set([value, quoted, doubleQuoted]));
};

const readCteNames = (sql: string) => {
  const names = new Set<string>();
  if (!/^\s*with\b/i.test(sql)) return names;
  const pattern =
    /(?:\bwith|,)\s+("(?:""|[^"])+"|[A-Za-z_][A-Za-z0-9_]*)\s+as\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(sql))) {
    names.add(normalizeIdentifier(match[1]));
  }
  return names;
};

const relationPatternFor = (relation: string) =>
  new RegExp(
    `(\\b(?:from|join)\\s+)(${escapeRegExp(relation)})(\\s+(?:as\\s+)?(?!(?:where|on|join|left|right|inner|full|cross|group|order|limit|union|having|qualify|window|fetch|offset|,|\\))\\b)(?:"(?:""|[^"])+"|[A-Za-z_][A-Za-z0-9_]*))?`,
    'gi',
  );

const rewriteModelRelation = ({
  sql,
  identities,
  predicate,
}: {
  sql: string;
  identities: string[];
  predicate: string;
}) => {
  const cteNames = readCteNames(sql);
  for (const identity of identities.sort(
    (left, right) => right.length - left.length,
  )) {
    const alternatives = relationAlternatives(identity).sort(
      (left, right) => right.length - left.length,
    );
    for (const relation of alternatives) {
      let replaced = false;
      const rewritten = sql.replace(
        relationPatternFor(relation),
        (full, prefix, matchedRelation, aliasPart = '') => {
          if (cteNames.has(normalizeIdentifier(matchedRelation))) return full;
          replaced = true;
          const alias = aliasPart.trim() || deriveAlias(matchedRelation);
          return `${prefix}(SELECT * FROM ${matchedRelation} WHERE ${predicate}) ${alias}`;
        },
      );
      if (replaced) return { sql: rewritten, applied: true };
    }
  }
  return { sql, applied: false };
};

export const applyRowFiltersToSql = ({
  sql,
  rowFilters,
  models,
  manifest,
  userContext,
}: {
  sql: string;
  rowFilters: RowFilterPolicy[];
  models: any[];
  manifest: any;
  userContext?: DataAccessUserContext;
}) => {
  let nextSql = String(sql || '')
    .trim()
    .replace(/;+\s*$/, '');
  const appliedFilters: AppliedRowFilter[] = [];
  const configured = Array.isArray(rowFilters) ? rowFilters : [];
  if (!configured.length || !nextSql) {
    return { sql: nextSql, rewritten: false, appliedFilters };
  }

  for (const filter of configured) {
    const predicate = materializeRowFilterPredicate(
      filter.predicate,
      userContext,
    );
    const matches = (models || []).filter((model) => {
      const manifestModel = getManifestModel(manifest, model);
      return modelIdentities(model, manifestModel).some(
        (identity) =>
          normalizeIdentifier(identity) ===
          normalizeIdentifier(filter.modelKey),
      );
    });

    for (const model of matches) {
      const manifestModel = getManifestModel(manifest, model);
      const identities = modelIdentities(model, manifestModel);
      const rewritten = rewriteModelRelation({
        sql: nextSql,
        identities,
        predicate,
      });
      if (!rewritten.applied) continue;
      nextSql = rewritten.sql;
      appliedFilters.push({
        modelKey: filter.modelKey,
        modelName: model.displayName || model.referenceName || String(model.id),
        predicate,
      });
    }
  }

  return {
    sql: nextSql,
    rewritten: appliedFilters.length > 0,
    appliedFilters,
  };
};
