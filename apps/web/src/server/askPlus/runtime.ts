import axios from 'axios';
import { components } from '@/common';
import { getConfig } from '@/apollo/server/config';
import {
  buildArtifactDownloadHeaders,
  buildArtifactDownloadUrl,
  getArtifactById,
  getArtifactParseResultStorageKey,
  normalizeAttachmentProcessingMode,
  readArtifactContentBase64,
  waitForArtifactParseResult,
} from '@/server/artifacts';
import { getInternalBearerToken } from '@/lib/internalAuth';
import { buildAttachmentMarkdown } from '@/server/attachmentMarkdown';
import {
  GooseAcpClient,
  callGooseAcpOnce,
} from '@/server/askPlus/gooseAcpClient';
import { buildNativeMcpServers } from '@/server/askPlus/runtimeMcpServers';
import {
  classifyAskPlusOutputRoute,
  formatAskOneScopeGuardPrompt,
  formatAttachmentScopeGuardPrompt,
  formatArtifactToolPrompt,
  formatDemandMaturityPrompt,
  isAskPlusGeneralCapabilityIntroQuestion,
  stripNegatedArtifactMentions,
} from '@/server/askPlus/runtimeCapabilities';
import { deriveStructuredOutputFromToolCalls } from '@/server/askPlus/structuredOutput';
import { readProjectRuntimeToolPolicy } from '@/server/runtimeTools/registry';
import { normalizePptEngine } from '@/server/runtimeTools/pptEngineRouter';
import {
  ASKONE_BUILTIN_SKILL_NAMES,
  readProjectMcpRuntimeConfig,
} from '@/server/projectMcpRegistry';
import { sanitizeVisibleAssistantContent } from '@/utils/visibleAssistantContent';
import { EMPTY_LLM_OUTPUT_USER_MESSAGE } from '@/server/askPlus/executionError';
import { getStaticAskCapabilityReply } from '@/server/askCapabilityReply';
import {
  buildGooseRuntimeKey,
  resolveDeepAnalysisRuntimeScope,
} from '@/server/goosePlatform/runtimeScope';
import {
  buildGooseRuntimeRecoveryPackage,
  formatGooseRuntimeRecoveryPrompt,
} from '@/server/goosePlatform/recoveryPackage';
import {
  buildRuntimeManagerProxyEndpointForNode,
  getDefaultRuntimeManagerEndpoint,
  getDefaultRuntimeManagerNode,
  getRuntimeManagerNodes,
  resolveProjectRuntimePlacement,
  type RuntimeManagerNode,
} from './runtimePlacement';
import { findRuntimeInspectionAcrossNodes } from './runtimeManagerRouting';
import { buildProjectCapabilityView } from '@/server/capabilityCenter/registry';
import {
  filterRuntimeToolPoliciesByManifest,
  normalizeManifestList,
} from '@/server/capabilityCenter/manifestBoundary';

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

const listDatasourceConfigs = async () => {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) return [];
  try {
    const response = await axios.get(
      `${config.wrenMetadataEndpoint}/v1/datasources`,
      { headers: metadataHeaders() },
    );
    return response.data?.items || [];
  } catch {
    return [];
  }
};

export const readProjectLlmProfile = async (projectId: number) => {
  const value = await readConfigValue('project', String(projectId));
  return value.llmProfile || 'default_generation';
};

export const resolveEffectiveAskPlusLlmProfile = async ({
  projectId,
  sessionLlmProfile,
  readProjectLlmProfile: readProjectLlmProfileOverride = readProjectLlmProfile,
}: {
  projectId: number;
  sessionLlmProfile?: string | null;
  readProjectLlmProfile?: (projectId: number) => Promise<string>;
}) => {
  const fallback = sessionLlmProfile || 'default_generation';
  try {
    return (await readProjectLlmProfileOverride(projectId)) || fallback;
  } catch {
    return fallback;
  }
};

const readPositiveInteger = (value: any, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

const buildAskPlusRuntimePolicy = () => ({
  memoryBytes: readPositiveInteger(
    process.env.ASK_PLUS_RUNTIME_MEMORY_BYTES ||
      process.env.GOOSE_RUNTIME_MEMORY_BYTES,
    8 * 1024 * 1024 * 1024,
  ),
  idleTimeoutMs: readPositiveInteger(
    process.env.ASK_PLUS_RUNTIME_IDLE_TIMEOUT_MS ||
      process.env.ASK_PLUS_IDLE_TIMEOUT_MS ||
      process.env.GOOSE_IDLE_TIMEOUT_MS,
    30 * 60 * 1000,
  ),
  prewarmIdleTimeoutMs: readPositiveInteger(
    process.env.ASK_PLUS_RUNTIME_PREWARM_IDLE_TIMEOUT_MS ||
      process.env.GOOSE_PREWARM_IDLE_TIMEOUT_MS,
    5 * 60 * 1000,
  ),
  nanoCpus: readPositiveInteger(
    process.env.ASK_PLUS_RUNTIME_NANO_CPUS ||
      process.env.GOOSE_RUNTIME_NANO_CPUS,
    1_000_000_000,
  ),
  pidsLimit: readPositiveInteger(
    process.env.ASK_PLUS_RUNTIME_PIDS_LIMIT ||
      process.env.GOOSE_RUNTIME_PIDS_LIMIT,
    512,
  ),
});

export const buildAskPlusRuntimeKey = ({
  userId,
  projectId,
  sessionId,
}: {
  userId: string;
  projectId: number;
  sessionId?: string;
}) => {
  return buildGooseRuntimeKey({
    mode: 'deepAnalysis',
    scope: resolveDeepAnalysisRuntimeScope(),
    userId,
    projectId,
    sessionId,
  });
};

const nativeGooseSessionId = (value?: string | null) =>
  value ? String(value) : undefined;

const defaultGooseEndpoint = () =>
  process.env.GOOSE_API_ENDPOINT ||
  process.env.NEXT_PUBLIC_GOOSE_API_ENDPOINT ||
  (process.env.NODE_ENV === 'development'
    ? 'http://127.0.0.1:3100'
    : 'http://goose:3100');

const nativeGooseEndpoint = (preferred?: string) =>
  (
    preferred ||
    process.env.GOOSE_API_ENDPOINT ||
    process.env.NEXT_PUBLIC_GOOSE_API_ENDPOINT ||
    (process.env.NODE_ENV === 'development'
      ? 'http://127.0.0.1:3100'
      : 'http://goose:3100')
  ).replace(/\/$/, '');

const managerEndpoint = () => getDefaultRuntimeManagerEndpoint();

const shouldUseRuntimeManagerProxy = (node?: RuntimeManagerNode | null) =>
  Boolean(node?.endpoint || managerEndpoint()) &&
  process.env.GOOSE_RUNTIME_ACCESS_MODE !== 'direct';

export const buildRuntimeManagerProxyEndpoint = (
  runtimeKey?: string | null,
  targetPort = 3100,
  node?: RuntimeManagerNode | null,
) => {
  if (!runtimeKey) return '';
  return buildRuntimeManagerProxyEndpointForNode({
    runtimeKey,
    targetPort,
    node: node || getDefaultRuntimeManagerNode(),
  });
};

export const resolveAskPlusSessionRuntimeEndpoint = (session: any) => {
  if (shouldUseRuntimeManagerProxy() && session?.goose_runtime_key) {
    return buildRuntimeManagerProxyEndpoint(session.goose_runtime_key);
  }
  if (
    session?.runtime_status === 'NATIVE_GOOSE_RUNNING' &&
    session?.container_name
  ) {
    return `http://${session.container_name}:3100`;
  }
  return defaultGooseEndpoint();
};

export const resolveAskPlusSessionRuntimeEndpointAsync = async (
  session: any,
) => {
  const projectId = Number(session?.project_id || session?.projectId);
  const placement = await resolveProjectRuntimePlacement({ projectId });
  if (
    shouldUseRuntimeManagerProxy(placement.node) &&
    session?.goose_runtime_key
  ) {
    return buildRuntimeManagerProxyEndpoint(
      session.goose_runtime_key,
      3100,
      placement.node,
    );
  }
  return resolveAskPlusSessionRuntimeEndpoint(session);
};

export const cancelAskPlusGoosePrompt = async (session: any) => {
  const gooseSessionId = nativeGooseSessionId(
    session?.goose_session_id || session?.gooseSessionId,
  );
  if (!gooseSessionId) {
    return { cancelled: false, reason: 'missing_goose_session_id' };
  }
  const endpoint = await resolveAskPlusSessionRuntimeEndpointAsync(session);
  const client = new GooseAcpClient({
    endpoint,
    timeoutMs: Number(process.env.ASK_PLUS_ACP_CANCEL_TIMEOUT_MS || 5000),
  });
  try {
    await client.cancelSession(gooseSessionId);
    return { cancelled: true, gooseSessionId, endpoint };
  } finally {
    client.close();
  }
};

const sanitizeWorkspacePart = (
  value: string | number | null | undefined,
  fallback: string,
) =>
  String(value || fallback)
    .replace(/[^a-zA-Z0-9_.-]/g, '-')
    .slice(0, 96) || fallback;

export const buildAskPlusWorkspaceCwd = (payload: any) => {
  const projectPart = sanitizeWorkspacePart(
    payload.projectId || payload.context?.projectId,
    'unknown-project',
  );
  const userPart = sanitizeWorkspacePart(
    payload.userId || payload.context?.userId || payload.userEmail,
    'system',
  );
  const sessionPart = sanitizeWorkspacePart(
    payload.sessionId || payload.gooseSessionId,
    'session',
  );
  return `/workspace/projects/${projectPart}/users/${userPart}/sessions/${sessionPart}`;
};

export const resolveRuntimeExecutionAdminUrl = (runtimeEndpoint: string) => {
  const url = new URL(nativeGooseEndpoint(runtimeEndpoint));
  if (/\/runtimes\/[^/]+\/proxy\/\d+\/?$/.test(url.pathname)) {
    url.pathname = url.pathname.replace(
      /\/proxy\/\d+\/?$/,
      `/proxy/${process.env.ASKONE_EXECUTION_MCP_PORT || '3310'}/workspace/ensure`,
    );
    url.search = '';
    return url.toString();
  }
  url.port = process.env.ASKONE_EXECUTION_MCP_PORT || '3310';
  url.pathname = '/workspace/ensure';
  url.search = '';
  return url.toString();
};

export const resolveRuntimeExecutionArtifactDownloadUrl = (
  runtimeEndpoint: string,
) => {
  const url = new URL(nativeGooseEndpoint(runtimeEndpoint));
  if (/\/runtimes\/[^/]+\/proxy\/\d+\/?$/.test(url.pathname)) {
    url.pathname = url.pathname.replace(
      /\/proxy\/\d+\/?$/,
      `/proxy/${process.env.ASKONE_EXECUTION_MCP_PORT || '3310'}/artifacts/download`,
    );
    url.search = '';
    return url.toString();
  }
  url.port = process.env.ASKONE_EXECUTION_MCP_PORT || '3310';
  url.pathname = '/artifacts/download';
  url.search = '';
  return url.toString();
};

export const buildRuntimeArtifactDownloadRequest = ({
  cwd,
  sessionId,
  artifactId,
  filename,
  mimeType,
  size,
  token,
}: {
  cwd: string;
  sessionId?: string;
  artifactId: string;
  filename?: string;
  mimeType?: string;
  size?: number;
  token: string;
}) => {
  const downloadHeaders = buildArtifactDownloadHeaders(token);
  return {
    payload: {
      cwd,
      sessionId,
      artifactId,
      filename,
      mimeType,
      size,
      artifactDownloadUrl: buildArtifactDownloadUrl(artifactId),
      artifactDownloadHeaders: downloadHeaders,
    },
    headers: {
      Authorization: `Bearer ${token}`,
      ...(downloadHeaders['x-correlation-id']
        ? { 'x-correlation-id': downloadHeaders['x-correlation-id'] }
        : {}),
      ...(downloadHeaders['x-request-id']
        ? { 'x-request-id': downloadHeaders['x-request-id'] }
        : {}),
    },
  };
};

const askOneBuiltinSkillSet = new Set(ASKONE_BUILTIN_SKILL_NAMES);

const normalizeWorkspaceSkillName = (value: any) => {
  const text = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.:-]/g, '-')
    .replace(/^[.:-]+/, '')
    .slice(0, 120);
  return /^[a-zA-Z0-9_.:-]+$/.test(text) ? text : '';
};

