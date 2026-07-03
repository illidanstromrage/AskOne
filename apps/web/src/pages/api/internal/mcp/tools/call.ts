import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import crypto from 'crypto';
import { components } from '@/common';
import { transformToObjects } from '@server/utils/dataUtils';
import { PreviewDataResponse } from '@server/services/queryService';
import { getConfig } from '@/apollo/server/config';
import { normalizeAskOneToolName } from '@/server/projectMcpRegistry';
import { assertProjectToolAllowed } from '@/server/runtimeTools/projectToolAccess';
import { getDefaultProviderForTool } from '@/server/runtimeTools/registry';
import { buildPptMasterExecutionSpec } from '@/server/runtimeTools/pptMasterAdapter';
import { getAuthorizedModelKeys, isModelVisible } from '@/lib/authorization';
import { assertInternalBearerToken } from '@/lib/internalAuth';
import {
  applyRowFiltersToSql,
  normalizeDataAccessPolicy,
} from '@/lib/dataAccessPolicy';
import { recordAuditEvent } from '@/lib/audit';
import {
  compactMetadata,
  groupModelColumnsByModelId,
} from '@/server/askOneMetadata';
import {
  buildCountSql,
  buildQueryRowCount,
  readPositiveInteger,
  readCountValue,
  resolveQueryPreviewLimit,
} from '@/server/askOneQueryPreview';
import { callSupersetTool } from '@/server/intelligentReports/supersetTools';

const { deployService, queryService } = components;
const queryPreviewDefaultLimit = readPositiveInteger(
  process.env.ASKDATA_QUERY_PREVIEW_DEFAULT_LIMIT,
  50,
);
const queryPreviewMaxLimit = readPositiveInteger(
  process.env.ASKDATA_QUERY_PREVIEW_MAX_LIMIT,
  500,
);

const metadataHeaders = () => {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
};

const readConfigValue = async (namespace: string, key: string) => {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) return {};
  try {
    const response = await axios.get(
      `${config.wrenMetadataEndpoint}/v1/config/${namespace}/${encodeURIComponent(key)}`,
      { headers: metadataHeaders() },
    );
    return response.data?.value || {};
  } catch (error: any) {
    if (error.response?.status === 404) return {};
    throw error;
  }
};

const assertReadOnlySql = (sql: string) => {
  const normalized = sql
    .trim()
    .replace(/;+\s*$/, '')
    .toLowerCase();
  if (!/^(select|with)\b/.test(normalized)) {
    throw new Error('分析助手只允许执行 SELECT/WITH 只读 SQL');
  }
  if (
    /\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|merge|call|execute)\b/.test(
      normalized,
    )
  ) {
    throw new Error('SQL 包含非只读关键字，已阻止执行');
  }
  if (/\b(information_schema|pg_catalog)\b/.test(normalized)) {
    throw new Error(
      '分析助手不能查询系统目录，请先使用 metadata 返回的数据模型和字段生成业务 SQL',
    );
  }
};

const normalizeToolName = (tool: string) => {
  return normalizeAskOneToolName(tool);
};

const readProjectContext = async (projectId: number) => {
  const project = await components.projectRepository.findOneBy({
    id: projectId,
  });
  if (!project) throw new Error(`项目 ${projectId} 不存在`);
  const deployment = await deployService.getLastDeployment(projectId);
  const manifest = deployment?.manifest || { models: [], relationships: [] };
  return { project, manifest };
};

const readHeader = (req: NextApiRequest, name: string) => {
  const value = req.headers[name.toLowerCase()];
  if (Array.isArray(value)) return String(value[0] || '');
  return String(value || '');
};

const readRequestUserContext = (req: NextApiRequest, args: any = {}) => ({
  userId: readHeader(req, 'x-askdata-user-id') || args.context?.userId || '',
  email:
    readHeader(req, 'x-askdata-user-email') ||
    args.context?.userEmail ||
    args.context?.email ||
    '',
  roles: (readHeader(req, 'x-askdata-user-roles') || '')
    .split(',')
    .map((role) => role.trim())
    .filter(Boolean)
    .concat(
      Array.isArray(args.context?.roles)
        ? args.context.roles.map((role: any) => String(role).trim())
        : [],
    )
    .filter(Boolean),
  attributes: readHeader(req, 'x-askdata-user-attributes')
    ? parseJsonValue(readHeader(req, 'x-askdata-user-attributes'))
    : args.context?.attributes || {},
});

