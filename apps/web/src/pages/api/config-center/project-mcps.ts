import type { NextApiRequest, NextApiResponse } from 'next';
import { getConfig } from '@/apollo/server/config';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import {
  canManageProjectSettings,
  canManageSystemSettings,
} from '@/lib/authorization';
import { recordAuditEvent } from '@/lib/audit';
import {
  readPlatformConfigValue,
  recordConfigHistory,
  writePlatformConfigValue,
} from '@/lib/configHistory';
import {
  PROJECT_MCP_NAMESPACE,
  normalizeProjectMcpConfig,
  normalizeProjectMcpServer,
  summarizeMcpServerCredential,
} from '@/server/projectMcpRegistry';
import {
  clearConfigCenterMetadataCache,
  listDatasourceConfigsCached,
  readMetadataConfigValueCached,
} from '@/server/configCenter/metadataCache';

const getDatasourceForProject = (datasources: any[], projectId: number) =>
  datasources.find((item) => {
    const projectIds = [
      item.value?.projectId,
      ...(item.value?.projectIds || []),
    ]
      .map((value: any) => Number(value))
      .filter((value: number) => Number.isFinite(value));
    return projectIds.includes(Number(projectId));
  });

const askOneSkillServers = (projectId: number) =>
  [
    {
      name: 'askone-intent-router',
      displayName: '意图路由 Skill',
      description:
        '先判断用户意图，区分问数、配置、产物生成、能力问答和澄清场景。',
    },
    {
      name: 'askone-metadata-grounding',
      displayName: '元数据对齐 Skill',
      description:
        '要求模型、字段、指标和 SQL 口径必须由项目 metadata、业务术语或 SQL 案例证明。',
    },
    {
      name: 'askone-data-analyst',
      displayName: '数据分析 Skill',
      description:
        '指导分析助手按项目 MCP 先查元数据、再执行受控查询并解释结果。',
    },
    {
      name: 'askone-sql-author',
      displayName: 'SQL 生成 Skill',
      description:
        '约束 SQL 生成、修正和安全边界，避免编造表字段或执行写操作。',
    },
    {
      name: 'askone-data-sampler',
      displayName: '数据预览 Skill',
      description:
        '处理 SELECT / LIMIT 等原始数据预览场景，避免把预览误判为分析结论。',
    },
    {
      name: 'askone-artifact-producer',
      displayName: '产物生成 Skill',
      description:
        '约束图表、Excel、Word、PPTX 等产物任务走文件产物闭环，而不是口头假完成。',
    },
  ].map((skill) => ({
    key: `askdata-project-${projectId}-skill-${skill.name}`,
    name: skill.displayName,
    type: 'skill',
    enabled: true,
    status: 'ready',
    endpoint: `internal://askone/skills/${skill.name}`,
    transport: 'internal',
    authType: 'managed',
    secretRef: '',
    toolNames: [],
    skillNames: [skill.name],
    resourceCount: 1,
    validationStatus: 'passed',
    validationReport: {},
    lastValidatedAt: '',
    lastValidatedBy: '',
    description: skill.description,
  }));

const mergeProjectMcpServer = (baseServer: any, savedServer: any = {}) => {
  const enabled =
    savedServer.enabled === undefined
      ? baseServer.enabled !== false
      : savedServer.enabled !== false;
  return {
    ...baseServer,
    ...savedServer,
    enabled,
    status: enabled
      ? savedServer.status && savedServer.status !== 'disabled'
        ? savedServer.status
        : baseServer.status
      : 'disabled',
    resourceCount:
      baseServer.type === savedServer.type || savedServer.type === undefined
        ? baseServer.resourceCount
        : savedServer.resourceCount || 0,
    validationStatus:
      savedServer.validationStatus || baseServer.validationStatus,
    validationReport:
      savedServer.validationReport || baseServer.validationReport || {},
    lastValidatedAt:
      savedServer.lastValidatedAt || baseServer.lastValidatedAt || '',
    lastValidatedBy:
      savedServer.lastValidatedBy || baseServer.lastValidatedBy || '',
  };
};

const mergeProjectMcpConfig = (baseItem: any, configValue: any = {}) => {
  const savedServers = (
    Array.isArray(configValue.servers) ? configValue.servers : []
  ).map((server: any, index: number) =>
    normalizeProjectMcpServer(server, index, Number(baseItem.projectId)),
  );
  const savedByKey = new Map(
    savedServers.map((server: any) => [server.key, server]),
  );
  const mergedServers = baseItem.servers.map((server: any) =>
    mergeProjectMcpServer(server, savedByKey.get(server.key)),
  );
  const baseKeys = new Set(baseItem.servers.map((server: any) => server.key));
  const externalServers = savedServers.filter(
    (server: any) => !baseKeys.has(server.key),
  );
  return {
    ...baseItem,
    servers: [...mergedServers, ...externalServers].map((server: any) => ({
      ...server,
      credentialStatus: summarizeMcpServerCredential(server),
    })),
    updatedAt: configValue.updatedAt || baseItem.generatedAt,
  };
};