const yamlJsonString = (value: any) =>
  JSON.stringify(
    String(value || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n'),
  );

const buildConfiguredSkillMarkdown = (skillName: string, server: any) => {
  const title = server?.name || skillName;
  const rawInstruction = String(
    server?.skillBody ||
      server?.instructions ||
      server?.prompt ||
      server?.description ||
      '',
  ).trim();
  const description = String(server?.description || '')
    .trim()
    .startsWith('Use when')
    ? String(server.description).trim()
    : `Use when AskOne project configuration enables ${skillName}.`;
  const body =
    rawInstruction ||
    `Follow the project-specific guidance configured for ${skillName}.`;
  return [
    '---',
    `name: ${skillName}`,
    `description: ${yamlJsonString(description)}`,
    '---',
    '',
    `# ${title}`,
    '',
    body,
  ].join('\n');
};

export const buildWorkspaceSkillPayload = (payload: any) => {
  const projectMcp = payload.context?.projectMcp || {};
  const manifestSkillIds = normalizeManifestList(
    payload.context?.capabilityManifest,
    'gooseSkillIds',
  );
  const manifestSkillBoundary =
    manifestSkillIds === null ? null : new Set(manifestSkillIds);
  const enabledServers = Array.isArray(projectMcp.enabledServers)
    ? projectMcp.enabledServers
    : [];
  const enabledSkillNames = new Set(
    (Array.isArray(projectMcp.enabledSkills) ? projectMcp.enabledSkills : [])
      .map(normalizeWorkspaceSkillName)
      .filter(Boolean),
  );
  const skills: Array<{
    name: string;
    source: 'catalog' | 'config';
    description?: string;
    content?: string;
  }> = [];
  const seen = new Set<string>();
  for (const server of enabledServers) {
    if (server?.type !== 'skill') continue;
    if (server?.enabled === false || server?.status === 'disabled') continue;
    const names = Array.isArray(server?.skillNames) ? server.skillNames : [];
    for (const rawName of names) {
      const name = normalizeWorkspaceSkillName(rawName);
      if (!name || seen.has(name)) continue;
      if (enabledSkillNames.size && !enabledSkillNames.has(name)) continue;
      if (manifestSkillBoundary && !manifestSkillBoundary.has(name)) continue;
      seen.add(name);
      if (askOneBuiltinSkillSet.has(name)) {
        skills.push({ name, source: 'catalog' });
      } else {
        skills.push({
          name,
          source: 'config',
          description: server?.description,
          content: buildConfiguredSkillMarkdown(name, server),
        });
      }
    }
  }
  return skills;
};

const shouldUseGooseLocalExecution = () =>
  process.env.ASK_PLUS_EXECUTION_IN_GOOSE === 'true';

const ensureAskPlusWorkspace = async ({
  endpoint,
  cwd,
  payload,
}: {
  endpoint: string;
  cwd: string;
  payload: any;
}) => {
  if (!shouldUseGooseLocalExecution()) return;
  const token = getInternalBearerToken();
  await axios.post(
    resolveRuntimeExecutionAdminUrl(endpoint),
    {
      cwd,
      sessionId: payload.sessionId || payload.gooseSessionId,
      userId: payload.userId,
      projectId: payload.projectId,
      skills: buildWorkspaceSkillPayload(payload),
    },
    {
      timeout: Number(process.env.ASK_PLUS_WORKSPACE_ENSURE_TIMEOUT_MS || 5000),
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  );
};

const prepareGooseDataAttachments = async ({
  endpoint,
  cwd,
  payload,
}: {
  endpoint: string;
  cwd: string;
  payload: any;
}) => {
  const attachments = Array.isArray(payload.context?.attachments)
    ? payload.context.attachments
    : [];
  const gooseAttachments = attachments.filter(
    (item: any) =>
      normalizeAttachmentProcessingMode(item.processingMode) === 'goose' &&
      item.artifactId,
  );
  if (!gooseAttachments.length) return;

  const token = getInternalBearerToken();
  await runWithConcurrencyLimit(
    gooseAttachments,
    getGooseAttachmentDownloadConcurrency(),
    async (item: any) => {
      try {
        const request = buildRuntimeArtifactDownloadRequest({
          cwd,
          sessionId: payload.sessionId || payload.gooseSessionId,
          artifactId: item.artifactId,
          filename: item.filename,
          mimeType: item.mimeType,
          size: item.size,
          token,
        });
        const response = await axios.post(
          resolveRuntimeExecutionArtifactDownloadUrl(endpoint),
          request.payload,
          {
            timeout: Number(
              process.env.ASKDATA_GOOSE_ATTACHMENT_DOWNLOAD_TIMEOUT_MS ||
                15 * 60 * 1000,
            ),
            headers: request.headers,
          },
        );
        if (response.data?.path) {
          item.localPath = response.data.path;
          item.localPathSource = 'runtime-download';
        }
      } catch (error: any) {
        item.localPathSource = item.localPath ? 'shared-volume' : 'unavailable';
        item.markdownWarnings = [
          ...(Array.isArray(item.markdownWarnings)
            ? item.markdownWarnings
            : []),
          `数据分析附件未能预置到 Goose 容器：${error?.message || String(error)}`,
        ].slice(-4);
      }
    },
  );
};

export const getGooseAttachmentDownloadConcurrency = () =>
  Math.max(
    1,
    Math.min(
      8,
      Number(process.env.ASKDATA_GOOSE_ATTACHMENT_DOWNLOAD_CONCURRENCY || 2),
    ),
  );

export const runWithConcurrencyLimit = async <T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
) => {
  const limit = Math.max(1, Math.floor(Number(concurrency) || 1));
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        results[currentIndex] = await worker(items[currentIndex], currentIndex);
      }
    },
  );
  await Promise.all(workers);
  return results;
};

const readLlmConfig = async (profile: string) => {
  const value = await readConfigValue('llm', profile);
  return {
    provider: String(value.provider || '').trim(),
    model: String(value.model || process.env.GENERATION_MODEL || '').trim(),
    apiBase: String(
      value.apiBase || value.api_base || process.env.ANTHROPIC_BASE_URL || '',
    ).trim(),
    secretRef: String(value.secretRef || 'env://ANTHROPIC_API_KEY').trim(),
    temperature: value.temperature ?? 0,
    maxTokens: Math.min(Number(value.maxTokens ?? 1024), 1024),
  };
};

export const startAskPlusRuntime = async ({
  sessionId,
  gooseSessionId,
  userId,
  userEmail,
  projectId,
  llmProfile,
}: {
  sessionId: string;
  gooseSessionId?: string;
  userId: string;
  userEmail: string;
  projectId: number;
  llmProfile: string;
}) => {
  const placement = await resolveProjectRuntimePlacement({ projectId });
  const managerEndpoint = placement.node?.endpoint || '';
  const nativeSessionId = nativeGooseSessionId(gooseSessionId);
  if (!managerEndpoint) {
    return {
      runtimeStatus: 'NATIVE_GOOSE_STATIC',
      containerName: 'goose-native-runtime',
      endpoint: defaultGooseEndpoint(),
      gooseSessionId: nativeSessionId,
      startupMetrics: null,
    };
  }
  const llm = await readLlmConfig(llmProfile);
  const runtimeKey = buildAskPlusRuntimeKey({ userId, projectId, sessionId });
  const response = await axios.post(
    `${managerEndpoint.replace(/\/$/, '')}/sessions/start`,
    {
      sessionId,
      userId,
      userEmail,
      projectId,
      runtimeKey,
      llmProfile,
      llm,
      runtimePolicy: buildAskPlusRuntimePolicy(),
      runtimePlacement: {
        nodeKey: placement.node?.key || '',
        nodeLabel: placement.node?.label || '',
        requestedNodeKey: placement.requestedNodeKey,
        fallback: placement.fallback,
      },
    },
    { timeout: 30000 },
  );
  return {
    runtimeStatus: 'NATIVE_GOOSE_RUNNING',
    containerName: response.data?.name || '',
    endpoint: shouldUseRuntimeManagerProxy(placement.node)
      ? buildRuntimeManagerProxyEndpoint(
          response.data?.runtimeKey || runtimeKey,
          3100,
          placement.node,
        )
      : response.data?.endpoint || '',
    runtimeKey: response.data?.runtimeKey || runtimeKey,
    runtimeManagerNodeKey: placement.node?.key || '',
    runtimeManagerNodeLabel: placement.node?.label || '',
    gooseSessionId: nativeSessionId,
    startupMetrics: response.data?.startupMetrics || null,
  };
};

export const prewarmAskPlusRuntime = async ({
  sessionId,
  userId,
  userEmail,
  projectId,
  llmProfile,
}: {
  sessionId: string;
  userId: string;
  userEmail: string;
  projectId: number;
  llmProfile: string;
}) => {
  if (process.env.ASK_PLUS_PREWARM_ON_SESSION_CREATE === 'false') return;
  const placement = await resolveProjectRuntimePlacement({ projectId });
  const managerEndpoint = placement.node?.endpoint || '';
  if (!managerEndpoint) return;
  const llm = await readLlmConfig(llmProfile);
  const runtimeKey = buildAskPlusRuntimeKey({ userId, projectId, sessionId });
  const response = await axios.post(
    `${managerEndpoint.replace(/\/$/, '')}/runtimes/prewarm`,
    {
      sessionId,
      userId,
      userEmail,
      projectId,
      runtimeKey,
      llmProfile,
      llm,
      runtimePolicy: buildAskPlusRuntimePolicy(),
      runtimePlacement: {
        nodeKey: placement.node?.key || '',
        nodeLabel: placement.node?.label || '',
        requestedNodeKey: placement.requestedNodeKey,
        fallback: placement.fallback,
      },
    },
    { timeout: 30000 },
  );
  return {
    runtimeStatus: 'NATIVE_GOOSE_PREWARMED',
    containerName: response.data?.name || '',
    endpoint: shouldUseRuntimeManagerProxy(placement.node)
      ? buildRuntimeManagerProxyEndpoint(
          response.data?.runtimeKey || runtimeKey,
          3100,
          placement.node,
        )
      : response.data?.endpoint || '',
    runtimeKey: response.data?.runtimeKey || runtimeKey,
    runtimeManagerNodeKey: placement.node?.key || '',
    runtimeManagerNodeLabel: placement.node?.label || '',
    startupMetrics: response.data?.startupMetrics || null,
    warmPool: response.data?.warmPool || null,
  };
};

export const touchAskPlusRuntime = async ({
  sessionId,
  runtimeKey,
  userId,
  userEmail,
  projectId,
}: {
  sessionId: string;
  runtimeKey?: string;
  userId: string;
  userEmail?: string;
  projectId?: number;
}) => {
  const placement = await resolveProjectRuntimePlacement({ projectId });
  const managerEndpoint = placement.node?.endpoint || '';
  if (!managerEndpoint) return;
  await axios
    .post(`${managerEndpoint.replace(/\/$/, '')}/sessions/${sessionId}/touch`, {
      userEmail,
      projectId,
      runtimeKey:
        runtimeKey ||
        (projectId && userId
          ? buildAskPlusRuntimeKey({ userId, projectId, sessionId })
          : undefined),
    })
    .catch(() => undefined);
};

export const stopAskPlusRuntime = async (
  sessionId: string,
  options: { projectId?: number; runtimeKey?: string } = {},
) => {
  const nodes = getRuntimeManagerNodes();
  const placement = await resolveProjectRuntimePlacement({
    projectId: options.projectId,
    nodes,
  });
  const locatedNode = options.runtimeKey
    ? await findRuntimeManagerNodeForRuntime({
        runtimeKey: options.runtimeKey,
        nodes,
      })
    : null;
  const targetNode = locatedNode || placement.node;
  const managerEndpoint = targetNode?.endpoint || '';
  if (!managerEndpoint) return;
  if (options.runtimeKey) {
    await axios.post(`${managerEndpoint.replace(/\/$/, '')}/runtimes/stop`, {
      runtimeKey: options.runtimeKey,
    });
    return;
  }
  await axios.post(
    `${managerEndpoint.replace(/\/$/, '')}/sessions/${encodeURIComponent(sessionId)}/stop`,
  );
};

export const stopAskPlusProjectRuntime = async ({
  userId,
  userEmail,
  projectId,
}: {
  userId: string;
  userEmail: string;
  projectId: number;
}) => {
  const placement = await resolveProjectRuntimePlacement({ projectId });
  const managerEndpoint = placement.node?.endpoint || '';
  if (!managerEndpoint) return;
  await axios
    .post(`${managerEndpoint.replace(/\/$/, '')}/runtimes/stop`, {
      userId,
      userEmail,
      projectId,
      runtimeKey: buildAskPlusRuntimeKey({ userId, projectId }),
    })
    .catch(() => undefined);
};

const findRuntimeManagerNodeForRuntime = async ({
  runtimeKey,
  nodes,
}: {
  runtimeKey: string;
  nodes: RuntimeManagerNode[];
}) => {
  const enabledNodes = nodes.filter((node) => node.enabled && node.endpoint);
  const inspection = await findRuntimeInspectionAcrossNodes({
    nodes: enabledNodes,
    input: { runtimeKey, tail: 1 },
    inspectNode: (node) =>
      axios.get(
        `${node.endpoint.replace(/\/$/, '')}/sessions/by-runtime-key/inspect`,
        {
          params: { runtimeKey, tail: 1 },
          timeout: 3000,
        },
      ),
  });
  return inspection?.node || null;
};

const getDatasourceForProject = (datasources: any[], projectId: number) =>
  datasources.find((item) => {
    const projectIds = [
      item.value?.projectId,
      ...(item.value?.projectIds || []),
    ]
      .map((value: any) => Number(value))
      .filter((value: number) => Number.isFinite(value));
    return projectIds.includes(projectId);
  });

const buildAttachmentDeferredMarkdown = (item: any, parseResult?: any) => {
  const filename = item.filename || '附件';
  const mimeType = item.mimeType || 'application/octet-stream';
  const status = String(parseResult?.status || '').toUpperCase();
  const progressMessage =
    parseResult?.progress?.message ||
    (status === 'QUEUED'
      ? '已加入 Docling 解析队列。'
      : status === 'RUNNING'
        ? 'Docling 正在解析正文、表格或 OCR 内容。'
        : '附件已进入独立解析服务。');
  return [
    `# ${filename}`,
    '',
    `> 附件已登记，类型：${mimeType}，大小：${Number(item.size || 0)} bytes。`,
    `> ${progressMessage}`,
    item.parseResultRef
      ? `> 解析结果引用：${item.parseResultRef}。解析完成后，系统会优先使用解析后的正文、表格和结构化内容。`
      : '> 解析完成后，系统会优先使用解析后的正文、表格和结构化内容。',
  ].join('\n');
};

const registeredArtifactRuntimeRoot = () =>
  (
    process.env.ASKDATA_REGISTERED_ARTIFACT_RUNTIME_DIR ||
    process.env.ASKDATA_ARTIFACT_DIR ||
    '/data/askone-registered-artifacts'
  ).replace(/\/$/, '');