const readDataAccessPolicy = async () =>
  normalizeDataAccessPolicy(await readConfigValue('permission', 'default'));

const parseJsonValue = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const metadataTool = async (
  projectId: number,
  options: {
    compact?: boolean;
    question?: string;
    limit?: number;
    userEmail?: string;
    roles?: string[];
  } = {},
) => {
  const { project, manifest } = await readProjectContext(projectId);
  const [models, dataAccessPolicy] = await Promise.all([
    components.modelRepository.findAllBy({ projectId }),
    readDataAccessPolicy(),
  ]);
  const authorizedKeys = await getAuthorizedModelKeys({
    projectId,
    email: options.userEmail,
    roles: options.roles,
  });
  const visibleModels = models.filter((model) =>
    isModelVisible(model, authorizedKeys),
  );
  const visibleReferenceNames = new Set(
    visibleModels.map((model) => model.referenceName),
  );
  const visibleManifest = {
    ...manifest,
    models: Array.isArray((manifest as any).models)
      ? (manifest as any).models.filter((model: any) =>
          visibleReferenceNames.has(model.name || model.referenceName),
        )
      : [],
  };
  if (options.compact) {
    const columns =
      await components.modelColumnRepository.findColumnsByModelIds(
        visibleModels.map((model) => model.id),
      );
    return compactMetadata({
      project,
      manifest: visibleManifest,
      models: visibleModels,
      question: options.question,
      limit: options.limit,
      dataAccessPolicy,
      modelColumnsByModelId: groupModelColumnsByModelId(columns),
    });
  }

  return {
    project: {
      id: project.id,
      name: project.displayName,
      type: project.type,
    },
    manifest: visibleManifest,
    models: visibleModels.map((model) => ({
      id: model.id,
      displayName: model.displayName,
      referenceName: model.referenceName,
      sourceTableName: model.sourceTableName,
      properties: model.properties,
    })),
    dataAccessPolicy,
  };
};

const businessTermsTool = async (projectId: number) => {
  const instructions = await components.instructionRepository.findAllBy({
    projectId,
  });
  return {
    items: instructions.map((item) => ({
      id: item.id,
      instruction: item.instruction,
      questions: item.questions,
      isDefault: item.isDefault,
    })),
  };
};

const sqlExamplesTool = async (projectId: number) => {
  const sqlPairs = await components.sqlPairRepository.findAllBy({ projectId });
  return {
    items: sqlPairs.map((item) => ({
      id: item.id,
      question: item.question,
      sql: item.sql,
    })),
  };
};

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizeSqlIdentifier = (value: string) =>
  String(value || '')
    .trim()
    .replace(/;+$/, '')
    .replace(/`/g, '"')
    .split('.')
    .map((part) => part.trim().replace(/^"|"$/g, ''))
    .filter(Boolean)
    .join('.');

const stripSqlLiterals = (sql: string) =>
  String(sql || '')
    .replace(/'([^']|'')*'/g, "''")
    .replace(/"([^"]|"")*"/g, (match) => match);

export const extractSqlTableReferences = (sql: string) => {
  const normalized = stripSqlLiterals(sql);
  const references: string[] = [];
  const pattern =
    /\b(?:from|join)\s+((?:"[^"]+"|`[^`]+`|[A-Za-z_][\w$]*)(?:\s*\.\s*(?:"[^"]+"|`[^`]+`|[A-Za-z_][\w$]*)){0,2})/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalized))) {
    const before = normalized.slice(match.index, pattern.lastIndex);
    if (/\b(?:from|join)\s*\(/i.test(before)) continue;
    const identifier = normalizeSqlIdentifier(match[1]);
    if (identifier) references.push(identifier);
  }
  return Array.from(new Set(references));
};

const extractSqlCteNames = (sql: string) => {
  const text = stripSqlLiterals(sql).trim();
  if (!/^with\b/i.test(text)) return new Set<string>();
  const ctes = new Set<string>();
  const pattern =
    /(?:with|,)\s+(?:"([^"]+)"|`([^`]+)`|([A-Za-z_][\w$]*))\s+as\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    ctes.add(normalizeSqlIdentifier(match[1] || match[2] || match[3]));
  }
  return ctes;
};