const summarizeProjectMcpChange = (previousValue: any = {}, nextValue: any) => {
  const previousServers = Array.isArray(previousValue?.servers)
    ? previousValue.servers
    : [];
  const nextServers = Array.isArray(nextValue?.servers)
    ? nextValue.servers
    : [];
  const previousByKey = new Map<string, any>(
    previousServers.map((server: any) => [server.key, server]),
  );
  const nextByKey = new Map<string, any>(
    nextServers.map((server: any) => [server.key, server]),
  );
  const added = nextServers
    .filter((server: any) => !previousByKey.has(server.key))
    .map((server: any) => server.key);
  const removed = previousServers
    .filter((server: any) => !nextByKey.has(server.key))
    .map((server: any) => server.key);
  const enabled = nextServers
    .filter(
      (server: any) =>
        previousByKey.has(server.key) &&
        previousByKey.get(server.key)?.enabled === false &&
        server.enabled !== false,
    )
    .map((server: any) => server.key);
  const disabled = nextServers
    .filter(
      (server: any) =>
        previousByKey.has(server.key) &&
        previousByKey.get(server.key)?.enabled !== false &&
        server.enabled === false,
    )
    .map((server: any) => server.key);
  const configChanged = nextServers
    .filter((server: any) => {
      const previous = previousByKey.get(server.key);
      if (!previous) return false;
      return (
        previous.endpoint !== server.endpoint ||
        previous.transport !== server.transport ||
        previous.authType !== server.authType ||
        previous.secretRef !== server.secretRef ||
        JSON.stringify(previous.toolNames || []) !==
          JSON.stringify(server.toolNames || []) ||
        JSON.stringify(previous.skillNames || []) !==
          JSON.stringify(server.skillNames || [])
      );
    })
    .map((server: any) => server.key);
  return {
    added,
    removed,
    enabled,
    disabled,
    configChanged,
  };
};

const buildProjectMcp = async (project: any, datasources: any[]) => {
  const projectId = Number(project.id);
  const [models, sqlPairs, instructions, projectBinding, permission, savedMcp] =
    await Promise.all([
      components.modelRepository.findAllBy({ projectId }),
      components.sqlPairRepository.findAllBy({ projectId }),
      components.instructionRepository.findAllBy({ projectId }),
      readMetadataConfigValueCached('project', String(projectId)),
      readMetadataConfigValueCached('permission', 'default'),
      readMetadataConfigValueCached(PROJECT_MCP_NAMESPACE, String(projectId)),
    ]);
  const datasource = getDatasourceForProject(datasources, projectId);
  const allowedModelIds = Array.isArray(permission.defaultModelIds)
    ? permission.defaultModelIds.map((value: any) => Number(value))
    : [];
  const visibleModels = allowedModelIds.length
    ? models.filter((model) => allowedModelIds.includes(Number(model.id)))
    : models;

  const baseItem = {
    projectId,
    projectName: project.displayName,
    datasourceType: project.type,
    datasourceKey: datasource?.key || '',
    llmProfile: projectBinding.llmProfile || 'default_generation',
    generatedAt: new Date().toISOString(),
    servers: [
      {
        key: `askdata-project-${projectId}-metadata`,
        name: '数据模型元数据 MCP',
        type: 'metadata',
        enabled: true,
        status: visibleModels.length ? 'ready' : 'empty',
        endpoint: 'internal://askdata/metadata',
        transport: 'internal',
        authType: 'managed',
        secretRef: '',
        toolNames: ['askdata.metadata'],
        resourceCount: visibleModels.length,
        validationStatus: 'passed',
        validationReport: {},
        lastValidatedAt: '',
        lastValidatedBy: '',
        description:
          '向分析助手暴露当前项目内用户可见的数据模型、字段、物理表和关系。',
      },
      {
        key: `askdata-project-${projectId}-terms`,
        name: '业务术语 MCP',
        type: 'business_terms',
        enabled: true,
        status: instructions.length ? 'ready' : 'empty',
        endpoint: 'internal://askdata/business-terms',
        transport: 'internal',
        authType: 'managed',
        secretRef: '',
        toolNames: ['askdata.business_terms'],
        resourceCount: instructions.length,
        validationStatus: 'passed',
        validationReport: {},
        lastValidatedAt: '',
        lastValidatedBy: '',
        description: '向分析助手暴露业务术语、业务规则和问法约束。',
      },
      {
        key: `askdata-project-${projectId}-sql-pairs`,
        name: '问题与 SQL 案例 MCP',
        type: 'sql_pairs',
        enabled: true,
        status: sqlPairs.length ? 'ready' : 'empty',
        endpoint: 'internal://askdata/sql-examples',
        transport: 'internal',
        authType: 'managed',
        secretRef: '',
        toolNames: ['askdata.sql_examples'],
        resourceCount: sqlPairs.length,
        validationStatus: 'passed',
        validationReport: {},
        lastValidatedAt: '',
        lastValidatedBy: '',
        description: '向分析助手暴露人工确认过的问题与 SQL 案例。',
      },
      {
        key: `askdata-project-${projectId}-datasource`,
        name: '数据源查询 MCP',
        type: 'datasource',
        enabled: true,
        status: datasource ? 'ready' : 'missing',
        endpoint: 'internal://askdata/query',
        transport: 'internal',
        authType: 'managed',
        secretRef: '',
        toolNames: ['askdata.query'],
        resourceCount: datasource ? 1 : 0,
        validationStatus: datasource ? 'passed' : 'warning',
        validationReport: {},
        lastValidatedAt: '',
        lastValidatedBy: '',
        description:
          '向分析助手提供受控的只读查询工具；连接密钥不直接暴露给 Agent。',
      },
      ...askOneSkillServers(projectId),
    ],
  };
  return mergeProjectMcpConfig(baseItem, savedMcp || {});
};