export const buildRegisteredArtifactRuntimePath = (artifact: any) =>
  artifact?.storageKey
    ? `${registeredArtifactRuntimeRoot()}/${String(artifact.storageKey).replace(
        /^\/+/,
        '',
      )}`
    : undefined;

const isDirectAttachmentExtractionQuestion = (value: any) =>
  /解析|读取|提取|总结|概括|内容|正文|文档|文件|附件|pdf|PDF|看一下|看下|看看|分析/.test(
    String(value || ''),
  );

export const getAttachmentParserInlineWaitMs = ({
  question = '',
  attachmentCount = 0,
  doclingAttachmentCount = 0,
}: {
  question?: any;
  attachmentCount?: number;
  doclingAttachmentCount?: number;
} = {}) => {
  const baseWaitMs = Math.max(
    0,
    Number(process.env.ATTACHMENT_PARSER_INLINE_WAIT_MS ?? 800),
  );
  if (
    doclingAttachmentCount > 0 ||
    (attachmentCount > 0 && isDirectAttachmentExtractionQuestion(question))
  ) {
    return Math.max(
      baseWaitMs,
      Number(process.env.ATTACHMENT_PARSER_DIRECT_WAIT_MS ?? 300_000),
    );
  }
  return baseWaitMs;
};

const hydrateAttachment = async (item: any, inlineWaitMs = 0) => {
  const artifact = item.artifactId
    ? await getArtifactById(components.knex, item.artifactId)
    : null;
  const source = artifact || item;
  if (artifact && artifact.status !== 'READY') return null;
  const processingMode = normalizeAttachmentProcessingMode(
    artifact?.metadata?.processingMode || item.processingMode,
  );
  if (artifact && processingMode === 'goose') {
    let markdownResult: ReturnType<typeof buildAttachmentMarkdown> | null =
      null;
    try {
      markdownResult = buildAttachmentMarkdown({
        filename: source.filename,
        mimeType: source.mimeType,
        contentBase64: await readArtifactContentBase64(artifact),
      });
    } catch (error: any) {
      markdownResult = {
        markdown: buildAttachmentDeferredMarkdown(source),
        parser: 'goose-file',
        extracted: false,
        warnings: [error?.message || '附件轻量摘要生成失败。'],
        charCount: 0,
        truncated: false,
      };
    }
    return {
      id: item.id || artifact.id,
      artifactId: artifact.id,
      filename: source.filename,
      mimeType: source.mimeType,
      size: source.size,
      processingMode,
      currentTurn: Boolean(item.currentTurn),
      localPath: buildRegisteredArtifactRuntimePath(artifact),
      markdown: markdownResult.markdown,
      markdownParser: `goose-file:${markdownResult.parser}`,
      markdownExtracted: Boolean(markdownResult.extracted),
      markdownWarnings: markdownResult.warnings || [],
      markdownTruncated: Boolean(markdownResult.truncated),
    };
  }
  const parseResult = artifact
    ? await waitForArtifactParseResult(artifact, inlineWaitMs)
    : null;
  const parseResultRef = artifact
    ? `.askone-parse/${getArtifactParseResultStorageKey(artifact)}`
    : undefined;
  if (parseResult?.status === 'FINISHED') {
    return {
      id: item.id || artifact?.id,
      artifactId: artifact?.id || item.artifactId,
      filename: source.filename,
      mimeType: source.mimeType,
      size: source.size,
      processingMode,
      currentTurn: Boolean(item.currentTurn),
      parseStatus: parseResult.status,
      parseResultRef,
      markdown: parseResult.markdown,
      markdownParser: parseResult.parser || 'attachment-parser',
      markdownExtracted: Boolean(parseResult.extracted),
      markdownWarnings: parseResult.warnings || [],
      markdownTruncated: Boolean(parseResult.truncated),
    };
  }
  return {
    id: item.id || artifact?.id,
    artifactId: artifact?.id || item.artifactId,
    filename: source.filename,
    mimeType: source.mimeType,
    size: source.size,
    processingMode,
    currentTurn: Boolean(item.currentTurn),
    parseStatus: parseResult?.status || 'PENDING',
    parseProgress: parseResult?.progress,
    parseResultRef,
    markdown: buildAttachmentDeferredMarkdown(
      { ...source, parseResultRef },
      parseResult,
    ),
    markdownParser:
      parseResult?.status === 'FAILED' ? 'parse-failed' : 'deferred',
    markdownExtracted: false,
    markdownWarnings:
      parseResult?.status === 'FAILED'
        ? parseResult.warnings || ['附件解析失败。']
        : [
            `附件正文解析已交由独立解析容器异步处理，最多等待 ${Math.round(
              inlineWaitMs / 1000,
            )} 秒；如仍未完成，本轮先使用已知文件信息并在解析完成后复用结果。`,
          ],
    markdownTruncated: false,
  };
};

const toPlainText = (value: any, maxLength = 1200) =>
  String(value || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);

const PREVIEW_ONLY_REQUEST_RE =
  /(?:前\s*\d+\s*条|top\s*\d+|limit\s+\d+|预览|样例|小样本|样本|sample)/i;

const EXPLICIT_TOTAL_COUNT_RE =
  /(?:总数|总行数|总记录|共有|一共|多少条|count|total)/i;

const UNREQUESTED_TOTAL_COUNT_PHRASE_RE =
  /(?:，?共(?:覆盖|返回|查询到|获得|有)?\s*\d+\s*条(?:记录|数据|结果)?[。.]?|(?:数据|结果|记录)共\s*\d+\s*(?:条|行|笔)?(?:记录|数据|结果)?[。.]?)/g;

const SAMPLE_FULL_SCOPE_SUGGESTION_RE =
  /(?:切换|查看|使用|改用|换成)(?:为|到)?(?:全部|全量|所有|完整)(?:数据|范围)?/g;

const SAMPLE_FULL_SCOPE_TERM_RE = /(?:全部|全量|所有|完整)(?:数据|范围)/g;

const isMarkdownTableSeparator = (line: string) =>
  /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);

const isMarkdownTableRow = (line: string) => {
  const trimmed = line.trim();
  return trimmed.includes('|') && trimmed.split('|').length >= 3;
};

const stripMarkdownTableBlocks = (value: string) => {
  const lines = String(value || '').split('\n');
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (
      isMarkdownTableRow(line) &&
      index + 1 < lines.length &&
      isMarkdownTableSeparator(lines[index + 1])
    ) {
      index += 2;
      while (index < lines.length && isMarkdownTableRow(lines[index])) {
        index += 1;
      }
      index -= 1;
      continue;
    }
    kept.push(line);
  }
  return kept
    .join('\n')
    .replace(
      /(查询结果|结果|数据|记录|明细)(如下|如下：|如下:)/g,
      '$1见下方结果组件',
    )
    .replace(/(已[^。\n]{0,60}?)(如下|如下：|如下:)/g, '$1，见下方结果组件。')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const hasStructuredSqlResult = (output: any) =>
  Boolean(output?.sqlResult?.data || output?.sqlResult);

const FRESHNESS_REQUEST_RE = /(?:时效|新鲜|过期|距今|更新频率|同步延迟)/i;

const UNREQUESTED_FRESHNESS_CLAUSE_RE =
  /(?:，|,|；|;)?\s*(?:距今[^。；;\n]*|(?:与)?当前日期差距[^。；;\n]*|若需要近期行情[^。；;\n]*|(?:数据)?(?:新鲜|接近当前|过期)|时效(?:较好|较差|一般|良好|好|差)[^。；;\n]*)(?=[。；;\n]|$)/g;

const FIELD_DESCRIPTION_REQUEST_RE =
  /(?:字段|列名|表结构|schema|column|columns)/i;

const LEADING_FIELD_LIST_PROCESS_RE =
  /^\s*(?:包含|字段(?:包括|有)?)[：:\s]+(?:`?[a-zA-Z_][\w.]*`?\s*[,，、]\s*){2,}`?[a-zA-Z_][\w.]*`?[^。\n]*(?:。|$)\s*/i;

const LEADING_RELATED_TABLE_SEARCH_RE =
  /^\s*(?:查询|查看|检索|确认)是否有[^。\n]{0,80}(?:相关)?(?:表|模型)[。.]?\s*/i;

const LEADING_VERIFICATION_PROCESS_RE =
  /^\s*(?:需要|需)确认[^。\n]{0,100}(?:字段|维度|关联|名称|表结构|schema)[^。\n]*(?:。|$)\s*/i;

const isPreviewOnlyRequest = (question: any) => {
  const text = String(question || '');
  return (
    PREVIEW_ONLY_REQUEST_RE.test(text) && !EXPLICIT_TOTAL_COUNT_RE.test(text)
  );
};

const isFieldDescriptionRequest = (question: any) =>
  FIELD_DESCRIPTION_REQUEST_RE.test(String(question || ''));

const stripUnrequestedFreshnessClaims = (answer: string, question: any) => {
  if (FRESHNESS_REQUEST_RE.test(String(question || ''))) return answer;
  return answer.replace(UNREQUESTED_FRESHNESS_CLAUSE_RE, '');
};