const collectKnownSqlModelIdentifiers = (models: any[], manifest: any) => {
  const modelRows = Array.isArray(manifest?.models) ? manifest.models : [];
  const identifiers = new Set<string>();
  const add = (value?: string | null) => {
    const normalized = normalizeSqlIdentifier(String(value || ''));
    if (!normalized) return;
    identifiers.add(normalized.toLowerCase());
    const parts = normalized.split('.');
    if (parts.length > 1) identifiers.add(parts.slice(-1)[0].toLowerCase());
  };
  modelRows.forEach((model: any) => {
    add(model.name || model.referenceName);
    const tableReference = model.tableReference || {};
    const tableParts = [
      tableReference.catalog,
      tableReference.schema,
      tableReference.table,
    ].filter(Boolean);
    if (tableParts.length) {
      add(tableParts.join('.'));
      add(tableParts.slice(-2).join('.'));
    }
  });
  models.forEach((model) => {
    const properties = parseJsonValue(model.properties);
    add(model.referenceName);
    add(model.sourceTableName);
    add(properties.fullyQualifiedName);
  });
  return identifiers;
};

export const assertSqlReferencesKnownModels = ({
  sql,
  models,
  manifest,
}: {
  sql: string;
  models: any[];
  manifest: any;
}) => {
  const references = extractSqlTableReferences(sql);
  if (!references.length) return;
  const cteNames = extractSqlCteNames(sql);
  const knownIdentifiers = collectKnownSqlModelIdentifiers(models, manifest);
  const unknown = references.filter((reference) => {
    const normalized = normalizeSqlIdentifier(reference).toLowerCase();
    if (!normalized) return false;
    if (cteNames.has(normalized)) return false;
    const parts = normalized.split('.');
    return (
      !knownIdentifiers.has(normalized) &&
      !knownIdentifiers.has(parts.slice(-2).join('.')) &&
      !knownIdentifiers.has(parts.slice(-1)[0])
    );
  });
  if (!unknown.length) return;
  const error = new Error(
    `SQL 引用了当前项目 metadata 未确认的数据模型或表：${unknown.join('、')}。请先调用 metadata 工具选择候选模型，并只使用返回的 referenceName 或已确认表引用生成 SQL。`,
  ) as Error & { statusCode?: number };
  error.statusCode = 400;
  throw error;
};

const normalizePhysicalTablesToModels = (
  sql: string,
  manifest: any,
  models: any[],
) => {
  let normalizedSql = sql;
  const replacements: Array<{ from: string; to: string }> = [];
  const modelRows = Array.isArray(manifest?.models) ? manifest.models : [];
  const modelByName = new Map(
    modelRows.map((model: any) => [model.name, model]),
  );

  models.forEach((model) => {
    const manifestModel: any =
      modelByName.get(model.referenceName) ||
      modelRows.find((item: any) => item.name === model.referenceName);
    const target = manifestModel?.name || model.referenceName;
    if (!target) return;

    const properties = parseJsonValue(model.properties);
    const tableReference = manifestModel?.tableReference || {};
    const tableParts = [
      tableReference.catalog,
      tableReference.schema,
      tableReference.table,
    ].filter(Boolean);
    const aliases = [
      model.sourceTableName,
      model.displayName,
      properties.fullyQualifiedName,
      tableParts.length >= 3 ? tableParts.join('.') : '',
      tableParts.length >= 2 ? tableParts.slice(-2).join('.') : '',
    ]
      .filter((value) => value && value !== target)
      .map(String);

    Array.from(new Set(aliases))
      .sort((a, b) => b.length - a.length)
      .forEach((alias) => replacements.push({ from: alias, to: target }));
  });

  replacements
    .sort((a, b) => b.from.length - a.from.length)
    .forEach(({ from, to }) => {
      normalizedSql = normalizedSql.replace(
        new RegExp(
          `(?<![A-Za-z0-9_"])${escapeRegExp(from)}(?![A-Za-z0-9_"])`,
          'g',
        ),
        to,
      );
    });

  return {
    sql: normalizedSql,
    changed: normalizedSql !== sql,
  };
};

