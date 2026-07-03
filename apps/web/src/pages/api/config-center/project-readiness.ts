import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import {
  canAccessFunctionalModule,
  getAuthorizedModelKeys,
  getFunctionalModuleAccess,
  getProjectConfig,
  isModelVisible,
} from '@/lib/authorization';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { summarizeDataAccessPolicyReadiness } from '@/lib/dataAccessPolicy';
import {
  DEFAULT_LLM_PROFILE_KEY,
  getDefaultLlmValue,
  getLlmProviderPreset,
  inferLlmProvider,
} from '@/lib/llmProfiles';
import { getPlatformConfigValue } from '@/lib/platformConfig';
import { readProjectMcpRuntimeConfig } from '@/server/projectMcpRegistry';
import { evaluateProjectToolAccess } from '@/server/runtimeTools/projectToolAccess';
import {
  summarizeProjectReadiness,
  summarizeSecretRefReadiness,
} from '@/server/projectReadiness';
import { listDatasourceConfigsCached } from '@/server/configCenter/metadataCache';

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

const readOptionalNumber = (value: any) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
};

const readSupersetTarget = (value: any = {}) => {
  const superset = value?.superset || {};
  return {
    datasetId: readOptionalNumber(
      superset.datasetId || value?.supersetDatasetId,
    ),
    databaseId: readOptionalNumber(
      superset.databaseId || value?.supersetDatabaseId,
    ),
    datasetName: String(
      superset.datasetName || value?.supersetDatasetName || '',
    ).trim(),
  };
};

const readLlmProfile = async (profile: string) => {
  const value: any = await getPlatformConfigValue('llm', profile).catch(
    () => ({}),
  );
  const defaultValue = getDefaultLlmValue();
  const fallbackModel =
    profile === DEFAULT_LLM_PROFILE_KEY
      ? process.env.GENERATION_MODEL ||
        process.env.ANTHROPIC_MODEL ||
        defaultValue.model
      : '';
  const provider = inferLlmProvider({
    ...value,
    provider: value.provider || process.env.GENERATION_PROVIDER,
    model: value.model || fallbackModel,
    apiBase:
      value.apiBase ||
      value.api_base ||
      process.env.GENERATION_API_BASE ||
      process.env.OPENAI_BASE_URL ||
      process.env.ANTHROPIC_BASE_URL,
  });
  const preset = getLlmProviderPreset(provider);
  const fallbackSecretRef =
    profile === DEFAULT_LLM_PROFILE_KEY
      ? process.env.GENERATION_API_KEY_SECRET_REF || preset.defaultSecretRef
      : '';
  const secretRef = String(value.secretRef || fallbackSecretRef || '');
  return {
    profile,
    provider: value.provider || (fallbackModel ? provider : ''),
    model: value.model || fallbackModel,
    secretRef,
    secretStatus: summarizeSecretRefReadiness(secretRef, Boolean(secretRef)),
  };
};

const summarizeExecutions = async (projectId: number) => {
  const rows = await components
    .knex('ask_execution')
    .where({ project_id: projectId })
    .orderBy('created_at', 'desc')
    .limit(50)
    .catch(() => []);
  const latestAnalyst = rows.find(
    (row: any) => row.executor_type === 'ANALYST',
  );
  const toolLogCountRow = latestAnalyst
    ? await components
        .knex('tool_execution_log')
        .where({ execution_id: latestAnalyst.id })
        .count('id as count')
        .first()
        .catch(() => ({ count: 0 }))
    : { count: 0 };
  return {
    total: rows.length,
    succeeded: rows.filter((row: any) => row.status === 'SUCCEEDED').length,
    failed: rows.filter((row: any) => row.status === 'FAILED').length,
    running: rows.filter((row: any) => row.status === 'RUNNING').length,
    fastAskCount: rows.filter((row: any) => row.executor_type === 'FAST_ASK')
      .length,
    analystCount: rows.filter((row: any) => row.executor_type === 'ANALYST')
      .length,
    toolLogCount: Number(toolLogCountRow?.count || 0),
  };
};