const stripRoutineLeadInForAskPlus = (answer: string, payload: any = {}) => {
  let text = String(answer || '');
  if (!isFieldDescriptionRequest(payload?.question)) {
    text = text.replace(LEADING_FIELD_LIST_PROCESS_RE, '');
  }
  return text
    .replace(LEADING_VERIFICATION_PROCESS_RE, '')
    .replace(LEADING_RELATED_TABLE_SEARCH_RE, '')
    .replace(LEADING_VERIFICATION_PROCESS_RE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

export const sanitizeAskPlusVisibleAnswer = (
  value: string,
  payload: any = {},
  output: { sqlResult?: any } = {},
) => {
  const answer = stripRoutineLeadInForAskPlus(
    sanitizeVisibleAssistantContent(value),
    payload,
  );
  const freshnessStripped = stripUnrequestedFreshnessClaims(
    answer,
    payload?.question,
  );
  const tableStripped = hasStructuredSqlResult(output)
    ? stripMarkdownTableBlocks(freshnessStripped)
    : freshnessStripped;
  const normalized =
    tableStripped ||
    (hasStructuredSqlResult(output) ? '已更新查询结果，见下方结果组件。' : '');
  if (!isPreviewOnlyRequest(payload?.question)) return normalized;
  return normalized
    .replace(UNREQUESTED_TOTAL_COUNT_PHRASE_RE, '。')
    .replace(SAMPLE_FULL_SCOPE_SUGGESTION_RE, '扩大数据范围')
    .replace(SAMPLE_FULL_SCOPE_TERM_RE, '样本数据')
    .replace(/。{2,}/g, '。')
    .replace(/[ \t]+。/g, '。')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

export const hasRenderableAskPlusOutput = (output: {
  answer?: any;
  sql?: any;
  sqlResult?: any;
  chartSchema?: any;
  chartType?: any;
  artifacts?: any[];
  toolCalls?: any[];
}) => {
  if (String(output.answer || '').trim()) return true;
  if (
    output.sql ||
    output.sqlResult ||
    output.chartSchema ||
    output.chartType
  ) {
    return true;
  }
  if (Array.isArray(output.artifacts) && output.artifacts.length > 0) {
    return true;
  }
  return (output.toolCalls || []).some((toolCall) => {
    const data = toolCall?.result?.data || {};
    return Array.isArray(data.artifacts) && data.artifacts.length > 0;
  });
};

const parseArtifacts = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const readColumnName = (column: any) => {
  if (typeof column === 'string') return column;
  return (
    column?.name ||
    column?.columnName ||
    column?.field ||
    column?.key ||
    column?.displayName ||
    ''
  );
};

const compactResultRecord = (record: any) => {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return record;
  }
  return Object.fromEntries(
    Object.entries(record)
      .slice(0, 20)
      .map(([key, value]) => [
        key,
        typeof value === 'string' && value.length > 160
          ? `${value.slice(0, 160)}...`
          : value,
      ]),
  );
};

export const summarizeSqlResultForMemory = (sqlResult: any) => {
  const data = sqlResult?.data || sqlResult;
  if (!data || typeof data !== 'object') return undefined;
  const columns = Array.isArray(data.columns)
    ? data.columns.map(readColumnName).filter(Boolean).slice(0, 40)
    : [];
  const sourceRecords = Array.isArray(data.records)
    ? data.records
    : Array.isArray(data.rows)
      ? data.rows
      : [];
  const records = sourceRecords.length
    ? sourceRecords.slice(0, 3).map(compactResultRecord)
    : [];
  const returnedRows =
    data?.rowCount?.returned !== undefined
      ? Number(data.rowCount.returned)
      : data?.returnedRows !== undefined
        ? Number(data.returnedRows)
        : records.length || undefined;
  const totalRows =
    data?.rowCount?.total !== undefined
      ? Number(data.rowCount.total)
      : data?.totalRows !== undefined
        ? Number(data.totalRows)
        : undefined;
  const summary: any = {};
  if (columns.length) summary.columns = columns;
  if (Number.isFinite(returnedRows)) summary.returnedRows = returnedRows;
  if (Number.isFinite(totalRows)) summary.totalRows = totalRows;
  if (records.length) summary.sampleRecords = records;
  if (data.executedSql)
    summary.executedSql = String(data.executedSql).slice(0, 2000);
  if (data.originalSql)
    summary.originalSql = String(data.originalSql).slice(0, 2000);
  return Object.keys(summary).length ? summary : undefined;
};

const summarizeHistoryMessage = (item: any) => {
  const artifacts = parseArtifacts(item.artifacts);
  const trace = artifacts?.trace || {};
  const route = trace?.route || {};
  const sqlResult = summarizeSqlResultForMemory(artifacts?.sqlResult);
  return {
    role: item.role,
    content: toPlainText(item.content),
    createdAt: item.created_at,
    status: artifacts?.status,
    question: artifacts?.question,
    route: route.intent
      ? {
          intent: route.intent,
          requiresData: route.requiresData,
          needsArtifact: route.needsArtifact,
          needsClarification: route.needsClarification,
          reason: toPlainText(route.reason, 200),
        }
      : undefined,
    sql: artifacts?.sql ? String(artifacts.sql).slice(0, 2000) : undefined,
    sqlResult,
    answer: artifacts?.answer ? toPlainText(artifacts.answer) : undefined,
    toolCalls: Array.isArray(artifacts?.toolCalls)
      ? artifacts.toolCalls.map((tool: any) => ({
          name: tool.name,
          ok: tool.result?.ok,
          error: tool.result?.error,
        }))
      : undefined,
  };
};

const buildConversationMemory = (history: any[]) => {
  const recentMessages = history
    .filter((item) => ['user', 'assistant'].includes(item.role))
    .slice(-16)
    .map(summarizeHistoryMessage);
  const confirmedFacts = recentMessages
    .filter((item) => item.role === 'assistant')
    .flatMap((item) => {
      const facts = [];
      if (item.sql) facts.push(`上一轮已生成 SQL：${item.sql}`);
      if (item.sqlResult?.columns?.length) {
        facts.push(
          `上一轮结构化查询结果：列 ${item.sqlResult.columns.join(', ')}；返回 ${
            item.sqlResult.returnedRows ?? '未知'
          } 行${
            item.sqlResult.totalRows !== undefined
              ? `，总数 ${item.sqlResult.totalRows} 行`
              : ''
          }。`,
        );
      }
      if (item.answer) facts.push(`上一轮结论：${item.answer}`);
      if (item.route?.needsClarification) {
        facts.push(`上一轮处于澄清状态：${item.content}`);
      }
      return facts;
    })
    .slice(-8);
  const unresolvedClarifications = recentMessages
    .filter(
      (item) => item.role === 'assistant' && item.route?.needsClarification,
    )
    .map((item) => item.content)
    .slice(-3);

  return {
    recentMessages,
    confirmedFacts,
    unresolvedClarifications,
  };
};

export const buildAskPlusPayload = async ({
  session,
  question,
  history,
  userRoles,
}: {
  session: any;
  question: string;
  history: any[];
  userRoles?: string[];
}) => {
  const projectId = Number(session.project_id);
  const normalizedHistory = history.map((item) => ({
    ...item,
    artifacts: parseJsonObject(item.artifacts),
  }));
  const project = await components.projectRepository.findOneBy({
    id: projectId,
  });
  const [models, sqlPairs, instructions, datasources, projectMcpConfig] =
    await Promise.all([
      components.modelRepository.findAllBy({ projectId }),
      components.sqlPairRepository.findAllBy({ projectId }),
      components.instructionRepository.findAllBy({ projectId }),
      listDatasourceConfigs(),
      readProjectMcpRuntimeConfig(projectId),
    ]);
  const toolPolicy = await readProjectRuntimeToolPolicy(projectId);
  const capabilityView = await buildProjectCapabilityView({
    projectId,
    mode: 'deep_analysis',
  }).catch(() => null);
  const capabilityManifest = capabilityView?.manifest;
  const llmProfile = await resolveEffectiveAskPlusLlmProfile({
    projectId,
    sessionLlmProfile: session.llm_profile,
  });
  const datasource = getDatasourceForProject(datasources, projectId);
  const latestUserMessage = [...normalizedHistory]
    .reverse()
    .find((item) => item.role === 'user');
  const attachmentRefs = normalizedHistory
    .flatMap((item) =>
      Array.isArray(item.artifacts?.attachments)
        ? item.artifacts.attachments.map((attachment: any) => ({
            ...attachment,
            currentTurn: Boolean(
              latestUserMessage?.id && item.id === latestUserMessage.id,
            ),
          }))
        : [],
    )
    .slice(-10);
  const currentDoclingAttachmentCount = attachmentRefs.filter(
    (item) =>
      item.currentTurn &&
      normalizeAttachmentProcessingMode(item.processingMode) === 'docling',
  ).length;
  const attachmentInlineWaitMs = getAttachmentParserInlineWaitMs({
    question,
    attachmentCount: attachmentRefs.length,
    doclingAttachmentCount: currentDoclingAttachmentCount,
  });
  const attachments = (
    await Promise.all(
      attachmentRefs.map((item) =>
        hydrateAttachment(item, attachmentInlineWaitMs),
      ),
    )
  ).filter(Boolean);
  const upgradeContext = [...normalizedHistory]
    .reverse()
    .find((item) => item.artifacts?.upgradeContext)?.artifacts?.upgradeContext;
  const conversationMemory = buildConversationMemory(normalizedHistory);
  const recoveryPackage = buildGooseRuntimeRecoveryPackage({
    session,
    history: normalizedHistory,
  });
  const runtimePlacement = await resolveProjectRuntimePlacement({ projectId });

  return {
    question,
    sessionId: session.id,
    userId: session.user_id,
    userEmail: session.user_email,
    userRoles: Array.isArray(userRoles) ? userRoles : [],
    projectId,
    gooseSessionId: nativeGooseSessionId(session.goose_session_id),
    runtimeKey: session.goose_runtime_key,
    runtimeEndpoint:
      shouldUseRuntimeManagerProxy(runtimePlacement.node) &&
      session.goose_runtime_key
        ? buildRuntimeManagerProxyEndpoint(
            session.goose_runtime_key,
            3100,
            runtimePlacement.node,
          )
        : session.runtime_status === 'NATIVE_GOOSE_RUNNING' &&
            session.container_name
          ? `http://${session.container_name}:3100`
          : undefined,
    llmProfile,
    llm: await readLlmConfig(llmProfile),
    context: {
      projectId,
      userId: session.user_id,
      projectName: project?.displayName,
      upgradeContext,
      recoveryPackage,
      conversationMemory,
      conversationTurns: conversationMemory.recentMessages,
      historyQuestions: normalizedHistory
        .filter((item) => item.role === 'user')
        .filter((item) => !item.artifacts?.upgradeContext)
        .map((item) => item.content)
        .slice(-10),
      attachments,
      toolPolicy,
      enabledTools: filterRuntimeToolPoliciesByManifest(
        toolPolicy.filter((tool) => tool.enabled),
        capabilityManifest,
      ),
      capabilityManifest,
      capabilitySummary: capabilityView?.summary,
      executionMode: 'askPlus',
      projectMcp: {
        servers: projectMcpConfig.servers,
        enabledServers: projectMcpConfig.enabledServers,
        allowedToolNames: projectMcpConfig.allowedToolNames,
        askOneToolNames: projectMcpConfig.askOneToolNames,
        enabledSkills: projectMcpConfig.enabledSkills,
        externalServers: projectMcpConfig.externalServers,
        updatedAt: projectMcpConfig.updatedAt,
      },
      models: models.map((model) => ({
        id: model.id,
        displayName: model.displayName,
        referenceName: model.referenceName,
        sourceTableName: model.sourceTableName,
        properties: model.properties,
      })),
      instructions: instructions.map((item) => ({
        id: item.id,
        instruction: item.instruction,
        questions: item.questions,
      })),
      sqlPairs: sqlPairs.map((item) => ({
        id: item.id,
        question: item.question,
        sql: item.sql,
      })),
    },
    mcpServers: projectMcpConfig.enabledServers.map((server) => server.key),
    dataSourceMcp: {
      server:
        process.env.ASKDATA_MCP_ENDPOINT ||
        process.env.GOOSE_MCP_ENDPOINT ||
        'http://web:3000/api/internal/mcp',
      token: getInternalBearerToken(),
      tool: 'askdata.query',
      context: {
        projectId,
        type: project?.type,
        datasourceKey: datasource?.key,
      },
    },
  };
};

const parseJsonObject = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const formatNativeSeedContext = (payload: any) => {
  const memory = payload.context?.conversationMemory || {};
  const recentMessages = Array.isArray(memory.recentMessages)
    ? memory.recentMessages.slice(-10).map((item: any) => ({
        role: item.role,
        content: toPlainText(item.content || item.answer, 1000),
        status: item.status,
        sql: item.sql ? String(item.sql).slice(0, 1800) : undefined,
        sqlResult: item.sqlResult,
        route: item.route,
      }))
    : [];
  const confirmedFacts = Array.isArray(memory.confirmedFacts)
    ? memory.confirmedFacts
        .map((item: any) => toPlainText(item, 1000))
        .slice(-8)
    : [];
  const unresolvedClarifications = Array.isArray(
    memory.unresolvedClarifications,
  )
    ? memory.unresolvedClarifications
        .map((item: any) => toPlainText(item, 800))
        .slice(-3)
    : [];
  const upgradeContext = payload.context?.upgradeContext;
  const recoveryPrompt = formatGooseRuntimeRecoveryPrompt(
    payload.context?.recoveryPackage,
  );
  if (
    !recentMessages.length &&
    !confirmedFacts.length &&
    !unresolvedClarifications.length &&
    !upgradeContext &&
    !recoveryPrompt
  ) {
    return '';
  }
  const memoryPrompt = [
    'Ask+ 历史会话种子上下文：',
    '这是从 Ask+ 业务历史恢复出的连续性材料，只用于理解用户意图和上下文；schema、字段、SQL 和数据结果必须重新通过 AskOne MCP 校验。',
    '上一轮失败的工具调用、解析尝试、生成尝试和中间路径只作为排障线索，不得当作当前事实；除非用户本轮明确要求或任务确实需要，不要复用上一轮失败的工具路径。',
    JSON.stringify(
      {
        recentMessages,
        confirmedFacts,
        unresolvedClarifications,
        upgradeContext,
      },
      null,
      2,
    ).slice(0, 12000),
  ].join('\n');
  return [memoryPrompt, recoveryPrompt].filter(Boolean).join('\n\n');
};

const hasNativeSeedContext = (payload: any) => {
  const memory = payload.context?.conversationMemory || {};
  return Boolean(
    (Array.isArray(memory.recentMessages) && memory.recentMessages.length) ||
      (Array.isArray(memory.confirmedFacts) && memory.confirmedFacts.length) ||
      (Array.isArray(memory.unresolvedClarifications) &&
        memory.unresolvedClarifications.length) ||
      payload.context?.upgradeContext ||
      payload.context?.recoveryPackage?.sourceOfTruth === 'platform',
  );
};

export const formatAttachmentPrompt = (payload: any) => {
  const attachments = Array.isArray(payload.context?.attachments)
    ? payload.context.attachments
    : [];
  if (!attachments.length) return '';
  const rows = attachments.slice(-8).map((item: any, index: number) => ({
    index: index + 1,
    filename: String(item.filename || '附件').slice(0, 160),
    mimeType: String(item.mimeType || 'application/octet-stream').slice(0, 80),
    size: Number(item.size || 0),
    artifactId: String(item.artifactId || item.id || '').slice(0, 80),
    processingMode: normalizeAttachmentProcessingMode(item.processingMode),
    processingModeLabel:
      normalizeAttachmentProcessingMode(item.processingMode) === 'goose'
        ? '附件分析'
        : '视觉解析（预留）',
    localPath:
      normalizeAttachmentProcessingMode(item.processingMode) === 'goose'
        ? String(item.localPath || '').slice(0, 300)
        : undefined,
    markdownParser: String(item.markdownParser || '').slice(0, 40),
    markdownExtracted: Boolean(item.markdownExtracted),
    markdownTruncated: Boolean(item.markdownTruncated),
    parseStatus: String(item.parseStatus || '').slice(0, 40),
    parseProgress: item.parseProgress,
    parseResultRef: String(item.parseResultRef || '').slice(0, 300),
    markdownWarnings: Array.isArray(item.markdownWarnings)
      ? item.markdownWarnings.slice(0, 3)
      : [],
  }));
  const markdownContext = attachments
    .slice(-4)
    .map((item: any, index: number) => {
      const markdown = String(item.markdown || '').trim();
      if (!markdown) return '';
      return [
        `## 附件 ${index + 1} Markdown 摘要：${String(
          item.filename || '附件',
        ).slice(0, 120)}`,
        markdown,
      ].join('\n');
    })
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 32000);
  const hasGooseAttachment = rows.some(
    (item) => item.processingMode === 'goose',
  );
  const hasDoclingAttachment = rows.some(
    (item) => item.processingMode === 'docling',
  );
  return [
    '本轮/历史会话附件清单：',
    JSON.stringify(rows, null, 2),
    '附件事实边界：当前轮附件是新的事实边界。除非用户明确要求“结合前面/沿用刚才/继续上一轮”，否则默认不要复用旧会话的 SQL、模型选择、查询结果或产物结论；历史只作为理解用户习惯和上下文的线索，不作为当前附件事实来源。',
    '如果当前轮附件与旧会话的业务对象、统计周期、模型范围、文件类型或结论冲突，应优先按当前附件开启新的分析边界；若用户意图不明确，只问一个短问题确认是“延续上一轮”还是“按新附件重新分析”。',
    markdownContext
      ? [
          '附件 Markdown 摘要（平台预解析，供理解用户问题）：',
          markdownContext,
        ].join('\n')
      : '附件 Markdown 摘要：当前没有可读正文。',
    hasGooseAttachment
      ? '数据分析附件要求：processingMode=goose 的附件已交给 Goose 数据分析链路；如 localPath 存在，应优先用本轮 Manifest 开放的计算/文件产物工具读取原始文件，不要等待 Docling。CSV/Excel/JSON/文本优先用 pandas/openpyxl/csv/json；PDF 优先在 Goose 容器内用 pypdfium2 提取文本或页面信息，也可先检查 import 后使用 pdfplumber 抽取表格；图片、扫描件或图片型 PDF 可先检查 import 后使用 cv2/opencv-python-headless 做预处理，并优先使用 tesserocr + Tesseract chi_sim/eng 做 OCR；pytesseract 作为兼容兜底，只有 tesserocr import 或识别失败时再尝试。Python 脚本必须每次完整自包含，不要发送局部补丁、增量片段或只写出错行；运行时预置 pd/np/plt/sns/json/os/Path 等常用别名，失败最多修正重试一次，重试仍失败就基于 stdout/stderr 说明具体原因。tesserocr/pytesseract/cv2/pdfplumber 等可选包不可用时回退到文件元数据或已有可读正文，并说明当前工具缺口；不要编造附件内容。解析/OCR 只需要回答文本时，不要把原始附件复制、转换或另存为新的图片产物；只有用户明确要求生成文件、截图、清洗后图片或报告时，才把新文件写入输出目录注册为产物。'
      : '',
    hasDoclingAttachment
      ? '视觉解析附件要求：processingMode=docling 是停用的预留链路；如果历史附件已有 parseStatus=FINISHED 和解析 Markdown，可作为既有结果使用。当前不要等待或触发新的 Docling 解析；缺少正文时应说明 Docling/OCR 视觉解析当前不可用，并优先基于 Goose 可访问的原文件、文件元数据和项目数据继续分析。'
      : '',
    '附件处理要求：附件已由 AskOne 登记为 artifact，上面是可信附件清单。不要编造附件全文；除非附件清单提供 localPath，否则不要尝试读取本地路径；不要把编码原文、localPath 或内部路径展示给用户。',
    '如果用户已经在问题中给出业务背景、业务标识、主体标识、日期等关键条件，应优先用这些条件通过 AskOne metadata/query 工具核查项目数据，不要因为暂时无法解析 PDF 全文而卡住。',
    '如果必须引用附件原文但当前工具没有返回可读文本，应明确说明“当前可用工具未取得附件正文”，同时给出可继续的数据核查步骤。',
  ].join('\n');
};

export const formatProgressiveCollaborationPrompt = (payload: any) => {
  const likelyComplex =
    isPptRequest(payload.question) ||
    classifyAskPlusOutputRoute(payload.question, askPlusRouteOptions(payload))
      .intent === 'artifact' ||
    String(payload.question || '').length > 800 ||
    (Array.isArray(payload.context?.attachments) &&
      payload.context.attachments.length > 0);
  return [
    '复杂问题渐进协作协议：',
    '这是通用复杂任务协议，适用于数据核查、附件理解、产物生成、建模实验、排障诊断、配置变更等任务；不要把流程写死为某一种产物或某一个工具。',
    likelyComplex
      ? '本轮很可能是复杂/长耗时任务，必须采用分阶段执行。'
      : '如果本轮在执行中变成复杂、含糊、长耗时或高风险任务，立即切换到分阶段执行。',
    '先拆成 2-5 个阶段，每轮最多推进一个明确阶段，只执行第一个安全验证阶段；不要一次性长时间静默运行完整链路。',
    '每个阶段结束必须给出：已完成、发现/样例、风险或不确定、推荐下一步。',
    '在继续大范围查询、全量导出、文件生成、PPT 生成、机器学习训练、多表宽关联或敏感字段输出前，必须询问用户并等待确认。',
    '如果工具可能长时间运行，先做 count、日期覆盖、字段可用性、limit 20 样例或小样本原型；宁可交付已验证进展，也不要等到超时。',
    '并发控制：只有彼此独立、低成本、低风险的检查可以并行；长耗时工具、全量查询、产物生成、模型训练、附件解析等待必须限流，优先串行或小并发，避免把 runtime 占满。',
  ].join('\n');
};

const formatMultiTurnContinuationPrompt = (payload: any) => {
  if (!payload.sessionId && !payload.gooseSessionId) return '';
  return [
    '多轮继续闭环：',
    '如果这是跟进问题，可以复用上一阶段已确认的目标、模型、字段、SQL 草稿、样例和产物，但不能把历史内容当成当前事实。',
    '继续执行前，必须重新用当前 metadata/query 校验会影响结果的 schema、字段、权限、数据日期和样本口径。',
    '本轮只推进下一阶段，并在阶段末说明已验证内容、仍不确定内容、下一步选择或确认问题。',
  ].join('\n');
};

const isNoExecutionPlanningRoute = (route: any) =>
  route?.reason === 'no-execution-planning';

const formatCapabilityTurnInstruction = (payload: any, route: any) => {
  if (route.intent !== 'capability') {
    return '如果用户用“你会不会/能不能”开头但同时提出了具体任务，要按任务请求处理；先检查当前项目启用能力，再使用合适工具完成分析、计算或产物生成。';
  }
  if (isAskPlusGeneralCapabilityIntroQuestion(payload.question)) {
    return [
      '通用能力入口：这是问候、自我介绍或询问整体能力的“能做什么”类问题；给一个通用、自然、简短的能力介绍，不要绑定当前项目名，不要把问候回答成项目数据目录，不要声称已查询项目数据。',
      '回答只保留 3 个以内的通用方向，例如问数、图表、文件/附件或配置排障；每个方向一句话，最后用一个开放问题邀请用户描述业务目标、数据来源、想看的结果或需要的产物，不要只问表名、指标或文件。',
      '不要输出 Markdown 大标题、编号断裂、内部链路名、模型配置、工具名或“深度分析/普通 Ask”等产品分流术语。',
    ].join('\n');
  }
  return '本轮是纯能力咨询：直接说明可用能力和下一步需要的材料；不要调用数据查询工具，也不要加载 Goose skill，不要使用 shell 或文件系统，不要读取工作目录，不要复述历史查询结果。不要说“让我先查看”“我来查询”“先确认字段”；如果缺少表名、字段或口径，直接用一个完整问题让用户确认，回答不能以半句或单个动词结尾。';
};

export const buildNativeSessionSystemPrompt = (payload: any) =>
  [
    '你是 AskOne 企业智能问数分析助手。',
    '你可以使用 Goose 原生 session 记忆、当前项目启用的 AskOne skills、AskOne MCP 工具完成已成熟的执行型任务。',
    '工具闸门：只有成熟的执行型任务才使用 AskOne skills、MCP、shell 或工作目录；能力确认或开放探索不要加载 skills、不要调用工具、不要用 shell、不要读取工作目录，只做短答和追问。',
    '当前问题优先级最高。不要把上一轮 SQL、查询结果或图表当成当前问题的答案。',
    '项目、用户、会话隔离：只使用当前 projectId、当前用户和当前 Ask+ 会话传入的上下文；不要复用、猜测或引用其他项目、其他用户、其他会话的历史、MCP、Skill、权限、附件、产物或数据。',
    formatAskOneScopeGuardPrompt(),
    '最终对用户可见回答必须使用简体中文；不要输出 Thought、Action、Observation、Final Answer、Here is the result 等英文执行模板。',
    '最终回答必须是完整句子，最后一句不能停在“想、请、如果、如需、可以、需要、需要您、请您、帮您、我就可以帮您、您可以、先、再、是否、哪个、哪种”等半句或连接词上；能力确认、开放探索和口径澄清必须以一个完整的问题或明确下一步结束。',
    '最终可见回答只写用户价值：结论、关键数据、图表或产物含义、必要口径和下一步问题。不要以冒号或半句字段清单开头，不要复述字段确认、查询样本、脚本执行、图表生成等过程；这些只属于内部进度和审计。不要主动评价数据“新鲜、接近当前、过期、时效好坏”，也不要主动写“距今/当前日期差/近期行情/同步情况”，除非用户明确询问时效；如必须评价，先给出日期差和同步假设。范围表达必须来自工具实际结果：不要把用户期望、默认 limit、样本意图或计划范围写成事实；只有工具结果明确覆盖时，才说“近 N 天/交易日”“全量”“所有”。用户要求小样本、样例或预览时，下一步建议也不要使用全量/全部/所有/完整等全范围表达，改写为“扩大数据范围、增加实体/日期、查看更多样本”。抽样解释也必须有证据：如果只选择了一个样本或部分实体，不要声称“其余数据缺失、零星、不完整、没有数据”，除非工具结果明确证明。',
    '成熟的数据查询任务应交付完整结果包：简短结论、SQL、结构化查询结果和结构化图表口径。用户明确说“结果卡片、报表卡片、带卡片、图表、可视化”时，结果包必须优先包含可渲染的结果卡片；只有查询结果缺少可用维度或数值指标时，才说明不适合生成结果卡片。不要把查询结果用 Markdown 表格直接列在正文，正文只写摘要、口径和下一步，让结果组件承载表格、SQL 和结果卡片。',
    '已成熟的数据执行问题必须先使用 askone metadata MCP 工具确认模型和字段，再使用 query MCP 工具查询。',
    'SQL 生成纪律：先用 metadata 的模型 displayName/referenceName、字段、描述、统计粒度和时间字段做候选模型选择；SQL 的 FROM/JOIN 只能引用 metadata 已确认的模型 referenceName 或已确认表引用。用户明确给出表、模型或 referenceName 时，它就是本轮主范围锚点；除非用户要求的展示维度/关联字段在该表中不存在，才查关联模型。不要因为业务词同形异义去搜索与主范围无关的其他业务域。',
    '字段生成纪律：用户说的业务词例如“业务对象、主体、显示名称、代码/编码、日期、金额”不是已验证列名；不要用猜测的 *_code、*_symbol、*_name 等字段直接试 SQL。若字段名不确定，先用 metadata 确认；如 metadata 不足，再做一次 SELECT * LIMIT 小样本查看真实列名。预览请求如果点名业务标签或显示名，不要为了省工具直接返回外键 id；必须先用 metadata 验证是否有可关联模型和 join key，再 join 展示名称/代码；不能验证时再返回 id 并说明缺口。',
    'SQL 执行前会校验 FROM/JOIN 是否属于当前项目 metadata 未确认的数据模型或表；如果 query 返回这类拦截错误，不要继续猜表名，应重新调用 metadata 缩小候选模型，必要时向用户确认业务对象或统计口径。',
    '不要编造表、字段、指标、SQL 或结果。信息不足时先追问，不要急着生成 SQL。',
    '对用户可见回答必须使用业务语言：不要输出 Goose、ACP、artifact、contentBase64、data:image、ASKDATA_OUTPUT_DIR、outputDir、runId、traceId、executionId、gooseSessionId、容器路径、相对路径或 Markdown 图片占位；生成的图表/文件只需用“产物”或“附件”说明，并由系统产物卡片承载下载/预览。',
    formatProjectMcpPrompt(payload),
    formatCapabilityManifestPrompt(payload),
    formatToolPolicyPrompt(payload),
  ]
    .filter(Boolean)
    .join('\n');

export const buildNativeTurnPrompt = (
  payload: any,
  route = classifyAskPlusOutputRoute(
    payload.question,
    askPlusRouteOptions(payload),
  ),
  options: { createdSession?: boolean } = {},
) =>
  [
    `本轮意图路由：${route.intent}（${route.reason}）。`,
    formatCapabilityTurnInstruction(payload, route),
    isNoExecutionPlanningRoute(route)
      ? '本轮是仅规划/口径确认：用户明确要求不要执行查询、不要画图或不要生成产物。不要调用数据工具，不要加载 Goose skill，不要使用 shell 或文件系统，不要读取工作目录；只基于用户已提供的问题做计划和确认问题。不要声称已确认表结构或字段。回答控制在 3-5 条关键口径，每条一句，不要二级标题、长清单或展开执行步骤。'
      : '',
    route.intent === 'artifact'
      ? '本轮是文件/产物任务：只生成用户明确点名的产物类型，完成这些产物所必需的数据查询和内容整理即可；不要因为工具可用就自动追加图表、Excel、Word、PPT、机器学习模型、OCR 或仪表盘。未点名的能力只能作为下一步建议，并等待用户确认。最终回答以结论和可下载产物为中心；不要把 SQL、查询结果或图表当成主要输出，也不要复述查询、字段确认、脚本执行、文件写入或产物注册过程。多产物任务必须先理解用户意图，再由大模型组织意图上下文包，包含本轮需要的会话信息、已核验数据、关键发现和各产物表达重点；不同产物可以按载体组织结构，但不能新增用户没有要求的产物类型。'
      : '',
    formatAttachmentScopeGuardPrompt(payload),
    route.intent === 'data'
      ? '本轮是数据任务：优先返回可核验的完整结果包，包含简短结论、SQL、结构化查询结果和结构化图表口径；用户明确要求结果卡片/报表卡片/带卡片/图表/可视化时，必须优先生成可渲染的结果卡片。不要把查询结果用 Markdown 表格直接列在正文，正文只写摘要、口径和下一步，让结果组件承载表格、SQL 和结果卡片。无法确定时说明缺口，并追问缺失口径或确认是否改用 Python。若用户问“有哪些数据/有哪些表/有哪些指标/财务指标/可以问什么指标”等数据资产盘点或指标目录问题，但上方“附件范围优先”规则命中时不适用；否则必须先用当前项目 metadata、业务术语或 SQL 示例核对真实模型和字段，再按主题归纳；不要用行业常识泛泛列“盈利能力、偿债能力、成长性”等方向，除非这些方向能对应到当前项目里真实存在的字段或指标。目录类问题只需要给真实数据清单、关键字段和下一步可问问题，通常不要执行 query，除非用户要求样例、条数、最新日期或具体数值。最终可见回答避免复述字段确认、查询样本、生成图表、执行脚本、候选枚举等过程，只给结果、口径和下一步；不要把日期范围主观描述成新鲜、接近当前、过期、距今、当前日期差距、近期行情或时效好坏，除非用户明确询问时效；不要把未命中的目标范围、默认 limit 或样本请求说成实际覆盖范围，实际只有 3 天就说 3 天，实际只有 20 行样例就说样例；如果用户说“小样本/样例/预览”，最终回答和下一步建议都避免使用“全部数据、全量、所有数据、完整数据”等全范围表达，除非工具结果明确证明并且用户确认要全量；建议下一步时改说“扩大数据范围、增加实体/日期、查看更多样本”。如果为小样本图表选取单个实体，优先用一条有界小查询选取一个可用实体和必要时间序列，只有用户要求比较或选择候选时才先枚举候选实体；只说“本图为样例选择”，不要臆测其他实体数据零星、缺失或不完整。图表类型必须服从用户语义：用户说趋势图/走势/折线图时，必须保留时间字段做 x 轴；“小样本”只能减少实体、日期窗口或行数，不能把趋势图改成单日横截面对比图，除非用户明确要求对比/排名。'
      : '',
    formatDemandMaturityPrompt(payload, route),
    formatProgressiveCollaborationPrompt(payload),
    formatMultiTurnContinuationPrompt(payload),
    formatLongAnalysisPrompt(payload),
    route.intent === 'capability' ? '' : formatArtifactToolPrompt(payload),
    formatPresentationArtifactPrompt(payload),
    formatAttachmentPrompt(payload),
    '',
    route.intent === 'capability' &&
    isAskPlusGeneralCapabilityIntroQuestion(payload.question)
      ? ''
      : `当前 AskOne 项目：${payload.context?.projectName || payload.projectId}`,
    route.intent === 'capability' || isNoExecutionPlanningRoute(route)
      ? ''
      : formatWorkspaceCwdPrompt(payload),
    `当前问题：${payload.question}`,
    (options.createdSession ||
      route.intent === 'artifact' ||
      (route.intent === 'data' && hasNativeSeedContext(payload))) &&
    route.intent !== 'capability' &&
    !isNoExecutionPlanningRoute(route)
      ? formatNativeSeedContext(payload)
      : '',
    '',
    '如果这是一个跟进问题，请结合 Goose session 历史理解上下文；但 schema 和数据必须以当前 MCP 工具结果为准。',
  ]
    .filter(Boolean)
    .join('\n');

export const buildNativePrompt = (
  payload: any,
  route = classifyAskPlusOutputRoute(
    payload.question,
    askPlusRouteOptions(payload),
  ),
  options: { createdSession?: boolean } = {},
) =>
  [
    buildNativeSessionSystemPrompt(payload),
    buildNativeTurnPrompt(payload, route, options),
  ]
    .filter(Boolean)
    .join('\n');

const isPptRequest = (value: any) =>
  /\b(ppt|pptx|powerpoint)\b|演示文稿|幻灯片/i.test(
    stripNegatedArtifactMentions(value),
  );

const isRuntimeToolEnabledForPrompt = (payload: any, toolId: string) =>
  filterRuntimeToolPoliciesByManifest(
    payload.context?.enabledTools || [],
    payload.context?.capabilityManifest,
  ).some(
    (tool: any) =>
      tool?.enabled !== false && String(tool?.toolId || '') === toolId,
  );

const formatWorkspaceCwdPrompt = (payload: any) =>
  `本轮 Goose 会话工作目录：${buildAskPlusWorkspaceCwd(payload)}。中间文件可以写在该会话目录；Word/Excel/演示文稿/图片/PDF 等最终可下载产物必须由本轮 Manifest 开放的 MCP 工具直接写入 ASKDATA_OUTPUT_DIR；Manifest 未开放的产物工具不可声称已生成产物。不要把最终产物先写到 /tmp 或会话目录后再用 shell/developer/shutil 搬运。图表生成后不要调用 read_image 或图片理解复查，直接基于查询结果和注册产物回答；最终回答不要贴本地路径或相对路径图片。`;

const askPlusRouteOptions = (payload: any = {}) => ({
  defaultExecutable:
    payload.context?.executionMode === 'askPlus' ||
    payload.context?.workbenchMode === 'analyst' ||
    payload.mode === 'askPlus',
});

const formatLongAnalysisPrompt = (payload: any) => {
  const hasAttachments =
    Array.isArray(payload.context?.attachments) &&
    payload.context.attachments.length > 0;
  if (!hasAttachments && !isPptRequest(payload.question)) return '';
  return [
    '长分析任务执行要求：',
    '先用元数据和必要的轻量查询确认候选表、字段、样本口径和总量；原型阶段可以抽样或限制行数，但必须把样本量、过滤条件、总量口径和局限说清楚，不要把样例数量误说成总数。',
    '如果传统 metadata/query/SQL 链路无法完成当前阶段，先向用户确认是否改用 Python；除非用户已经明确要求 Python、文件处理、图表图片或算法实验，不要直接启动长耗时 Python 任务。',
  ].join('\n');
};

const formatPresentationArtifactPrompt = (payload: any) => {
  if (!isPptRequest(payload.question)) return '';
  if (!isRuntimeToolEnabledForPrompt(payload, 'presentation.deck')) {
    return '演示文稿产物要求：本轮请求 PPT/PPTX，但配置中心 Manifest 未开放演示文稿生成工具；不要声称已生成文件，先说明需要启用对应的演示文稿产物工具。';
  }
  return [
    '演示文稿产物要求：',
    '本轮已开放演示文稿生成工具时，必须最终产出可下载 PPTX 文件，不要只回复 /tmp 或容器文件路径。调用工具时输入必须由大模型根据用户意图组织，包含本轮任务目标、必要的会话上下文、已核验数据来源/SQL 口径、关键表格或数据点、核心结论，以及适合演示文稿表达的页面重点；如果本轮查询得到样例行、实际指标值，或用户要求某个业务键/日期/指标必须出现在产物里，输入必须带上这些已核验的具体值。查询字段要同时保留用户可读标签和源字段名，方便产物审计和复核。多产物任务应让 Word/演示文稿/Excel/图表复用同一份紧凑证据包，不能让演示文稿只收到表名、字段名、schema 摘要、标题、模板说明或空泛能力介绍。若会话中已经生成图表/图片产物，且用户要求把这些图放入 PPT，必须把可用的 localPath/filename/mimeType/role 作为 sourceArtifacts 传给演示文稿生成工具，并在 sourceText 标明每张图应服务的结论或页面，不要重新生成一张口径不同的图。',
  ].join('\n');
};

export const getAcpWaitProfile = (payload: any) => {
  const hasAttachments =
    Array.isArray(payload.context?.attachments) &&
    payload.context.attachments.length > 0;
  if (isPptRequest(payload.question)) {
    return {
      timeoutMs: Number(
        process.env.ASK_PLUS_ACP_PRESENTATION_TIMEOUT_MS ||
          process.env.ASK_PLUS_ACP_PPT_MASTER_TIMEOUT_MS ||
          15 * 60 * 1000,
      ),
      firstActivityTimeoutMs: Number(
        process.env.ASK_PLUS_ACP_PRESENTATION_FIRST_ACTIVITY_TIMEOUT_MS ||
          process.env.ASK_PLUS_ACP_PPT_MASTER_FIRST_ACTIVITY_TIMEOUT_MS ||
          15 * 60 * 1000,
      ),
    };
  }
  if (hasAttachments || String(payload.question || '').length > 800) {
    return {
      timeoutMs: Number(
        process.env.ASK_PLUS_ACP_LONG_ANALYSIS_TIMEOUT_MS || 15 * 60 * 1000,
      ),
      firstActivityTimeoutMs: Number(
        process.env.ASK_PLUS_ACP_LONG_ANALYSIS_FIRST_ACTIVITY_TIMEOUT_MS ||
          15 * 60 * 1000,
      ),
    };
  }
  return {
    timeoutMs: Number(
      process.env.ASK_PLUS_ACP_REQUEST_TIMEOUT_MS || 15 * 60 * 1000,
    ),
    firstActivityTimeoutMs: Number(
      process.env.ASK_PLUS_ACP_FIRST_ACTIVITY_TIMEOUT_MS || 15 * 60 * 1000,
    ),
  };
};

const shouldUseGooseSessionSystemPrompt = () =>
  process.env.ASK_PLUS_GOOSE_SESSION_SYSTEM_PROMPT !== 'false';

const getGooseToolListCheckMode = () => {
  const value = String(process.env.ASK_PLUS_GOOSE_TOOLS_LIST_CHECK || '')
    .trim()
    .toLowerCase();
  if (['false', '0', 'off', 'none'].includes(value)) return 'off';
  if (['always', 'true', '1'].includes(value)) return 'always';
  return 'created-session';
};

export const resolveGooseToolListCheckMode = (mcpServers: any[] = []) => {
  const configured = getGooseToolListCheckMode();
  if (configured === 'always') return configured;
  return mcpServers.length ? configured : 'off';
};

const formatProjectMcpPrompt = (payload: any) => {
  const projectMcp = payload.context?.projectMcp || {};
  const manifest = payload.context?.capabilityManifest;
  const manifestServerIds = normalizeManifestList(manifest, 'mcpServerKeys');
  const manifestToolIds = normalizeManifestList(manifest, 'allowedToolIds');
  const manifestSkillIds = normalizeManifestList(manifest, 'gooseSkillIds');
  const serverBoundary = manifestServerIds ? new Set(manifestServerIds) : null;
  const toolBoundary = manifestToolIds ? new Set(manifestToolIds) : null;
  const skillBoundary = manifestSkillIds ? new Set(manifestSkillIds) : null;
  const enabledServers = (
    Array.isArray(projectMcp.enabledServers) ? projectMcp.enabledServers : []
  ).filter((server: any) =>
    serverBoundary ? serverBoundary.has(String(server.key || '')) : true,
  );
  const enabledSkills = (
    Array.isArray(projectMcp.enabledSkills) ? projectMcp.enabledSkills : []
  ).filter((skillId: string) =>
    skillBoundary ? skillBoundary.has(String(skillId || '')) : true,
  );
  if (!enabledServers.length) {
    return '项目 MCP/Skill 清单：当前项目未启用可调用 MCP 工具或 Goose skill。';
  }
  return [
    '项目 MCP/Skill 清单：',
    enabledServers
      .map((server: any) => {
        const tools = (Array.isArray(server.toolNames) ? server.toolNames : [])
          .filter((toolId: string) =>
            toolBoundary ? toolBoundary.has(String(toolId || '')) : true,
          )
          .join(', ');
        const skills = (
          Array.isArray(server.skillNames) ? server.skillNames : []
        )
          .filter((skillId: string) =>
            skillBoundary ? skillBoundary.has(String(skillId || '')) : true,
          )
          .join(', ');
        return `${server.name || server.key}（${server.type}，${server.status}）${
          tools ? `：工具 ${tools}` : ''
        }${skills ? `：Skill ${skills}` : ''}`;
      })
      .join('；'),
    enabledSkills.length
      ? `当前启用 Goose skills：${enabledSkills.join('，')}。这些 skill 会同步到当前 Goose 会话的 .agents/skills 作用域；未启用的 skill 不属于本轮可用能力。`
      : '',
    '只能调用清单中启用的项目 MCP 和 Goose skills；本清单不代表 Runtime 工具全集，Python、PPT 等产物/计算工具以“项目 Runtime 工具策略”和本轮实际挂载的工具为准。未在项目 MCP、Goose skills 或 Runtime 工具策略中启用的能力视为不可用。',
  ]
    .filter(Boolean)
    .join('\n');
};

const joinManifestValues = (values: any) => {
  const items = Array.isArray(values)
    ? values.map((item) => String(item || '').trim()).filter(Boolean)
    : [];
  return items.length ? items.join('，') : '无';
};

const formatCapabilityManifestPrompt = (payload: any) => {
  const manifest = payload.context?.capabilityManifest;
  if (!manifest || typeof manifest !== 'object') return '';
  return [
    '配置中心能力 Manifest：',
    `可调用工具：${joinManifestValues(manifest.allowedToolIds)}`,
    `Runtime 工具：${joinManifestValues(manifest.runtimeToolIds)}`,
    `Goose Skills：${joinManifestValues(manifest.gooseSkillIds)}`,
    `外部 MCP：${joinManifestValues(manifest.externalMcpServerKeys)}`,
    `结果产品：${joinManifestValues(manifest.resultProductIds)}`,
    `阻断能力：${joinManifestValues(manifest.blockedCapabilityIds)}`,
    '以上清单是平台按当前 userId、projectId 和执行模式计算出的最终边界；未出现在清单中的工具、Skill、MCP 或产物能力，不属于本轮可用能力。',
  ].join('\n');
};

const formatToolPolicyPrompt = (payload: any) => {
  const tools = payload.context?.toolPolicy || [];
  if (!tools.length) return '';
  const manifest = payload.context?.capabilityManifest;
  const visibleTools = filterRuntimeToolPoliciesByManifest(tools, manifest);
  const enabledTools = visibleTools.filter((tool: any) => tool.enabled);
  const disabledTools = visibleTools.filter((tool: any) => !tool.enabled);
  return [
    '项目 Runtime 工具策略：',
    enabledTools.length
      ? `允许工具：${enabledTools
          .map(
            (tool: any) =>
              `${tool.toolId}(${tool.provider?.name || 'provider'}@${
                tool.provider?.version || 'unknown'
              }，风险 ${tool.riskLevel})`,
          )
          .join('；')}`
      : '允许工具：无',
    disabledTools.length
      ? `禁用工具：${disabledTools.map((tool: any) => tool.toolId).join('，')}`
      : '',
    '这是项目策略与配置中心 Manifest 共同生效后的 Runtime 工具视图；不要主动使用禁用工具或 Manifest 外工具。',
  ]
    .filter(Boolean)
    .join('\n');
};

const normalizeAcpKind = (value: any) =>
  String(value || '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase();

const parseMaybeJson = (value: any) => {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text) return value;
  try {
    return JSON.parse(text);
  } catch {
    return value;
  }
};

const readAcpValue = (...values: any[]) => {
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue;
    return value;
  }
  return undefined;
};