const listManagedProjects = async (
  user: ReturnType<typeof getSessionFromRequest>,
) => {
  const projects = await components.projectRepository.findAll({
    order: 'id',
  });
  if (canManageSystemSettings(user?.roles || [])) return projects;
  const manageableProjects = [];
  for (const project of projects) {
    if (
      await canManageProjectSettings({
        projectId: Number(project.id),
        email: user?.email,
        roles: user?.roles || [],
      })
    ) {
      manageableProjects.push(project);
    }
  }
  return manageableProjects;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (!['GET', 'PUT'].includes(req.method || '')) {
    res.setHeader('Allow', 'GET, PUT');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const projects = await listManagedProjects(user);
    const datasources = await listDatasourceConfigsCached();
    if (req.method === 'GET') {
      const items = await Promise.all(
        projects.map((project) => buildProjectMcp(project, datasources)),
      );
      res.status(200).json({ items });
      return;
    }

    const config = getConfig();
    if (!config.wrenMetadataEndpoint) {
      res.status(503).json({ error: 'Metadata service is not configured' });
      return;
    }

    const requestItems = Array.isArray(req.body?.items)
      ? req.body.items
      : req.body?.projectId
        ? [req.body]
        : [];
    if (!requestItems.length) {
      res.status(400).json({ error: 'items is required' });
      return;
    }

    const allowedProjectIds = new Set(
      projects.map((project) => Number(project.id)),
    );
    const deniedProjectIds = requestItems
      .map((item: any) => Number(item.projectId))
      .filter(
        (projectId: number) =>
          !Number.isFinite(projectId) || !allowedProjectIds.has(projectId),
      );
    if (deniedProjectIds.length) {
      res.status(403).json({
        error: `无权修改项目 MCP：${Array.from(new Set(deniedProjectIds)).join(
          ', ',
        )}`,
      });
      return;
    }

    const normalizedItems = requestItems.map((item: any) =>
      normalizeProjectMcpConfig(Number(item.projectId), item),
    );
    await Promise.all(
      normalizedItems.map(async (item: any) => {
        const key = String(item.projectId);
        const previousValue = await readPlatformConfigValue(
          PROJECT_MCP_NAMESPACE,
          key,
        );
        const nextValue = {
          ...item,
          updatedAt: new Date().toISOString(),
          updatedBy: user.email,
        };
        const changeSummary = summarizeProjectMcpChange(
          previousValue,
          nextValue,
        );
        await writePlatformConfigValue(PROJECT_MCP_NAMESPACE, key, nextValue);
        clearConfigCenterMetadataCache({
          namespace: PROJECT_MCP_NAMESPACE,
          key,
        });
        await recordAuditEvent({
          eventType: 'platform_config',
          actorId: user.email,
          workspaceId: user.workspaceId,
          projectId: item.projectId,
          status: 'success',
          action: 'upsert',
          resourceType: PROJECT_MCP_NAMESPACE,
          resourceId: key,
          metadata: {
            serverCount: item.servers.length,
            enabledCount: item.servers.filter((server: any) => server.enabled)
              .length,
            changeSummary,
            roles: user.roles,
          },
        });
        await recordConfigHistory({
          namespace: PROJECT_MCP_NAMESPACE,
          key,
          action: 'upsert',
          actorId: user.email,
          workspaceId: user.workspaceId,
          projectId: item.projectId,
          previousValue,
          nextValue,
          metadata: {
            serverCount: item.servers.length,
            changeSummary,
            roles: user.roles,
          },
        });
      }),
    );

    const items = await Promise.all(
      projects.map((project) => buildProjectMcp(project, datasources)),
    );
    res.status(200).json({ items });
  } catch (error: any) {
    res.status(error.response?.status || 502).json({
      error: error.response?.data?.detail || error.message,
    });
  }
}