const summarizeAcceptance = (
  execution: Awaited<ReturnType<typeof summarizeExecutions>>,
) => {
  const checks = [
    execution.fastAskCount > 0,
    execution.analystCount > 0,
    execution.toolLogCount > 0,
  ];
  const passed = checks.filter(Boolean).length;
  return {
    total: checks.length,
    passed,
    missing: checks.length - passed,
    ready: passed === checks.length,
    status: passed === checks.length ? 'READY' : 'INCOMPLETE',
    grade:
      passed === checks.length
        ? 'A'
        : passed >= 2
          ? 'B'
          : passed >= 1
            ? 'C'
            : 'D',
  };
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

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const projectId =
      Number(req.query.projectId) || (await getDefaultProjectId(user));
    if (!projectId || !(await canAccessProject(user, projectId))) {
      res.status(403).json({ error: '无权访问当前项目' });
      return;
    }
    if (
      !(await canAccessFunctionalModule({
        projectId,
        email: user.email,
        roles: user.roles || [],
        module: 'settings',
      }))
    ) {
      res.status(403).json({ error: '无权查看项目上线自检' });
      return;
    }

    const [
      project,
      projectConfig,
      permissionConfig,
      userConfig,
      models,
      sqlPairs,
      instructions,
      authorizedModelKeys,
      moduleAccess,
      datasources,
      mcpRuntime,
      executionSummary,
    ] = await Promise.all([
      components.projectRepository.findOneBy({ id: projectId }),
      getProjectConfig(projectId).catch(() => ({})),
      getPlatformConfigValue('permission', 'default').catch(() => ({})),
      getPlatformConfigValue('user', 'default').catch(() => ({})),
      components.modelRepository.findAllBy({ projectId }),
      components.sqlPairRepository.findAllBy({ projectId }),
      components.instructionRepository.findAllBy({ projectId }),
      getAuthorizedModelKeys({
        projectId,
        email: user.email,
        roles: user.roles || [],
      }),
      getFunctionalModuleAccess({
        projectId,
        email: user.email,
        roles: user.roles || [],
      }),
      listDatasourceConfigsCached(),
      readProjectMcpRuntimeConfig(projectId),
      summarizeExecutions(projectId),
    ]);

    const datasource = getDatasourceForProject(datasources, projectId);
    const projectSupersetTarget = readSupersetTarget(projectConfig);
    const datasourceSupersetTarget = readSupersetTarget(
      datasource?.value || {},
    );
    const supersetTarget =
      projectSupersetTarget.datasetId || projectSupersetTarget.databaseId
        ? { ...projectSupersetTarget, source: 'project_config' }
        : datasourceSupersetTarget.datasetId ||
            datasourceSupersetTarget.databaseId
          ? { ...datasourceSupersetTarget, source: 'datasource_config' }
          : null;
    const llmProfile = String(
      (projectConfig as any).llmProfile || 'default_generation',
    );
    const llm = await readLlmProfile(llmProfile);
    const visibleModels = models.filter((model: any) =>
      isModelVisible(model, authorizedModelKeys),
    );
    const members = Array.isArray((userConfig as any).members)
      ? (userConfig as any).members
      : [];
    const dataAccessReadiness = summarizeDataAccessPolicyReadiness(
      permissionConfig,
      {
        projectId,
        modelCount: models.length,
        memberCount: members.length,
        sampleUserContext: {
          userId: user.userId,
          email: user.email,
          roles: user.roles || [],
          workspaceId: user.workspaceId,
        },
      },
    );
    const toolAccess = await Promise.all(
      [
        'askdata.metadata',
        'askdata.query',
        'askdata.business_terms',
        'askdata.sql_examples',
      ].map(async (tool) => {
        try {
          const result = await evaluateProjectToolAccess({
            projectId,
            tool,
            allowRequiresConfirmation: true,
          });
          return {
            toolId: result.toolId,
            allowed: result.allowed,
            reason: result.reason,
            governance: result.governance,
          };
        } catch (error: any) {
          return {
            toolId: tool,
            allowed: false,
            reason: error.message || '项目工具策略检查失败',
            governance: error.governance || {},
          };
        }
      }),
    );

    res.status(200).json(
      summarizeProjectReadiness({
        projectId,
        projectName: project?.displayName,
        datasource: datasource
          ? {
              key: datasource.key,
              name: datasource.value?.displayName,
              status: datasource.value?.status || 'active',
              value: datasource.value || {},
            }
          : null,
        supersetTarget,
        llm,
        functionalModules: moduleAccess.modules,
        totalModelCount: models.length,
        visibleModelCount: visibleModels.length,
        sqlPairCount: sqlPairs.length,
        instructionCount: instructions.length,
        memberCount: members.length,
        dataAccessSummary: dataAccessReadiness.summary,
        mcp: {
          allowedToolNames: mcpRuntime.allowedToolNames,
          servers: mcpRuntime.servers,
          enabledServers: mcpRuntime.enabledServers,
        },
        toolAccess,
        executionSummary,
        acceptanceSummary: summarizeAcceptance(executionSummary),
      }),
    );
  } catch (error: any) {
    res.status(error.response?.status || 502).json({
      error:
        error.response?.data?.detail || error.message || '项目上线自检失败',
    });
  }
}