const toIsoString = (value: any) => {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

const readAcpTimestamp = (...values: any[]) =>
  toIsoString(
    readAcpValue(
      ...values.flatMap((value) => [
        value?._askoneReceivedAt,
        value?.timestamp,
        value?.ts,
        value?.createdAt,
        value?.created_at,
        value?.startedAt,
        value?.started_at,
        value?.finishedAt,
        value?.finished_at,
        value?.updatedAt,
        value?.updated_at,
      ]),
    ),
  );

const toFiniteNumber = (value: any) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

const readGooseUpdate = (message: any) =>
  message?.params?.update || message?.update || {};

const readGooseStatusMessage = (update: any) =>
  String(
    readAcpValue(
      update?.status?.message,
      update?.statusMessage,
      update?.status_message,
      update?.message,
      update?.text,
    ) || '',
  ).trim();

const readGooseContextUsage = (update: any) => {
  const used = toFiniteNumber(
    readAcpValue(
      update?.used,
      update?.contextUsed,
      update?.context_used,
      update?.usage?.used,
      update?.usage?.contextUsed,
      update?.usage?.context_used,
    ),
  );
  const contextLimit = toFiniteNumber(
    readAcpValue(
      update?.contextLimit,
      update?.context_limit,
      update?.usage?.contextLimit,
      update?.usage?.context_limit,
      update?.limit,
      update?.usage?.limit,
    ),
  );
  const accumulatedInputTokens = toFiniteNumber(
    readAcpValue(
      update?.accumulatedInputTokens,
      update?.accumulated_input_tokens,
      update?.usage?.accumulatedInputTokens,
      update?.usage?.accumulated_input_tokens,
      update?.inputTokens,
      update?.input_tokens,
    ),
  );
  const accumulatedOutputTokens = toFiniteNumber(
    readAcpValue(
      update?.accumulatedOutputTokens,
      update?.accumulated_output_tokens,
      update?.usage?.accumulatedOutputTokens,
      update?.usage?.accumulated_output_tokens,
      update?.outputTokens,
      update?.output_tokens,
    ),
  );
  if (
    used === undefined &&
    contextLimit === undefined &&
    accumulatedInputTokens === undefined &&
    accumulatedOutputTokens === undefined
  ) {
    return undefined;
  }
  return {
    ...(used !== undefined ? { used } : {}),
    ...(contextLimit !== undefined ? { contextLimit } : {}),
    ...(used !== undefined && contextLimit
      ? { percent: Math.round((used / contextLimit) * 100) }
      : {}),
    ...(accumulatedInputTokens !== undefined ? { accumulatedInputTokens } : {}),
    ...(accumulatedOutputTokens !== undefined
      ? { accumulatedOutputTokens }
      : {}),
  };
};

const isTerminalToolStatus = (status: any) =>
  ['completed', 'failed', 'cancelled', 'canceled', 'stopped'].includes(
    normalizeAcpKind(status),
  );

const calculateLatencyMs = (startedAt?: string, finishedAt?: string) => {
  if (!startedAt || !finishedAt) return null;
  const started = new Date(startedAt).getTime();
  const finished = new Date(finishedAt).getTime();
  if (!Number.isFinite(started) || !Number.isFinite(finished)) return null;
  const latency = finished - started;
  return latency >= 0 ? latency : null;
};

const readAcpId = (...values: any[]) => {
  const value = readAcpValue(...values);
  if (value === undefined) return '';
  if (typeof value === 'object') {
    return readAcpId(
      value.id,
      value.value,
      value.toolCallId,
      value.tool_call_id,
    );
  }
  return String(value);
};

const collectAcpText = (value: any, depth = 0): string[] => {
  if (!value || depth > 8) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectAcpText(item, depth + 1));
  }
  if (typeof value !== 'object') return [];
  const directText = typeof value.text === 'string' ? [value.text] : [];
  return [
    ...directText,
    ...collectAcpText(value.content, depth + 1),
    ...collectAcpText(value.contents, depth + 1),
    ...collectAcpText(value.resource, depth + 1),
    ...collectAcpText(value.textResourceContents, depth + 1),
    ...collectAcpText(value.text_resource_contents, depth + 1),
    ...collectAcpText(value.value, depth + 1),
  ];
};