const containsSqlIdentifier = (sql: string, identifier?: string | null) => {
  if (!identifier) return false;
  const escaped = escapeRegExp(String(identifier));
  return new RegExp(
    `(?<![A-Za-z0-9_"])("?${escaped}"?)(?![A-Za-z0-9_"])`,
    'i',
  ).test(sql);
};

const assertSqlModelAccess = async ({
  projectId,
  sql,
  models,
  manifest,
  userEmail,
  roles,
}: {
  projectId: number;
  sql: string;
  models: any[];
  manifest: any;
  userEmail?: string;
  roles?: string[];
}) => {
  const authorizedKeys = await getAuthorizedModelKeys({
    projectId,
    email: userEmail,
    roles,
  });
  if (!authorizedKeys) return;
  const modelRows = Array.isArray(manifest?.models) ? manifest.models : [];
  const manifestByName = new Map(
    modelRows.map((model: any) => [model.name || model.referenceName, model]),
  );
  const denied = models.filter(
    (model) => !isModelVisible(model, authorizedKeys),
  );
  const matched = denied.filter((model) => {
    const manifestModel =
      manifestByName.get(model.referenceName) ||
      modelRows.find((item: any) => item.name === model.referenceName);
    return [model.referenceName, manifestModel?.name, model.displayName].some(
      (identifier) => containsSqlIdentifier(sql, identifier),
    );
  });
  if (!matched.length) return;
  const error = new Error(
    `SQL 引用了未授权模型：${matched
      .map((model) => model.displayName || model.referenceName || model.id)
      .join(', ')}`,
  ) as Error & { statusCode?: number };
  error.statusCode = 403;
  throw error;
};

const formatUpstreamError = (error: any, context: Record<string, any>) => {
  const status = error.response?.status;
  const data = error.response?.data;
  const details =
    typeof data === 'string'
      ? data
      : data
        ? JSON.stringify(data)
        : error.message;
  const payload = {
    message: status
      ? `查询服务返回 HTTP ${status}`
      : error.message || '查询执行失败',
    details,
    ...context,
  };
  const wrapped = new Error(JSON.stringify(payload)) as Error & {
    statusCode?: number;
  };
  wrapped.statusCode = status || 500;
  return wrapped;
};

const extractErrorGovernance = (error: any) =>
  error?.governance ||
  error?.response?.data?.governance ||
  error?.extensions?.governance ||
  null;

const maskScalarValue = (value: any, maskType: string) => {
  if (value === null || value === undefined) return value;
  const text = String(value);
  if (maskType === 'redact') return '[REDACTED]';
  if (maskType === 'hash') {
    return `sha256:${crypto
      .createHash('sha256')
      .update(text)
      .digest('hex')
      .slice(0, 16)}`;
  }
  if (text.length <= 4) return '*'.repeat(text.length || 1);
  return `${text.slice(0, 2)}${'*'.repeat(Math.min(text.length - 4, 8))}${text.slice(-2)}`;
};

const applyColumnMasks = (records: any[], columnMasks: any[]) => {
  if (!records.length || !columnMasks.length) {
    return { records, appliedMasks: [] as any[] };
  }
  const masksByColumn = new Map(
    columnMasks.map((mask) => [mask.columnName.toLowerCase(), mask]),
  );
  const applied = new Map<string, any>();
  const maskedRecords = records.map((record) =>
    Object.entries(record || {}).reduce(
      (next: Record<string, any>, [key, value]) => {
        const mask = masksByColumn.get(String(key).toLowerCase());
        if (!mask) {
          next[key] = value;
          return next;
        }
        next[key] = maskScalarValue(value, mask.maskType);
        applied.set(key, {
          columnName: key,
          maskType: mask.maskType,
          modelKey: mask.modelKey,
        });
        return next;
      },
      {},
    ),
  );
  return {
    records: maskedRecords,
    appliedMasks: Array.from(applied.values()),
  };
};