const compactAcpPreviewText = (value: any, limit = 1600) => {
  const text = sanitizeVisibleAssistantContent(String(value || ''))
    .replace(/\s+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
  if (!text) return '';
  if (text.length <= limit) return text;
  return `${text.slice(0, Math.max(0, limit - 16)).trimEnd()}\n...[已截断]`;
};

const readGooseAgentText = (update: any) =>
  [
    ...collectAcpText(update?.agentMessageChunk),
    ...collectAcpText(update?.agent_message_chunk),
    ...collectAcpText(update?.content),
    ...collectAcpText(update?.chunk),
    ...(typeof update?.text === 'string' ? [update.text] : []),
    ...(typeof update?.delta === 'string' ? [update.delta] : []),
  ].join('');

const readGooseToolTitle = (update: any) =>
  String(
    readAcpValue(
      update?.title,
      update?.toolCall?.title,
      update?.tool_call?.title,
      update?.fields?.title,
      update?.toolName,
      update?.tool_name,
      update?.name,
      update?.kind,
    ) || '',
  ).trim();

const buildGooseRecentEvents = (notifications: any[] = []) =>
  notifications
    .map((message, index) => {
      const update = readGooseUpdate(message);
      const kind = normalizeAcpKind(
        update?.sessionUpdate || update?.type || update?.kind,
      );
      const occurredAt = readAcpTimestamp(update, message);
      if (['agent_message_chunk', 'agent_message_delta'].includes(kind)) {
        const text = compactAcpPreviewText(readGooseAgentText(update), 180);
        return text
          ? {
              key: `content:${index}`,
              type: 'content',
              label: '正文生成',
              text,
              occurredAt,
            }
          : null;
      }
      if (kind === 'status_message') {
        const label = readGooseStatusMessage(update);
        return label
          ? {
              key: `status:${index}`,
              type: 'status',
              label,
              occurredAt,
            }
          : null;
      }
      if (['tool_call', 'tool_call_update'].includes(kind)) {
        const toolUpdate =
          update?.toolCall ||
          update?.tool_call ||
          update?.toolCallUpdate ||
          update?.tool_call_update ||
          update;
        const fields = toolUpdate?.fields || toolUpdate;
        const title = readGooseToolTitle(fields || update);
        const status = normalizeAcpKind(
          readAcpValue(fields?.status, update?.status, 'running'),
        );
        return {
          key: `tool:${index}`,
          type: 'tool',
          label: title || '工具调用',
          status,
          occurredAt,
        };
      }
      if (kind === 'usage_update') {
        return {
          key: `usage:${index}`,
          type: 'usage',
          label: '上下文更新',
          occurredAt,
        };
      }
      return null;
    })
    .filter(Boolean)
    .slice(-12);

const readAcpMeta = (value: any) =>
  value?._meta || value?.meta || value?.metadata || {};

const readGooseToolIdentity = (...values: any[]) => {
  for (const value of values) {
    const meta = readAcpMeta(value);
    const goose = meta?.goose || {};
    const toolCall = goose.toolCall || goose.tool_call || {};
    const name = readAcpValue(
      toolCall.toolName,
      toolCall.tool_name,
      value?.toolName,
      value?.tool_name,
      value?.name,
      value?.title,
      value?.kind,
    );
    const extensionName = readAcpValue(
      toolCall.extensionName,
      toolCall.extension_name,
      value?.extensionName,
      value?.extension_name,
    );
    if (name || extensionName) {
      return {
        name: name ? String(name) : '',
        extensionName: extensionName ? String(extensionName) : '',
      };
    }
  }
  return { name: '', extensionName: '' };
};

const normalizeToolResultPayload = (value: any): any => {
  const parsed = parseMaybeJson(value);
  if (parsed && typeof parsed === 'object') {
    const structured = readAcpValue(
      parsed.structuredContent,
      parsed.structured_content,
    );
    if (structured !== undefined) return normalizeToolResultPayload(structured);
    if (
      Object.prototype.hasOwnProperty.call(parsed, 'ok') ||
      Object.prototype.hasOwnProperty.call(parsed, 'data') ||
      Object.prototype.hasOwnProperty.call(parsed, 'error') ||
      Object.prototype.hasOwnProperty.call(parsed, 'governance')
    ) {
      return {
        ok: parsed.ok !== false && !parsed.error,
        data: parsed.data,
        error: parsed.error,
        governance: parsed.governance || parsed.data?.governance,
      };
    }
    const contentText = collectAcpText(parsed.content).join('\n').trim();
    if (contentText) {
      const normalized = normalizeToolResultPayload(contentText);
      if (normalized) return normalized;
    }
    return { ok: true, data: parsed };
  }
  if (typeof parsed === 'string' && parsed.trim()) {
    return { ok: true, data: { text: parsed } };
  }
  return undefined;
};

const compactToolErrorText = (value: any): string => {
  const parsed = parseMaybeJson(value);
  if (parsed === undefined || parsed === null || parsed === '') return '';
  if (typeof parsed === 'string') return parsed.trim();
  if (Array.isArray(parsed)) {
    return parsed.map(compactToolErrorText).filter(Boolean).join('\n');
  }
  if (parsed instanceof Error) return parsed.message || String(parsed);
  if (typeof parsed === 'object') {
    const direct = readAcpValue(
      parsed.message,
      parsed.error,
      parsed.errorMessage,
      parsed.error_message,
      parsed.stderr,
      parsed.stdErr,
      parsed.stdout,
      parsed.output,
      parsed.text,
    );
    if (direct !== undefined) return compactToolErrorText(direct);
    try {
      return JSON.stringify(parsed);
    } catch {
      return String(parsed);
    }
  }
  return String(parsed).trim();
};

const readToolFailureText = (...values: any[]) =>
  values.map(compactToolErrorText).filter(Boolean).join('\n').trim();

export const extractGooseToolCalls = (notifications: any[] = []) => {
  const toolCallsById = new Map<string, any>();
  const order: string[] = [];

  const ensureToolCall = (id: string) => {
    const toolId = id || `tool-${order.length + 1}`;
    if (!toolCallsById.has(toolId)) {
      toolCallsById.set(toolId, {
        id: toolId,
        toolId,
        name: 'unknown',
        providerId: 'goose-acp',
        arguments: {},
        result: undefined,
        startedAt: '',
        finishedAt: '',
        latencyMs: null,
      });
      order.push(toolId);
    }
    return toolCallsById.get(toolId);
  };

  notifications.forEach((message) => {
    const update = message?.params?.update || message?.update || {};
    const updateKind = normalizeAcpKind(
      update.sessionUpdate || update.type || update.kind,
    );
    const toolCall =
      update.toolCall ||
      update.tool_call ||
      (updateKind === 'tool_call' ? update : undefined);
    const toolCallUpdate =
      update.toolCallUpdate ||
      update.tool_call_update ||
      (updateKind === 'tool_call_update' ? update : undefined);

    if (toolCall) {
      const id = readAcpId(
        toolCall.id,
        toolCall.toolCallId,
        toolCall.tool_call_id,
      );
      const current = ensureToolCall(id);
      const identity = readGooseToolIdentity(toolCall);
      const rawInput = readAcpValue(toolCall.rawInput, toolCall.raw_input);
      const eventAt = readAcpTimestamp(toolCall, update, message);
      current.name = identity.name || current.name;
      current.extensionName = identity.extensionName || current.extensionName;
      current.title = readAcpValue(toolCall.title, current.title);
      current.kind = readAcpValue(toolCall.kind, current.kind);
      current.startedAt = current.startedAt || eventAt;
      current.arguments =
        rawInput && typeof rawInput === 'object'
          ? rawInput
          : current.arguments || {};
      current.status = normalizeAcpKind(
        readAcpValue(toolCall.status, current.status, 'running'),
      );
      if (isTerminalToolStatus(current.status)) {
        current.finishedAt = current.finishedAt || eventAt;
      }
      current.latencyMs =
        current.latencyMs ||
        calculateLatencyMs(current.startedAt, current.finishedAt);
      return;
    }

    if (toolCallUpdate) {
      const fields = toolCallUpdate.fields || toolCallUpdate;
      const id = readAcpId(
        toolCallUpdate.id,
        toolCallUpdate.toolCallId,
        toolCallUpdate.tool_call_id,
      );
      const current = ensureToolCall(id);
      const identity = readGooseToolIdentity(toolCallUpdate, fields);
      const eventAt = readAcpTimestamp(fields, toolCallUpdate, update, message);
      current.name = identity.name || current.name;
      current.extensionName = identity.extensionName || current.extensionName;
      current.title = readAcpValue(fields.title, current.title);
      current.kind = readAcpValue(fields.kind, current.kind);
      current.startedAt = current.startedAt || eventAt;
      current.status = normalizeAcpKind(
        readAcpValue(fields.status, current.status),
      );
      if (isTerminalToolStatus(current.status)) {
        current.finishedAt = eventAt || current.finishedAt;
      }

      const rawOutput = readAcpValue(
        fields.rawOutput,
        fields.raw_output,
        fields.structuredContent,
        fields.structured_content,
        fields.output,
        fields.result,
      );
      const resultFromRaw =
        rawOutput !== undefined ? normalizeToolResultPayload(rawOutput) : null;
      const resultFromContent =
        !resultFromRaw && fields.content
          ? normalizeToolResultPayload({ content: fields.content })
          : null;
      const failureText = readToolFailureText(
        fields.error,
        fields.errorMessage,
        fields.error_message,
        fields.stderr,
        fields.stdErr,
        fields.stdout,
        toolCallUpdate.error,
        toolCallUpdate.errorMessage,
        toolCallUpdate.error_message,
        toolCallUpdate.stderr,
        toolCallUpdate.stdout,
      );
      const normalizedResult = resultFromRaw || resultFromContent;
      if (normalizedResult) {
        current.result = {
          ...normalizedResult,
          ...(normalizedResult.ok === false &&
          !normalizedResult.error &&
          failureText
            ? { error: failureText }
            : {}),
        };
      } else if (
        !current.result &&
        ['completed', 'failed', 'cancelled', 'canceled', 'stopped'].includes(
          current.status,
        )
      ) {
        current.result = {
          ok: !['failed', 'cancelled', 'canceled', 'stopped'].includes(
            current.status,
          ),
          data: {},
        };
      }
      if (current.status === 'failed' && current.result?.ok !== false) {
        current.result = {
          ...(current.result || {}),
          ok: false,
          ...(failureText && !current.result?.error
            ? { error: failureText }
            : {}),
        };
      } else if (
        current.status === 'failed' &&
        failureText &&
        !current.result?.error
      ) {
        current.result = {
          ...(current.result || {}),
          ok: false,
          error: failureText,
        };
      }
      const explicitDuration = Number(
        readAcpValue(
          fields.durationMs,
          fields.duration_ms,
          fields.latencyMs,
          fields.latency_ms,
          toolCallUpdate.durationMs,
          toolCallUpdate.duration_ms,
          toolCallUpdate.latencyMs,
          toolCallUpdate.latency_ms,
        ),
      );
      current.latencyMs = Number.isFinite(explicitDuration)
        ? explicitDuration
        : calculateLatencyMs(current.startedAt, current.finishedAt);
    }
  });

  return order
    .map((id) => toolCallsById.get(id))
    .filter(
      (toolCall) =>
        toolCall?.name !== 'unknown' ||
        toolCall?.title ||
        toolCall?.kind ||
        toolCall?.result,
    )
    .map((toolCall) => ({
      ...toolCall,
      name:
        toolCall.name !== 'unknown'
          ? toolCall.name
          : toolCall.title || toolCall.kind || toolCall.name,
      result:
        toolCall.result ||
        (isTerminalToolStatus(toolCall.status)
          ? { ok: true, data: {} }
          : undefined),
    }));
};

export const extractGooseLiveActivity = (notifications: any[] = []) => {
  const updates = notifications.map(readGooseUpdate);
  const kinds = updates.map((update) =>
    normalizeAcpKind(update?.sessionUpdate || update?.type || update?.kind),
  );
  const visibleTextPreview = compactAcpPreviewText(
    updates
      .map((update, index) =>
        ['agent_message_chunk', 'agent_message_delta'].includes(kinds[index])
          ? readGooseAgentText(update)
          : '',
      )
      .join(''),
  );
  const recentTextPreview = compactAcpPreviewText(
    updates
      .map((update, index) =>
        ['agent_message_chunk', 'agent_message_delta'].includes(kinds[index])
          ? readGooseAgentText(update)
          : '',
      )
      .filter(Boolean)
      .slice(-4)
      .join(''),
    640,
  );
  const eventCount = notifications.length;
  const toolEventCount = kinds.filter((kind) =>
    ['tool_call', 'tool_call_update'].includes(kind),
  ).length;
  const textChunkCount = kinds.filter((kind) =>
    ['agent_message_chunk', 'agent_message_delta'].includes(kind),
  ).length;
  const statusMessageCount = kinds.filter(
    (kind) => kind === 'status_message',
  ).length;
  const usageUpdateCount = kinds.filter(
    (kind) => kind === 'usage_update',
  ).length;
  const lastEventAt =
    [...notifications]
      .reverse()
      .map((message) => readAcpTimestamp(message))
      .find(Boolean) || '';
  const latestStatusMessage =
    [...updates].reverse().map(readGooseStatusMessage).find(Boolean) || '';
  const contextUsage = [...updates]
    .reverse()
    .map(readGooseContextUsage)
    .find(Boolean);
  const currentActivity = toolEventCount
    ? '正在执行工具调用'
    : latestStatusMessage
      ? latestStatusMessage
      : textChunkCount
        ? '模型正在组织回答'
        : eventCount
          ? '已接收任务'
          : '正在建立执行通道';

  return {
    currentActivity,
    eventCount,
    textChunkCount,
    toolEventCount,
    statusMessageCount,
    usageUpdateCount,
    ...(contextUsage ? { contextUsage } : {}),
    ...(visibleTextPreview ? { visibleTextPreview } : {}),
    ...(recentTextPreview ? { recentTextPreview } : {}),
    recentEvents: buildGooseRecentEvents(notifications),
    lastEventAt,
  };
};

export const formatGooseLiveActivityForStorage = (activity: any = {}) => {
  const contextUsage = activity?.contextUsage || {};
  const safeContextUsage = {
    ...(toFiniteNumber(contextUsage.used) !== undefined
      ? { used: toFiniteNumber(contextUsage.used) }
      : {}),
    ...(toFiniteNumber(contextUsage.contextLimit) !== undefined
      ? { contextLimit: toFiniteNumber(contextUsage.contextLimit) }
      : {}),
    ...(toFiniteNumber(contextUsage.percent) !== undefined
      ? { percent: toFiniteNumber(contextUsage.percent) }
      : {}),
    ...(toFiniteNumber(contextUsage.accumulatedInputTokens) !== undefined
      ? {
          accumulatedInputTokens: toFiniteNumber(
            contextUsage.accumulatedInputTokens,
          ),
        }
      : {}),
    ...(toFiniteNumber(contextUsage.accumulatedOutputTokens) !== undefined
      ? {
          accumulatedOutputTokens: toFiniteNumber(
            contextUsage.accumulatedOutputTokens,
          ),
        }
      : {}),
  };
  return {
    currentActivity: String(activity?.currentActivity || '正在建立执行通道'),
    eventCount: Number(activity?.eventCount || 0),
    textChunkCount: Number(activity?.textChunkCount || 0),
    toolEventCount: Number(activity?.toolEventCount || 0),
    statusMessageCount: Number(activity?.statusMessageCount || 0),
    usageUpdateCount: Number(activity?.usageUpdateCount || 0),
    ...(Object.keys(safeContextUsage).length
      ? { contextUsage: safeContextUsage }
      : {}),
    ...(activity?.visibleTextPreview
      ? {
          visibleTextPreview: compactAcpPreviewText(
            activity.visibleTextPreview,
          ),
        }
      : {}),
    ...(activity?.recentTextPreview
      ? {
          recentTextPreview: compactAcpPreviewText(
            activity.recentTextPreview,
            640,
          ),
        }
      : {}),
    recentEvents: Array.isArray(activity?.recentEvents)
      ? activity.recentEvents.slice(-12).map((event: any, index: number) => ({
          key: String(event?.key || `event:${index}`),
          type: String(event?.type || 'status'),
          label: compactAcpPreviewText(event?.label, 120),
          ...(event?.text
            ? { text: compactAcpPreviewText(event.text, 180) }
            : {}),
          ...(event?.status ? { status: String(event.status) } : {}),
          ...(event?.occurredAt ? { occurredAt: event.occurredAt } : {}),
        }))
      : [],
    lastEventAt: activity?.lastEventAt || new Date().toISOString(),
  };
};

export const buildGooseFinalLiveActivity = (notifications: any[] = []) =>
  formatGooseLiveActivityForStorage(extractGooseLiveActivity(notifications));

export const callNativeGoose = async (
  payload: any,
  options: {
    onToolCalls?: (toolCalls: any[]) => void | Promise<void>;
    onActivity?: (activity: any, toolCalls: any[]) => void | Promise<void>;
  } = {},
) => {
  const outputRoute = classifyAskPlusOutputRoute(
    payload.question,
    askPlusRouteOptions(payload),
  );
  const staticCapabilityReply = getStaticAskCapabilityReply({
    question: payload.question,
    mode: 'askPlus',
  });
  if (staticCapabilityReply) {
    return {
      mode: 'askPlus',
      runtimeMode: 'static_capability',
      status: 'FINISHED',
      question: payload.question,
      traceId: `ask-plus:static-capability:${Date.now().toString(36)}`,
      gooseSessionId: payload.gooseSessionId,
      answer: staticCapabilityReply,
      sql: null,
      sqlResult: null,
      chartSchema: null,
      chartType: null,
      toolCalls: [],
      trace: {
        runtimeMode: 'static_capability',
        route: outputRoute,
        toolCallCount: 0,
      },
    };
  }
  const endpoint = nativeGooseEndpoint(payload.runtimeEndpoint);
  const mcpServers = buildNativeMcpServers(payload, outputRoute);
  const toolListCheck = resolveGooseToolListCheckMode(mcpServers);
  const waitProfile = getAcpWaitProfile(payload);
  const cwd = buildAskPlusWorkspaceCwd(payload);
  await ensureAskPlusWorkspace({ endpoint, cwd, payload });
  await prepareGooseDataAttachments({ endpoint, cwd, payload });
  const liveNotifications: any[] = [];
  const emitToolCalls = async () => {
    const toolCalls = extractGooseToolCalls(liveNotifications);
    const activity = extractGooseLiveActivity(liveNotifications);
    if (options.onActivity) await options.onActivity(activity, toolCalls);
    if (options.onToolCalls && toolCalls.length) {
      await options.onToolCalls(toolCalls);
    }
  };
  const result = await callGooseAcpOnce({
    endpoint,
    sessionId: payload.gooseSessionId,
    cwd,
    text: ({ createdSession, sessionSystemPromptApplied }) =>
      sessionSystemPromptApplied
        ? buildNativeTurnPrompt(payload, outputRoute, { createdSession })
        : buildNativePrompt(payload, outputRoute, { createdSession }),
    sessionSystemPrompts: shouldUseGooseSessionSystemPrompt()
      ? [
          {
            key: 'askone-native-runtime-rules-v1',
            mode: 'append',
            text: buildNativeSessionSystemPrompt(payload),
          },
        ]
      : undefined,
    toolListCheck,
    mcpServers,
    onNotification: (message) => {
      liveNotifications.push(message);
      emitToolCalls().catch(() => undefined);
    },
    ...waitProfile,
  });
  const toolCalls = extractGooseToolCalls(result.notifications);
  const liveActivity = buildGooseFinalLiveActivity(result.notifications);
  const structuredOutput = deriveStructuredOutputFromToolCalls(toolCalls, {
    suppressSql: outputRoute.intent === 'artifact',
    suppressChart: outputRoute.intent === 'artifact',
    intentText: `${payload.question}\n${result.text || ''}`,
  });
  const visibleAnswer = sanitizeAskPlusVisibleAnswer(
    result.text || '',
    payload,
    structuredOutput,
  );
  if (
    !hasRenderableAskPlusOutput({
      answer: visibleAnswer,
      sql: structuredOutput.sql,
      sqlResult: structuredOutput.sqlResult,
      chartSchema: structuredOutput.chartSchema,
      chartType: structuredOutput.chartType,
      toolCalls,
    })
  ) {
    const llm = payload.llm || {};
    const emptyOutputError = new Error(
      `${EMPTY_LLM_OUTPUT_USER_MESSAGE} 当前模型 ${llm.model || '未知'} 没有返回可展示文本。`,
    ) as Error & { code?: string; details?: Record<string, any> };
    emptyOutputError.code = 'LLM_EMPTY_RESPONSE';
    emptyOutputError.details = {
      runtimeMode: 'native_goose_acp',
      llmProfile: payload.llmProfile,
      model: llm.model,
      apiBase: llm.apiBase,
      stopReason: result.response?.result?.stopReason,
      notificationCount: result.notifications.length,
      toolCallCount: toolCalls.length,
      gooseSessionId: result.sessionId,
    };
    throw emptyOutputError;
  }
  return {
    mode: 'askPlus',
    runtimeMode: 'native_goose_acp',
    status: 'FINISHED',
    question: payload.question,
    traceId: `goose-acp:${result.sessionId}:${Date.now().toString(36)}`,
    gooseSessionId: result.sessionId,
    answer: visibleAnswer,
    sql: structuredOutput.sql,
    sqlResult: structuredOutput.sqlResult,
    chartSchema: structuredOutput.chartSchema,
    chartType: structuredOutput.chartType,
    toolCalls,
    liveActivity,
    trace: {
      runtimeMode: 'native_goose_acp',
      endpoint,
      mcpServers: mcpServers.map((item) => ({
        name: item.name,
        type: item.type,
        url: item.url,
      })),
      acpResponse: result.response?.result || null,
      notificationCount: result.notifications.length,
      requestedGooseSessionId: result.requestedSessionId || null,
      gooseSessionId: result.sessionId,
      createdSession: result.createdSession,
      loadedSession: result.loadedSession,
      loadError: result.loadError || null,
      sessionSystemPromptApplied: result.sessionSystemPromptApplied || false,
      sessionSystemPromptError: result.sessionSystemPromptError || null,
      toolListCheck,
      toolListCount: result.toolList?.length || 0,
      toolNames: (result.toolList || [])
        .map((tool: any) => String(tool?.name || '').trim())
        .filter(Boolean)
        .slice(0, 80),
      toolListError: result.toolListError || null,
      acpConnectionReused: result.acpConnectionReused,
      acpConnectionPoolEnabled: result.acpConnectionPoolEnabled,
      pptEngine: normalizePptEngine(payload.context?.pptEngine),
      route: outputRoute,
      acpWaitProfile: waitProfile,
      runtimeKey: payload.runtimeKey,
      cwd,
      toolCallCount: toolCalls.length,
    },
  };
};