const queryTool = async ({
  projectId,
  sql,
  limit,
  userEmail,
  roles,
  userId,
  userAttributes,
}: {
  projectId: number;
  sql: string;
  limit?: number;
  userEmail?: string;
  roles?: string[];
  userId?: string;
  userAttributes?: Record<string, any>;
}) => {
  if (!sql || typeof sql !== 'string') {
    throw new Error('sql is required');
  }
  assertReadOnlySql(sql);
  const [{ project, manifest }, models, dataAccessPolicy] = await Promise.all([
    readProjectContext(projectId),
    components.modelRepository.findAllBy({ projectId }),
    readDataAccessPolicy(),
  ]);
  const normalized = normalizePhysicalTablesToModels(sql, manifest, models);
  assertSqlReferencesKnownModels({
    sql: normalized.sql,
    models,
    manifest,
  });
  await assertSqlModelAccess({
    projectId,
    sql: normalized.sql,
    models,
    manifest,
    userEmail,
    roles,
  });
  let rowFiltered: ReturnType<typeof applyRowFiltersToSql>;
  try {
    rowFiltered = applyRowFiltersToSql({
      sql: normalized.sql,
      rowFilters: dataAccessPolicy.rowFilters,
      models,
      manifest,
      userContext: {
        userId,
        email: userEmail,
        roles,
        attributes: userAttributes,
      },
    });
  } catch (error: any) {
    error.statusCode = 403;
    throw error;
  }
  assertReadOnlySql(rowFiltered.sql);
  let result: PreviewDataResponse | boolean;
  let previewLimit: ReturnType<typeof resolveQueryPreviewLimit> | undefined;
  let totalRows: number | undefined;
  try {
    previewLimit = resolveQueryPreviewLimit(limit, {
      defaultLimit: queryPreviewDefaultLimit,
      maxLimit: queryPreviewMaxLimit,
    });
    result = (await queryService.preview(rowFiltered.sql, {
      project,
      manifest,
      limit: previewLimit.appliedLimit,
      modelingOnly: false,
    })) as PreviewDataResponse;
    const countSql = buildCountSql(rowFiltered.sql);
    if (countSql) {
      const countResult = (await queryService.preview(countSql, {
        project,
        manifest,
        limit: 1,
        modelingOnly: false,
      })) as PreviewDataResponse;
      if (typeof countResult !== 'boolean') {
        totalRows = readCountValue(
          transformToObjects(countResult.columns, countResult.data)[0],
        );
      }
    }
  } catch (error: any) {
    throw formatUpstreamError(error, {
      originalSql: sql,
      normalizedSql: normalized.sql,
      executedSql: rowFiltered.sql,
      normalized: normalized.changed || rowFiltered.rewritten,
      projectId,
      dataSource: project.type,
    });
  }
  if (typeof result === 'boolean') {
    throw new Error('查询没有返回可预览数据');
  }
  const rawRecords = transformToObjects(result.columns, result.data);
  const masked = applyColumnMasks(rawRecords, dataAccessPolicy.columnMasks);
  const returnedRows = result.data?.length || 0;
  const rowCount = buildQueryRowCount({
    returnedRows,
    totalRows,
    limit:
      previewLimit ||
      resolveQueryPreviewLimit(limit, {
        defaultLimit: queryPreviewDefaultLimit,
        maxLimit: queryPreviewMaxLimit,
      }),
    sql: rowFiltered.sql,
  });
  return {
    originalSql: sql,
    normalizedSql: normalized.sql,
    executedSql: rowFiltered.sql,
    normalized: normalized.changed || rowFiltered.rewritten,
    columns: result.columns,
    records: masked.records,
    totalRows,
    returnedRows,
    rowCount,
    dataAccess: {
      modelAuthorizationMode: dataAccessPolicy.modelAuthorizationMode,
      rowFiltersConfigured: dataAccessPolicy.rowFilters.length,
      rowFiltersApplied: rowFiltered.appliedFilters,
      rowFilterRewriteApplied: rowFiltered.rewritten,
      columnMasksApplied: masked.appliedMasks,
    },
  };
};

export const callAskDataTool = async ({
  tool,
  args,
  projectId,
  userContext,
}: {
  tool: string;
  args: any;
  projectId: number;
  userContext?: {
    userId?: string;
    email?: string;
    roles?: string[];
    attributes?: Record<string, any>;
  };
}) => {
  if (tool === 'askdata.metadata') {
    return metadataTool(projectId, {
      compact: Boolean(args.compact),
      question: String(args.question || ''),
      limit: Number(args.limit || 20),
      userEmail: userContext?.email,
      roles: userContext?.roles,
    });
  }
  if (tool === 'askdata.business_terms') {
    return businessTermsTool(projectId);
  }
  if (tool === 'askdata.sql_examples') {
    return sqlExamplesTool(projectId);
  }
  if (tool === 'askdata.query') {
    return queryTool({
      projectId,
      sql: args.sql,
      limit: args.limit,
      userEmail: userContext?.email,
      roles: userContext?.roles,
      userId: userContext?.userId,
      userAttributes: userContext?.attributes,
    });
  }
  if (tool.startsWith('superset.')) {
    return callSupersetTool(tool, {
      ...args,
      projectId: readPositiveInteger(args.projectId, projectId),
    });
  }
  if (tool === 'presentation.deck') {
    const provider = await getDefaultProviderForTool('presentation.deck');
    if (!provider)
      throw new Error('presentation.deck provider is not configured');
    return {
      route: {
        toolId: 'presentation.deck',
        provider: provider.provider,
        providerId: provider.id,
        adapter: provider.adapter,
      },
      executionSpec: buildPptMasterExecutionSpec(provider, {
        projectId,
        userId: userContext?.userId,
        sessionId: String(args.sessionId || args.context?.sessionId || ''),
        executionId: args.executionId,
        title: String(args.title || 'AskOne PPTX'),
        sourceArtifactIds: Array.isArray(args.sourceArtifactIds)
          ? args.sourceArtifactIds
          : [],
        sourceArtifacts: Array.isArray(args.sourceArtifacts)
          ? args.sourceArtifacts
          : [],
        sourceText: String(args.sourceText || args.markdown || ''),
        templateArtifactId: args.templateArtifactId,
      }),
      artifactContract: {
        required: true,
        primaryKind: 'pptx',
        registerAsArtifact: true,
      },
    };
  }
  const error = new Error(`未知 MCP 工具：${tool}`) as Error & {
    statusCode?: number;
  };
  error.statusCode = 404;
  throw error;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    assertInternalBearerToken(req);
    const tool = normalizeToolName(String(req.body?.tool || ''));
    const args = req.body?.arguments || {};
    const projectId = Number(args.context?.projectId || args.projectId);
    if (!Number.isFinite(projectId)) {
      throw new Error('projectId is required');
    }
    const userContext = readRequestUserContext(req, args);
    const access = await assertProjectToolAllowed({
      projectId,
      tool,
      userContext,
    });

    const startedAt = Date.now();
    const result = await callAskDataTool({
      tool,
      args: {
        ...args,
        question: String(args.question || req.body?.question || ''),
      },
      projectId,
      userContext,
    });
    await recordAuditEvent({
      eventType: 'mcp_tool',
      actorId: userContext.email,
      projectId,
      status: 'success',
      action: 'call',
      resourceType: 'tool',
      resourceId: tool,
      metadata: {
        tool,
        durationMs: Date.now() - startedAt,
        governance: access.governance,
        roles: userContext.roles,
        argsKeys: Object.keys(args || {}).filter((key) => key !== 'context'),
      },
    });
    res.status(200).json(result);
  } catch (error: any) {
    const requestTool = normalizeToolName(String(req.body?.tool || ''));
    const requestArgs = req.body?.arguments || {};
    const requestProjectId = Number(
      requestArgs.context?.projectId || requestArgs.projectId,
    );
    const userContext = readRequestUserContext(req, requestArgs);
    await recordAuditEvent({
      eventType: 'mcp_tool',
      actorId: userContext.email,
      projectId: Number.isFinite(requestProjectId)
        ? requestProjectId
        : undefined,
      status:
        error.statusCode === 403 || error.statusCode === 428
          ? 'blocked'
          : 'failed',
      action: 'call',
      resourceType: 'tool',
      resourceId: requestTool,
      metadata: {
        tool: requestTool,
        statusCode: error.statusCode || 500,
        error: error.message,
        governance: extractErrorGovernance(error),
        roles: userContext.roles,
      },
    });
    res.status(error.statusCode || 500).json({
      error: error.message,
      governance: extractErrorGovernance(error) || undefined,
    });
  }
}
