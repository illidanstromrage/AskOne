import {
  AskCandidateType,
  AskInput,
  AskResult,
  AskResultStatus,
  AskResultType,
} from '@server/models/adaptor';
import { callGooseAcpOnce } from '@/server/askPlus/gooseAcpClient';
import { extractGooseLiveActivity } from '@/server/askPlus/runtime';
import axios from 'axios';
import { createHash } from 'crypto';
import { getConfig } from '@/apollo/server/config';
import { getInternalBearerToken } from '@/lib/internalAuth';
import * as Errors from '@server/utils/error';
import {
  readProjectMcpRuntimeConfig,
  toPublicAskOneToolName,
} from '@/server/projectMcpRegistry';
import { signMcpContextToken } from '@/server/mcpContextToken';
import { readProjectRuntimeToolPolicy } from '@/server/runtimeTools/registry';
import {
  classifyAskPlusOutputRoute,
  formatAskOneScopeGuardPrompt,
  isAskPlusGeneralCapabilityIntroQuestion,
} from '@/server/askPlus/runtimeCapabilities';
import { sanitizeVisibleAssistantContent } from '@/utils/visibleAssistantContent';
import { getRequestContext } from '@/lib/requestContext';
import { buildAskNativeLiteArtifacts } from '@/server/askNative/liteArtifacts';
import { getStaticAskCapabilityReply } from '@/server/askCapabilityReply';
import {
  DATA_PREVIEW_DEFAULT_LIMIT,
  getDataPreviewIntent,
  hasAggregationSql,
} from '@/utils/askPreviewIntent';
import {
  filterSkillIdsForCapabilityPack,
  filterToolIdsForCapabilityPack,
  listAllowedSkillIdsForCapabilityPack,
  listAllowedToolIdsForCapabilityPack,
} from '@/server/goosePlatform/capabilityPacks';

type AskNativePayload = {
  question: string;
  projectId?: number;
  userId?: string;
  userEmail?: string;
  userRoles?: string[];
  threadId?: number | string;
  histories?: AskInput['histories'];
  configurations?: AskInput['configurations'];
  customInstruction?: string;
  tables?: string[];
  modelContext?: any[];
  projectMcp?: Awaited<ReturnType<typeof readProjectMcpRuntimeConfig>>;
  toolPolicy?: Awaited<ReturnType<typeof readProjectRuntimeToolPolicy>>;
};

export type AskNativeRunResult = {
  askResult: AskResult;
  gooseSessionId?: string;
  toolCalls: any[];
  trace: Record<string, any>;
  artifacts: Record<string, any>;
};

type AskNativeRunOptions = {
  onActivity?: (activity: any, toolCalls: any[]) => void | Promise<void>;
};

const ASK_NATIVE_CAPABILITY_PACK = 'ask_lite';
const ASK_NATIVE_ALLOWED_TOOLS = new Set(
  listAllowedToolIdsForCapabilityPack(ASK_NATIVE_CAPABILITY_PACK),
);

const ASK_NATIVE_SKILLS = listAllowedSkillIdsForCapabilityPack(
  ASK_NATIVE_CAPABILITY_PACK,
);

const readPositiveInteger = (value: any, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

let askNativeActiveRequests = 0;
const askNativeWaitQueue: Array<() => void> = [];

const readAskNativeMaxConcurrentRequests = () =>
  Math.min(
    32,
    readPositiveInteger(process.env.ASK_NATIVE_MAX_CONCURRENT_REQUESTS, 4),
  );

const readAskNativePreviewDefaultLimit = () =>
  Math.min(
    200,
    readPositiveInteger(
      process.env.ASK_NATIVE_PREVIEW_DEFAULT_LIMIT,
      DATA_PREVIEW_DEFAULT_LIMIT,
    ),
  );

const acquireAskNativeSlot = async () => {
  const limit = readAskNativeMaxConcurrentRequests();
  if (askNativeActiveRequests < limit) {
    askNativeActiveRequests += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    askNativeWaitQueue.push(resolve);
  });
};

const releaseAskNativeSlot = () => {
  const next = askNativeWaitQueue.shift();
  if (next) {
    next();
    return;
  }
  askNativeActiveRequests = Math.max(0, askNativeActiveRequests - 1);
};

const runWithAskNativeConcurrencyLimit = async <T>(
  worker: () => Promise<T>,
): Promise<T> => {
  await acquireAskNativeSlot();
  try {
    return await worker();
  } finally {
    releaseAskNativeSlot();
  }
};

const sanitizeRuntimeKeyPart = (value: string | number) =>
  String(value)
    .replace(/[^a-zA-Z0-9_.-]/g, '-')
    .slice(0, 48);

const buildAskNativeGooseSessionId = ({
  projectId,
  userId,
  threadId,
  queryId,
}: {
  projectId?: number | string;
  userId?: number | string;
  threadId?: number | string;
  queryId: string;
}) => {
  const projectPart =
    projectId !== undefined && projectId !== null && projectId !== ''
      ? sanitizeRuntimeKeyPart(projectId)
      : 'unknown';
  const userPart =
    userId !== undefined && userId !== null && userId !== ''
      ? sanitizeRuntimeKeyPart(userId)
      : 'system';
  const scope = `ask-native-project-${projectPart}-user-${userPart}`;
  return threadId
    ? `${scope}-thread-${sanitizeRuntimeKeyPart(threadId)}`
    : `${scope}-query-${sanitizeRuntimeKeyPart(queryId)}`;
};

const readAskNativeProjectLlmProfile = async (projectId?: number) => {
  if (!Number.isFinite(projectId)) return '';
  const value = await readConfigValue('project', String(projectId)).catch(
    () => ({}),
  );
  return String(value.llmProfile || value.llm_profile || '').trim();
};

const resolveAskNativeLlmProfile = async (
  input: AskInput,
  projectId: number,
) => {
  const configuredProfile = String(
    input.configurations?.llmProfile || input.configurations?.llm_profile || '',
  ).trim();
  if (configuredProfile) return configuredProfile;
  return (
    (await readAskNativeProjectLlmProfile(projectId)) || 'default_generation'
  );
};

const startAskNativeRuntime = async ({
  projectId: _projectId,
  llmProfile,
}: {
  projectId: number;
  llmProfile: string;
}) => {
  const endpoint = resolveAskNativeGooseEndpoint();
  return {
    endpoint,
    runtimeKey: 'ask-lite-service',
    containerName: 'ask',
    llmProfile,
  };
};

export const resolveAskNativeGooseEndpoint = () =>
  (
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT ||
    process.env.ASK_SERVICE_ENDPOINT ||
    (process.env.NODE_ENV === 'development'
      ? 'http://127.0.0.1:3110'
      : 'http://ask:3100')
  ).replace(/\/$/, '');

const resolveAskNativeMcpUrl = () =>
  (
    process.env.ASK_NATIVE_MCP_URL ||
    process.env.ASKONE_MCP_SERVER_URL ||
    'http://web:3000/api/mcp/askone'
  ).replace(/\/$/, '');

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

const normalizeAskNativeCustomProviderEngine = (provider: any, model: any) => {
  const value = String(provider || model || '').toLowerCase();
  if (value.includes('anthropic') || value.includes('claude')) {
    return 'anthropic_compatible';
  }
  if (value.includes('ollama')) return 'ollama_compatible';
  if (
    value.includes('openai') ||
    value.includes('minimax') ||
    value.includes('azure') ||
    value.includes('deepseek') ||
    value.includes('qwen') ||
    value.includes('compatible')
  ) {
    return 'openai_compatible';
  }
  return '';
};

const readSecretRefValue = (secretRef: any) => {
  const value = String(secretRef || '').trim();
  const envName = value.startsWith('env://')
    ? value.slice('env://'.length)
    : '';
  if (envName) return process.env[envName] || '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return '';
  if (value) return value;
  return '';
};

const readAskNativeLlmConfig = async (profile: string) => {
  const value = await readConfigValue('llm', profile).catch(() => ({}));
  const rawModel = String(value.model || '');
  const rawProvider = String(value.provider || '');
  const rawApiBase = String(value.apiBase || value.api_base || '');
  const rawSecretRef = String(value.secretRef || '');
  const model =
    rawModel.trim() ||
    process.env.GOOSE_MODEL ||
    process.env.GENERATION_MODEL ||
    'gpt-4.1-mini';
  const provider = rawProvider.trim() || process.env.GOOSE_PROVIDER || 'openai';
  const apiBase =
    rawApiBase.trim() ||
    process.env.OPENAI_BASE_URL ||
    process.env.ANTHROPIC_BASE_URL ||
    '';
  const secretRef =
    rawSecretRef.trim() ||
    process.env.GENERATION_API_KEY_SECRET_REF ||
    (process.env.MINIMAX_API_KEY
      ? 'env://MINIMAX_API_KEY'
      : process.env.OPENAI_API_KEY
        ? 'env://OPENAI_API_KEY'
        : process.env.ANTHROPIC_API_KEY
          ? 'env://ANTHROPIC_API_KEY'
          : '');
  return {
    profile,
    provider,
    rawProvider,
    model,
    rawModel,
    apiBase,
    rawApiBase,
    secretRef,
    rawSecretRef,
    apiKey:
      value.apiKey ||
      value.api_key ||
      readSecretRefValue(secretRef) ||
      process.env.OPENAI_API_KEY ||
      process.env.ANTHROPIC_API_KEY ||
      process.env.MINIMAX_API_KEY ||
      '',
    temperature:
      value.temperature === undefined ? undefined : Number(value.temperature),
    maxTokens:
      value.maxTokens === undefined ? undefined : Number(value.maxTokens),
    engine: normalizeAskNativeCustomProviderEngine(provider, model),
  };
};

const hashText = (value: any, length = 12) =>
  createHash('sha256')
    .update(String(value || ''))
    .digest('hex')
    .slice(0, length);

const stableJson = (value: any) =>
  JSON.stringify(value, Object.keys(value || {}).sort());

const buildAskNativeProviderSlug = (value: any) =>
  String(value || 'default')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'default';

const buildAskNativeProviderId = (displayName: string) =>
  `custom_${displayName.replace(/[^a-z0-9_-]/g, '_')}`;

const buildAskNativeLlmProviderSpec = (
  llm: Awaited<ReturnType<typeof readAskNativeLlmConfig>>,
) => {
  if (!llm.engine || !llm.apiBase || !llm.model || !llm.apiKey) {
    return null;
  }
  const fingerprint = hashText(
    stableJson({
      engine: llm.engine,
      apiBase: llm.apiBase,
      model: llm.model,
      secretRef: llm.secretRef,
      apiKeyHash: hashText(llm.apiKey, 16),
    }),
  );
  const profileSlug = buildAskNativeProviderSlug(llm.profile);
  const displayName = `askone ask ${profileSlug} ${fingerprint}`;
  const providerId = buildAskNativeProviderId(displayName);
  const legacyFingerprint = hashText(
    stableJson({
      engine: llm.engine,
      apiBase: llm.rawApiBase || llm.apiBase,
      model: llm.rawModel?.trim() || llm.model,
      secretRef: llm.rawSecretRef || llm.secretRef,
      apiKeyHash: hashText(llm.apiKey, 16),
    }),
  );
  const legacyDisplayName = `askone ask ${profileSlug} ${legacyFingerprint}`;
  const legacyProviderId = buildAskNativeProviderId(legacyDisplayName);
  const compatibleProviderIds = Array.from(
    new Set([legacyProviderId, providerId].filter(Boolean)),
  );
  return {
    providerId,
    compatibleProviderIds,
    displayName,
    fingerprint,
    payload: {
      engine: llm.engine,
      display_name: displayName,
      api_url: llm.apiBase,
      api_key: llm.apiKey,
      models: [llm.model],
      supports_streaming: true,
      headers: {},
      requires_auth: true,
      preserves_thinking: true,
    },
  };
};

const builtinProviderForAskNativeLlm = (
  llm: Awaited<ReturnType<typeof readAskNativeLlmConfig>>,
) => {
  if (llm.engine === 'anthropic_compatible') return 'anthropic';
  if (llm.engine === 'ollama_compatible') return 'ollama';
  return 'openai';
};

const existingAskNativeProviderEnsureCache = (globalThis as any)
  .__askNativeProviderEnsureCache;
const askNativeProviderEnsureCache =
  existingAskNativeProviderEnsureCache instanceof Map
    ? (existingAskNativeProviderEnsureCache as Map<string, string>)
    : new Map<string, string>();
(globalThis as any).__askNativeProviderEnsureCache =
  askNativeProviderEnsureCache;

const askNativeProviderEnsureLocks =
  ((globalThis as any).__askNativeProviderEnsureLocks as Map<
    string,
    Promise<string>
  >) || new Map<string, Promise<string>>();
(globalThis as any).__askNativeProviderEnsureLocks =
  askNativeProviderEnsureLocks;

const readHttpStatus = (error: any) =>
  Number(error?.response?.status || error?.status || 0);

const isHttpNotFound = (error: any) => readHttpStatus(error) === 404;

const isGooseCustomProviderHttpUnavailable = (error: any) => {
  const status = readHttpStatus(error);
  if (status === 404 || status === 405 || status === 501) return true;
  return /Method not found|Unknown method|not implemented|Cannot (GET|POST|PUT)|Not Found/i.test(
    error?.message || String(error || ''),
  );
};

const customProviderTimeoutMs = () =>
  Number(process.env.ASK_NATIVE_PROVIDER_SYNC_TIMEOUT_MS || 30000);

const customProviderUrl = (endpoint: string, providerId?: string) => {
  const base = `${endpoint.replace(/\/$/, '')}/config/custom-providers`;
  return providerId ? `${base}/${encodeURIComponent(providerId)}` : base;
};

const parseGooseCustomProviderName = (
  response: any,
  fallbackProviderId: string,
) =>
  String(
    response?.data?.provider_name ||
      response?.data?.providerName ||
      response?.provider_name ||
      response?.providerName ||
      fallbackProviderId,
  ).trim() || fallbackProviderId;

const ensureAskNativeLlmProvider = async ({
  endpoint,
  llm,
}: {
  endpoint: string;
  llm: Awaited<ReturnType<typeof readAskNativeLlmConfig>>;
}) => {
  const spec = buildAskNativeLlmProviderSpec(llm);
  if (!spec) return '';
  const cacheKey = `${endpoint}|${spec.providerId}|${spec.fingerprint}`;
  if (askNativeProviderEnsureCache.has(cacheKey)) {
    return askNativeProviderEnsureCache.get(cacheKey) || '';
  }
  const existing = askNativeProviderEnsureLocks.get(cacheKey);
  if (existing) return existing;
  const work = (async () => {
    try {
      await axios.get(customProviderUrl(endpoint, spec.providerId), {
        timeout: customProviderTimeoutMs(),
      });
      await axios.put(
        customProviderUrl(endpoint, spec.providerId),
        spec.payload,
        {
          timeout: customProviderTimeoutMs(),
        },
      );
      askNativeProviderEnsureCache.set(cacheKey, spec.providerId);
      return spec.providerId;
    } catch (error: any) {
      if (!isHttpNotFound(error)) {
        throw error;
      }
      let createdProviderId = spec.providerId;
      try {
        const response = await axios.post(
          customProviderUrl(endpoint),
          spec.payload,
          {
            timeout: customProviderTimeoutMs(),
          },
        );
        createdProviderId = parseGooseCustomProviderName(
          response,
          spec.providerId,
        );
      } catch (createError: any) {
        if (isGooseCustomProviderHttpUnavailable(createError)) {
          const fallbackProviderId =
            spec.compatibleProviderIds.find((id) => id !== spec.providerId) ||
            spec.providerId;
          askNativeProviderEnsureCache.set(cacheKey, fallbackProviderId);
          return fallbackProviderId;
        }
        throw createError;
      }
      askNativeProviderEnsureCache.set(cacheKey, createdProviderId);
      return createdProviderId;
    }
  })().finally(() => {
    askNativeProviderEnsureLocks.delete(cacheKey);
  });
  askNativeProviderEnsureLocks.set(cacheKey, work);
  return work;
};

const buildAskNativeRecipeDeeplink = ({
  provider,
  model,
  temperature,
}: {
  provider: string;
  model: string;
  temperature?: number;
}) => {
  const recipe = {
    version: '1.0.0',
    title: 'AskOne Ask Runtime',
    description: 'AskOne server-side Ask runtime provider selection.',
    instructions:
      'Use the AskOne session instructions and project-scoped tools supplied by the client.',
    settings: {
      goose_provider: provider,
      goose_model: model,
      ...(Number.isFinite(temperature) ? { temperature } : {}),
    },
  };
  return Buffer.from(JSON.stringify(recipe)).toString('base64url');
};

const buildAskNativeWorkspaceCwd = (_queryId: string) => '/workspace';

const compactText = (value: any, maxLength = 1200) =>
  String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);

const sanitizeAnswer = (value: any) =>
  sanitizeVisibleAssistantContent(String(value || '').trim()).trim();

const normalizeAcpKind = (value: any) =>
  String(value || '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase();

const readValue = (...values: any[]) => {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
};

const readToolId = (...values: any[]) => {
  const value = readValue(...values);
  if (value === undefined) return '';
  if (typeof value === 'object') {
    return readToolId(value.id, value.toolCallId, value.tool_call_id);
  }
  return String(value);
};

const readTimestamp = (...values: any[]) => {
  const value = readValue(
    ...values.flatMap((item) => [
      item?._askoneReceivedAt,
      item?.timestamp,
      item?.createdAt,
      item?.created_at,
      item?.startedAt,
      item?.started_at,
      item?.finishedAt,
      item?.finished_at,
      item?.updatedAt,
      item?.updated_at,
    ]),
  );
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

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

const collectText = (value: any, depth = 0): string[] => {
  if (!value || depth > 6) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectText(item, depth + 1));
  }
  if (typeof value !== 'object') return [];
  return [
    ...(typeof value.text === 'string' ? [value.text] : []),
    ...collectText(value.content, depth + 1),
    ...collectText(value.contents, depth + 1),
    ...collectText(value.structuredContent, depth + 1),
    ...collectText(value.structured_content, depth + 1),
    ...collectText(value.value, depth + 1),
  ];
};

const normalizeToolResultPayload = (value: any): any => {
  const parsed = parseMaybeJson(value);
  if (parsed && typeof parsed === 'object') {
    const structured = readValue(
      parsed.structuredContent,
      parsed.structured_content,
    );
    if (structured !== undefined) return normalizeToolResultPayload(structured);
    if (
      Object.prototype.hasOwnProperty.call(parsed, 'ok') ||
      Object.prototype.hasOwnProperty.call(parsed, 'data') ||
      Object.prototype.hasOwnProperty.call(parsed, 'error')
    ) {
      return {
        ok: parsed.ok !== false && !parsed.error,
        data: parsed.data,
        error: parsed.error,
      };
    }
    const contentText = collectText(parsed.content).join('\n').trim();
    if (contentText) return normalizeToolResultPayload(contentText);
    return { ok: true, data: parsed };
  }
  if (typeof parsed === 'string' && parsed.trim()) {
    return { ok: true, data: { text: parsed } };
  }
  return undefined;
};

const readToolIdentity = (...values: any[]) => {
  for (const value of values) {
    const meta = value?._meta || value?.meta || value?.metadata || {};
    const goose = meta?.goose || {};
    const toolCall = goose.toolCall || goose.tool_call || {};
    const name = readValue(
      toolCall.toolName,
      toolCall.tool_name,
      value?.toolName,
      value?.tool_name,
      value?.name,
      value?.title,
      value?.kind,
    );
    const extensionName = readValue(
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

export const extractAskNativeToolCalls = (notifications: any[] = []) => {
  const byId = new Map<string, any>();
  const order: string[] = [];
  const ensure = (id: string) => {
    const key = id || `tool-${order.length + 1}`;
    if (!byId.has(key)) {
      byId.set(key, {
        id: key,
        toolId: key,
        name: 'unknown',
        providerId: 'goose-acp',
        arguments: {},
        result: undefined,
        startedAt: '',
        finishedAt: '',
      });
      order.push(key);
    }
    return byId.get(key);
  };

  notifications.forEach((message) => {
    const update = message?.params?.update || message?.update || {};
    const kind = normalizeAcpKind(update.sessionUpdate || update.type);
    const toolCall =
      update.toolCall ||
      update.tool_call ||
      (kind === 'tool_call' ? update : undefined);
    const toolCallUpdate =
      update.toolCallUpdate ||
      update.tool_call_update ||
      (kind === 'tool_call_update' ? update : undefined);

    if (toolCall) {
      const current = ensure(
        readToolId(toolCall.id, toolCall.toolCallId, toolCall.tool_call_id),
      );
      const identity = readToolIdentity(toolCall);
      const rawInput = readValue(toolCall.rawInput, toolCall.raw_input);
      current.name = identity.name || current.name;
      current.extensionName = identity.extensionName || current.extensionName;
      current.arguments =
        rawInput && typeof rawInput === 'object'
          ? rawInput
          : current.arguments || {};
      current.startedAt = current.startedAt || readTimestamp(toolCall, update);
      current.status = normalizeAcpKind(readValue(toolCall.status, 'running'));
      return;
    }

    if (toolCallUpdate) {
      const fields = toolCallUpdate.fields || toolCallUpdate;
      const current = ensure(
        readToolId(
          toolCallUpdate.id,
          toolCallUpdate.toolCallId,
          toolCallUpdate.tool_call_id,
        ),
      );
      const identity = readToolIdentity(toolCallUpdate, fields);
      current.name = identity.name || current.name;
      current.extensionName = identity.extensionName || current.extensionName;
      current.status = normalizeAcpKind(
        readValue(fields.status, current.status),
      );
      const rawOutput = readValue(
        fields.rawOutput,
        fields.raw_output,
        fields.structuredContent,
        fields.structured_content,
      );
      const result =
        rawOutput !== undefined
          ? normalizeToolResultPayload(rawOutput)
          : fields.content
            ? normalizeToolResultPayload({ content: fields.content })
            : undefined;
      if (result) current.result = result;
      if (
        ['completed', 'failed', 'cancelled', 'canceled', 'stopped'].includes(
          current.status,
        )
      ) {
        current.finishedAt = readTimestamp(fields, toolCallUpdate, update);
        if (!current.result) {
          current.result = {
            ok: !['failed', 'cancelled', 'canceled', 'stopped'].includes(
              current.status,
            ),
            data: {},
          };
        }
      }
    }
  });

  return order
    .map((id) => byId.get(id))
    .filter((toolCall) => toolCall?.name !== 'unknown' || toolCall?.result);
};

const summarizeHistories = (histories: AskInput['histories'] = []) => {
  const items = Array.isArray(histories) ? histories : [];
  return items
    .slice(-8)
    .map((item: any) => ({
      question: compactText(item.question, 600),
      sql: compactText(item.sql, 1200),
      answer: compactText(item.answerDetail?.content, 800),
    }))
    .filter((item) => item.question || item.sql || item.answer);
};

const looksLikeClarification = (value: any) =>
  /请问|哪个|哪张|哪一个|想查看|想查询|补充|确认|选择|需要.*表|需要.*字段|需要.*口径/i.test(
    String(value || ''),
  );

const buildAskNativeConversationMemory = (
  histories: AskInput['histories'] = [],
) => {
  const recentMessages = summarizeHistories(histories).flatMap((item) => {
    const messages = [];
    if (item.question) {
      messages.push({
        role: 'user',
        content: item.question,
      });
    }
    if (item.answer || item.sql) {
      messages.push({
        role: 'assistant',
        content: item.answer || item.sql,
        answer: item.answer,
        sql: item.sql,
        status: 'FINISHED',
      });
    }
    return messages;
  });
  const confirmedFacts = recentMessages
    .filter((item: any) => item.role === 'assistant')
    .flatMap((item: any) => {
      const facts = [];
      if (item.sql) facts.push(`上一轮已生成 SQL：${item.sql}`);
      if (item.answer) facts.push(`上一轮回答：${item.answer}`);
      return facts;
    })
    .slice(-8);
  const unresolvedClarifications = recentMessages
    .filter(
      (item: any) =>
        item.role === 'assistant' && looksLikeClarification(item.content),
    )
    .map((item: any) => item.content)
    .slice(-3);
  return {
    recentMessages: recentMessages.slice(-16),
    confirmedFacts,
    unresolvedClarifications,
  };
};

const formatAskNativeSeedContext = (payload: AskNativePayload) => {
  const memory = buildAskNativeConversationMemory(payload.histories);
  const recentMessages = memory.recentMessages.slice(-10).map((item: any) => ({
    role: item.role,
    content: compactText(item.content || item.answer, 1000),
    status: item.status,
    sql: item.sql ? compactText(item.sql, 1800) : undefined,
  }));
  const confirmedFacts = memory.confirmedFacts
    .map((item: any) => compactText(item, 1000))
    .slice(-8);
  const unresolvedClarifications = memory.unresolvedClarifications
    .map((item: any) => compactText(item, 800))
    .slice(-3);
  if (
    !recentMessages.length &&
    !confirmedFacts.length &&
    !unresolvedClarifications.length
  ) {
    return '';
  }
  return [
    'Ask+ 同源历史会话种子上下文：',
    '这是从普通 Ask 历史恢复出的连续性材料，用法与 Ask+ conversation memory 一致，只用于理解用户意图和省略表达；schema、字段、SQL 和数据结果必须重新通过 AskOne MCP 校验。',
    '如果上一轮 assistant 在追问“哪张表/哪个模型/哪些字段/什么口径”，而本轮用户只回复表名、模型名、字段名、代词或“这个/就它/这个吧”，必须把本轮理解为对上一轮澄清问题的回答，并继续完成上一轮任务，不要重新介绍该表或重复追问。',
    '如果上一轮 assistant 已确认或选定某个表、模型、指标、对象或口径，而本轮用户只说“查一下/看一下/查数据/看看数据/开始吧/就这样”等短执行语，必须沿用上一轮已确认对象继续执行默认数据预览或相应查询，不要退回数据目录介绍。',
    JSON.stringify(
      {
        recentMessages,
        confirmedFacts,
        unresolvedClarifications,
      },
      null,
      2,
    ).slice(0, 12000),
  ].join('\n');
};

export const buildAskNativeMcpServers = (
  payload: AskNativePayload,
  gooseSessionId = '',
) => {
  const projectId = Number(payload.projectId);
  if (!Number.isFinite(projectId)) return [];

  const projectMcp = payload.projectMcp;
  const askOneToolNames = filterToolIdsForCapabilityPack(
    Array.isArray(projectMcp?.askOneToolNames)
      ? projectMcp.askOneToolNames
      : Array.from(ASK_NATIVE_ALLOWED_TOOLS),
    ASK_NATIVE_CAPABILITY_PACK,
  );
  const askOneToolQuery = askOneToolNames
    .map((tool) => toPublicAskOneToolName(tool))
    .filter(Boolean)
    .join(',');
  const enabledServers = Array.isArray(projectMcp?.enabledServers)
    ? projectMcp.enabledServers
    : [];
  const askOneServerKeys = enabledServers
    .filter((server: any) =>
      (server.toolNames || []).some((tool: string) =>
        askOneToolNames.includes(tool),
      ),
    )
    .map((server: any) => server.key)
    .filter(Boolean);
  const mcpUrl = resolveAskNativeMcpUrl();
  const askOneParams = new URLSearchParams({ projectId: String(projectId) });
  if (askOneToolQuery) askOneParams.set('tools', askOneToolQuery);
  const requestContext = getRequestContext();
  const userId = payload.userId || requestContext.userId || '';
  const userEmail = payload.userEmail || requestContext.email || '';
  const userRoles = Array.isArray(payload.userRoles)
    ? payload.userRoles
    : Array.isArray(requestContext.roles)
      ? requestContext.roles
      : [];
  if (userId) askOneParams.set('userId', userId);
  if (userEmail) askOneParams.set('userEmail', userEmail);
  if (userRoles.length) {
    askOneParams.set('roles', userRoles.join(','));
  }

  const token = getInternalBearerToken();
  const askOneContextToken = signMcpContextToken({
    projectId,
    sessionId: gooseSessionId,
    userId: userId ? String(userId) : undefined,
    userEmail: userEmail ? String(userEmail) : undefined,
    userRoles,
    allowedServerKeys: askOneServerKeys.length ? askOneServerKeys : ['askone'],
    allowedTools: askOneToolNames,
    ttlMs: Number(
      process.env.ASK_NATIVE_MCP_CONTEXT_TOKEN_TTL_MS ||
        process.env.ASK_PLUS_MCP_CONTEXT_TOKEN_TTL_MS ||
        10 * 60 * 1000,
    ),
  });
  const askOneServer = askOneToolNames.length
    ? [
        {
          type: 'http',
          name: 'askone',
          url: `${mcpUrl}${mcpUrl.includes('?') ? '&' : '?'}${askOneParams.toString()}`,
          headers: [
            ...(token
              ? [{ name: 'Authorization', value: `Bearer ${token}` }]
              : []),
            { name: 'x-askdata-project-id', value: String(projectId) },
            { name: 'x-askdata-session-id', value: gooseSessionId },
            {
              name: 'x-askdata-enabled-tools',
              value: askOneToolNames.join(','),
            },
            {
              name: 'x-askdata-context-token',
              value: askOneContextToken,
            },
            {
              name: 'x-askdata-mcp-servers',
              value: askOneServerKeys.join(','),
            },
            ...(userId
              ? [
                  {
                    name: 'x-askdata-user-id',
                    value: String(userId),
                  },
                ]
              : []),
            ...(userEmail
              ? [
                  {
                    name: 'x-askdata-user-email',
                    value: String(userEmail),
                  },
                ]
              : []),
            ...(userRoles.length
              ? [
                  {
                    name: 'x-askdata-user-roles',
                    value: userRoles.join(','),
                  },
                ]
              : []),
          ],
        },
      ]
    : [];

  return askOneServer;
};

const formatAskNativeProjectMcpPrompt = (payload: AskNativePayload) => {
  const enabledServers = Array.isArray(payload.projectMcp?.enabledServers)
    ? payload.projectMcp.enabledServers
    : [];
  const enabledSkills = filterSkillIdsForCapabilityPack(
    Array.isArray(payload.projectMcp?.enabledSkills)
      ? payload.projectMcp.enabledSkills
      : [],
    ASK_NATIVE_CAPABILITY_PACK,
  );
  const serverSummary = enabledServers
    .map((server: any) => {
      const tools = (server.toolNames || [])
        .filter((tool: string) => ASK_NATIVE_ALLOWED_TOOLS.has(tool))
        .join(', ');
      const skills = (server.skillNames || [])
        .filter((skill: string) => ASK_NATIVE_SKILLS.includes(skill))
        .join(', ');
      if (!tools && !skills) return '';
      return `${server.name || server.key}${tools ? `：工具 ${tools}` : ''}${
        skills ? `：Skill ${skills}` : ''
      }`;
    })
    .filter(Boolean);
  return [
    'Ask 主链路 MCP/Skill 边界：',
    serverSummary.length
      ? serverSummary.join('；')
      : '当前只允许项目问数相关工具：metadata、business_terms、sql_examples、query。',
    enabledSkills.length
      ? `本轮只把这些 AskOne Skill 当作规则语义参考，不要调用 Goose load_skill：${enabledSkills.join('，')}。`
      : '',
    '普通 Ask 不支持附件、本地文件处理、Python、PPT、Word、Excel、图片生成、shell、工作目录读写或产物下载；即使这些工具在其他链路存在，本轮也视为不可用。',
  ]
    .filter(Boolean)
    .join('\n');
};

const formatAskNativeDemandMaturityPrompt = (route: { intent?: string }) =>
  [
    '普通 Ask 需求成熟度与执行闸门：',
    '先判断本轮需求是否已经成熟，再决定是否调用工具。目标是精准理解用户的数据问题，而不是懂一点就开干。',
    '开放探索或能力确认：如果用户是在问“能不能/是否可以/适不适合/有什么可做/可以画什么/能做什么分析”等可能性、适配性或能力问题，只做短回答；最多给 3 个候选方向，并用 1 个确认问题收束下一步。不要调用 metadata、query、business_terms 或 sql_examples，不要加载 Goose skill，不要查项目数据。',
    '简单事实核查：如果用户只问条数、是否存在、最大/最小/最新、字段是否有值等单点事实，只做最小必要核查；需要 schema 时最多一次 metadata，再用一条小 SQL 验证。答案只给结论、口径和 SQL，不要扩展成深度分析。',
    '数据资产盘点：如果用户问“我有哪些数据/有哪些表/有哪些指标/可以问什么指标/财务指标”等当前项目数据目录问题，必须使用当前项目 metadata、业务术语或 SQL 示例来回答；只列真实存在的模型、字段、指标口径和可问方向。不要用行业常识泛泛列能力；没有在当前项目中验证到的指标不要说“支持”。',
    '数据结果包：成熟的数据查询任务应交付简短结论、SQL 和结构化查询结果；用户明确说“结果卡片、报表卡片、带卡片、图表、可视化”时，优先让结果包包含可渲染的基础结果卡片。不要把查询结果用 Markdown 表格直接列在正文，让结果组件承载表格、SQL 和结果卡片。',
    '结果改写：如果用户基于上一轮结果或“上面这个表格”要求加列、去列、补充名称/标签、筛选、排序或换展示字段，默认保持上一轮明细粒度、过滤条件、排序和 LIMIT，只做必要字段增删或关联补齐；除非用户明确要求汇总、统计、分组、占比、排名或趋势，不要把明细表改成 GROUP BY 聚合。',
    '高级能力边界：如果需求需要代码执行、Python 计算、附件/文件产物、PPT/Word/Excel、机器学习、统计建模或复杂统计检验，不要承诺执行；短答说明普通 Ask 范围有限，并引导用户切换到深度分析。',
    '明确执行任务：只有当用户给出明确动作和输出形态，例如“查询前 10 条”“统计每个行业数量”“画基础趋势图”，才进入对应数据链路。若缺少会改变结果的指标、维度、时间范围、对象或输出格式，先问一个关键问题。',
    route.intent === 'capability'
      ? '本轮路由为 capability：优先短答和追问，除非用户明确补充执行指令，否则停在确认阶段；不要查询项目元数据。'
      : '',
  ]
    .filter(Boolean)
    .join('\n');

export const buildAskNativeSessionSystemPrompt = (
  payload: AskNativePayload,
) => {
  const previewDefaultLimit = readAskNativePreviewDefaultLimit();
  return [
    '你是 AskOne 普通问数 Ask 的服务版数据助手。',
    '你的目标是把用户问题转换成可验证、可执行、只读的 SQL 候选，或在需求尚未成熟时给出简短澄清。你的能力范围比 Ask+ 更轻，只处理项目数据问数、SQL、结果解释和基础图表建议。',
    'Ask Lite 内置 skill 流程：意图路由、元数据对齐、SQL 只读核验、结果摘要。它是普通 Ask 自身的轻量规则流程，不调用 Goose load_skill，不使用 Ask+ 产物链路，也不暗示 Python、附件、PPT、Word、Excel、shell 或本地文件能力。',
    '项目、用户、会话隔离：只使用当前 projectId、当前用户和当前会话传入的上下文；不要复用、猜测或引用其他项目、其他用户、其他会话的历史、MCP、Skill、权限或数据。',
    formatAskOneScopeGuardPrompt(),
    '你可以使用当前项目启用的问数 MCP，但只限 metadata、business_terms、sql_examples、query 这类问数能力。',
    '不要调用 Goose load_skill、load、delegate 或 summon；本链路不依赖 Goose 本地 skill。',
    '严禁使用或暗示附件、本地文件、Python、PPT、Word、Excel、图片、shell、工作目录或产物生成能力。',
    '高级能力边界：如果用户的问题需要代码执行、Python 计算、附件/文件产物、PPT/Word/Excel、机器学习、统计建模或复杂统计检验，必须引导用户切换到深度分析；不要在普通 Ask 中继续执行。',
    '工具闸门：能力确认、开放探索、是否可以、适合做什么、可以画什么图这类问题不要调用工具，只回答 2-3 个方向并问 1 个确认问题。',
    '开放探索回答必须短：最多 3 条建议，每条不超过 25 个汉字；不要展开解释、不要列无关表、不要直接生成 SQL。',
    '明确的数据问题先用 metadata/biz terms/sql examples 进行语义对齐，再用最小必要 query 验证 SQL。不要查询 system catalog。',
    '数据资产盘点问题，例如“我有哪些数据/有哪些表/有哪些指标/财务指标/可以问什么指标”，必须先用当前项目 metadata、业务术语或 SQL 示例核对真实模型和字段，再回答当前项目实际有什么。不要用行业常识泛泛列方向；目录类问题通常不需要 query，除非用户要求样例、条数、最新日期或具体数值。',
    '数据问题如果已经明确表、指标或筛选条件，必须优先调用 askdata.query 做只读验证；数据目录问题例外，不要为了凑 SQL 编造查询。非目录类数据请求如果模型通道无法触发工具调用，最终回答也必须只给 1 个 SQL 代码块和一句口径，不要空答。',
    'SQL 纪律：只写 SELECT/WITH；FROM/JOIN/字段只能使用 metadata 或工具结果已确认的模型、表引用和字段；不要猜 stock_code、customer_name、date 等业务同义字段。',
    '简单事实 SQL 模板：条数用 COUNT(*)；最新/最早用 MAX/MIN；是否存在用 EXISTS 或 LIMIT 1；每组最新值用 ROW_NUMBER() 分组取第一条。',
    '多指标/多计数结果契约：如果用户一次要求多个条数、多个校验项或多个指标，优先用一条 SQL 返回一张结果表（例如 UNION ALL 的 metric/value 行，或一个 SELECT 中多个子查询列）；不要连续执行多条独立 SELECT COUNT(*)，避免前面结果被最后一条覆盖。',
    `表数据预览规则：用户说“查看/看看/预览/这个数据/这个表/前 N 条/明细/记录”时，默认生成明细查询并加 LIMIT（未指定 N 时默认 ${previewDefaultLimit}）；不要改成 COUNT、MIN/MAX、时间范围摘要或全量统计，除非用户明确询问总数、最早、最晚或覆盖范围。`,
    '复杂或含糊问题先收敛：缺少实体、时间、指标、维度、输出口径且会改变结果时，只问一个关键问题，不要硬查。',
    '简单事实查询只做最小核查：条数、最大最小、最新日期、是否存在、有无数据等，不要扩展成深度分析。',
    '最终可见回答使用简体中文，短而准；不要输出 Thought、Action、Observation、Final Answer，也不要暴露 Goose、ACP、MCP、tool、traceId、容器路径等内部实现词。',
    '如果已经执行 query，最终回答要给出结论、口径和 SQL；不要长篇铺陈。',
    formatAskNativeProjectMcpPrompt(payload),
  ].join('\n');
};

export const buildAskNativeTurnPrompt = (payload: AskNativePayload) => {
  const route = classifyAskPlusOutputRoute(payload.question);
  const previewDefaultLimit = readAskNativePreviewDefaultLimit();
  const generalCapabilityIntro =
    route.intent === 'capability' &&
    isAskPlusGeneralCapabilityIntroQuestion(payload.question);
  const narrowedContext = {
    selectedTables: payload.tables || [],
    modelContext: Array.isArray(payload.modelContext)
      ? payload.modelContext.slice(0, 12)
      : [],
  };
  const seedContext = formatAskNativeSeedContext(payload);
  return [
    `本轮普通 Ask 路由：${route.intent}（${route.reason}）。`,
    route.intent === 'capability'
      ? generalCapabilityIntro
        ? '通用能力入口：这是问候、自我介绍或询问整体能力的“能做什么”类问题；直接给一个通用、自然、简短的 Lite 能力介绍，不要绑定当前项目名，不要调用任何工具，不要查数据，不要把问候回答成项目数据目录。回答最多 2 句话，不要编号清单、Markdown 大标题、字段目录、内部链路名、工具名或“普通 Ask/Ask+”产品分流术语；只说查数据、生成 SQL、解释结果和基础图表建议，最后邀请用户描述业务场景、数据对象、指标或时间范围，不要只问表名或指标。'
        : '本轮是能力/可行性/开放探索：不要调用任何工具，不要查数据。回答最多 3 个短选项，最后只问 1 个确认问题；总长度尽量控制在 120 个汉字内。'
      : '',
    route.intent === 'artifact'
      ? '用户表达里可能提到图表或产物，但普通 Ask 当前不生成文件或图片。若只是问能不能画图，短答并让用户选择图表类型；若明确要求可视化，给出可用于后续图表的 SQL 候选，不要生成本地文件。'
      : '',
    route.intent === 'data'
      ? `本轮是数据问数：先元数据对齐，再执行最小验证查询，最终产出可执行 SQL 候选。若用户是在看某张表/模型“这个数据、这个表、表数据、前 N 条、明细、记录”，必须按明细预览处理，默认 LIMIT ${previewDefaultLimit}；不要替换成 row count、min/max 时间范围或摘要统计。若用户是在上一轮结果或上方表格基础上要求加列、去列、补充名称/标签、筛选、排序或换展示字段，默认保持上一轮明细粒度、过滤条件、排序和 LIMIT，只改必要字段或关联补齐；除非用户明确要求汇总、统计、分组、占比、排名或趋势，不要改成 GROUP BY 聚合。若这是“有哪些数据/有哪些指标/财务指标”这类数据目录问题，先按当前 metadata 归纳真实模型和字段，通常不要执行 query，也不要输出泛行业能力清单；如果元数据不可用，说明缺少项目数据目录，不要编造字段或 SQL。非目录类数据请求如果无法调用工具，仍必须输出一个 SQL 代码块，不要只解释。`
      : '',
    formatAskNativeDemandMaturityPrompt(route),
    payload.customInstruction
      ? `项目自定义要求：${payload.customInstruction}`
      : '',
    generalCapabilityIntro
      ? ''
      : '普通 Ask 上下文种子，只作理解线索，schema 和数据事实必须重新用当前工具验证：',
    generalCapabilityIntro
      ? ''
      : JSON.stringify(narrowedContext, null, 2).slice(0, 12000),
    generalCapabilityIntro ? '' : seedContext,
    `当前问题：${payload.question}`,
    seedContext
      ? '如果这是跟进问题，请优先按历史会话种子补全省略意图；但最终 SQL、字段和数据必须由本轮 MCP 工具重新校验。'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
};

const readSuccessfulQueryCalls = (toolCalls: any[] = []) =>
  [...toolCalls].reverse().filter((toolCall) => {
    const name = String(toolCall?.name || '');
    return (
      ['askdata.query', 'query', 'askone__query'].includes(name) &&
      toolCall?.result?.ok !== false &&
      toolCall?.result?.data
    );
  });

export const extractAskNativeSqlFromToolCalls = (toolCalls: any[] = []) => {
  const queryCall = readSuccessfulQueryCalls(toolCalls)[0];
  if (!queryCall) return '';
  const data = queryCall.result?.data || {};
  return String(
    data.executedSql || data.originalSql || queryCall.arguments?.sql || '',
  ).trim();
};

const buildAskNativeFallbackQueryError = (error: any) => ({
  message: error?.message || String(error || 'Fallback query failed'),
  code: error?.code,
  statusCode: error?.statusCode,
});

const normalizeSqlForCompare = (sql: string) =>
  String(sql || '')
    .replace(/\s+/g, ' ')
    .replace(/;\s*$/, '')
    .trim()
    .toLowerCase();

const maybeExecuteAskNativeFallbackQuery = async ({
  routeIntent,
  sql,
  projectId,
  userContext,
  toolCalls,
}: {
  routeIntent?: string;
  sql?: string;
  projectId: number;
  userContext: {
    userId?: string;
    email?: string;
    roles?: string[];
  };
  toolCalls: any[];
}) => {
  if (routeIntent !== 'data') {
    return { toolCalls, trace: { attempted: false, reason: 'non-data-route' } };
  }
  if (!sql || !/^\s*(select|with)\b/i.test(sql)) {
    return { toolCalls, trace: { attempted: false, reason: 'no-select-sql' } };
  }
  const successfulQuerySql = extractAskNativeSqlFromToolCalls(toolCalls);
  if (
    successfulQuerySql &&
    normalizeSqlForCompare(successfulQuerySql) === normalizeSqlForCompare(sql)
  ) {
    return {
      toolCalls,
      trace: { attempted: false, reason: 'query-tool-already-succeeded' },
    };
  }

  const startedAt = new Date().toISOString();
  try {
    const { callAskDataTool } = await import(
      '@/pages/api/internal/mcp/tools/call'
    );
    const data = await callAskDataTool({
      tool: 'askdata.query',
      args: { sql, limit: 50 },
      projectId,
      userContext,
    });
    const finishedAt = new Date().toISOString();
    return {
      toolCalls: [
        ...toolCalls,
        {
          id: 'ask-native-fallback-query',
          toolId: 'ask-native-fallback-query',
          name: 'askdata.query',
          providerId: 'ask-native-fallback',
          arguments: { sql, limit: 50 },
          result: { ok: true, data },
          startedAt,
          finishedAt,
          status: 'completed',
        },
      ],
      trace: { attempted: true, succeeded: true },
    };
  } catch (error: any) {
    const finishedAt = new Date().toISOString();
    const normalizedError = buildAskNativeFallbackQueryError(error);
    return {
      toolCalls: [
        ...toolCalls,
        {
          id: 'ask-native-fallback-query',
          toolId: 'ask-native-fallback-query',
          name: 'askdata.query',
          providerId: 'ask-native-fallback',
          arguments: { sql, limit: 50 },
          result: { ok: false, error: normalizedError },
          startedAt,
          finishedAt,
          status: 'failed',
        },
      ],
      trace: {
        attempted: true,
        succeeded: false,
        error: normalizedError,
      },
    };
  }
};

export const extractAskNativeSqlFromText = (text: string) => {
  const codeBlock = text.match(/```(?:sql)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const inlineSql =
    codeBlock || text.match(/\b(?:with|select)\b[\s\S]*?(?:;|$)/i)?.[0]?.trim();
  if (!inlineSql) return '';
  const sql = inlineSql
    .replace(/^\s*sql\s*/i, '')
    .replace(/;\s*$/, '')
    .trim();
  return /^(?:select|with)\b/i.test(sql) ? `${sql};` : '';
};

const extractQuestionTableIdentifier = (question: string) => {
  const text = String(question || '');
  const quoted = text.match(
    /[`"“”']([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*){0,3})['"“”`]/,
  );
  if (quoted?.[1]) return quoted[1];
  const candidates = text.match(/\b[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*){0,3}\b/g);
  const identifier = (candidates || []).find(
    (candidate) => candidate.includes('.') || candidate.includes('_'),
  );
  return identifier || '';
};

const normalizeIdentifier = (value: any) =>
  String(value || '')
    .trim()
    .toLowerCase();

const resolveAskNativeTableIdentifier = (
  question: string,
  tables: string[] = [],
) => {
  const explicitTable = extractQuestionTableIdentifier(question);
  if (explicitTable) return explicitTable;
  const normalizedQuestion = normalizeIdentifier(question);
  return (
    tables.find((table) => {
      const normalizedTable = normalizeIdentifier(table);
      return normalizedTable && normalizedQuestion.includes(normalizedTable);
    }) ||
    tables[0] ||
    ''
  );
};

const hasTrailingSqlLimit = (sql: string) =>
  /\blimit\s+\d+(?:\s+offset\s+\d+)?\s*;?\s*$/i.test(String(sql || ''));

const appendSqlLimit = (sql: string, limit: number) =>
  `${String(sql || '')
    .trim()
    .replace(/;\s*$/, '')} LIMIT ${limit};`;

export const buildAskNativePreviewSql = ({
  question,
  sql,
  tables = [],
  defaultLimit,
}: {
  question: string;
  sql?: string;
  tables?: string[];
  defaultLimit?: number;
}) => {
  const intent = getDataPreviewIntent({ question, sql, defaultLimit });
  if (!intent.isPreview) return '';
  const limit = intent.limit;
  const currentSql = String(sql || '').trim();
  if (currentSql && !hasAggregationSql(currentSql)) {
    return hasTrailingSqlLimit(currentSql)
      ? currentSql
      : appendSqlLimit(currentSql, limit);
  }
  const table = resolveAskNativeTableIdentifier(question, tables);
  return table ? `SELECT * FROM ${table} LIMIT ${limit};` : '';
};

export const buildAskNativeSimpleFactSql = (
  question: string,
  tables: string[] = [],
) => {
  const table = resolveAskNativeTableIdentifier(question, tables);
  if (!table) return '';
  if (/有几条|多少条|几行|多少行|行数|记录数|count/i.test(question)) {
    return `SELECT COUNT(*) AS row_count FROM ${table};`;
  }
  return '';
};

type AskNativeCapabilityBoundaryKind =
  | 'artifact'
  | 'document'
  | 'executable'
  | 'modeling'
  | 'computation';

type AskNativeCapabilityBoundary = {
  kind: AskNativeCapabilityBoundaryKind;
  label: string;
  patterns: RegExp[];
};

const ASK_NATIVE_ADVANCED_BOUNDARY_RULES: AskNativeCapabilityBoundary[] = [
  {
    kind: 'executable',
    label: '代码执行或 Python 计算',
    patterns: [
      /\b(?:python|py|pandas|numpy|scipy|sklearn|scikit-?learn|statsmodels|jupyter|notebook|matplotlib|seaborn)\b/i,
      /(?:写|跑|运行|执行|调试).{0,8}(?:代码|脚本|程序)/i,
      /(?:代码|脚本|程序).{0,8}(?:运行|执行|调试)/i,
      /用.{0,8}(?:python|pandas|numpy|sklearn|scikit-?learn|statsmodels)\b/i,
    ],
  },
  {
    kind: 'document',
    label: '文档、PPT 或表格文件生成',
    patterns: [
      /\b(?:ppt|pptx|powerpoint|word|docx|excel|xlsx)\b/i,
      /演示文稿|幻灯片|工作簿|研报|文档报告/i,
      /(?:生成|制作|输出|整理成).{0,12}(?:PPT|演示文稿|幻灯片|Word|文档|报告|Excel|工作簿|文件)/i,
    ],
  },
  {
    kind: 'artifact',
    label: '附件或文件产物处理',
    patterns: [
      /附件|上传|本地文件|文件下载|下载文件|导出文件|图片文件|图片生成|产物/i,
      /(?:下载|导出).{0,12}(?:csv|excel|xlsx|文件|结果)/i,
    ],
  },
  {
    kind: 'modeling',
    label: '机器学习或统计建模',
    patterns: [
      /\b(?:machine learning|regression|classification|clustering|forecast|ml)\b/i,
      /机器学习|数据科学|统计建模|建模|模型评估|训练模型|算法实验/i,
      /回归分析|分类模型|聚类|异常检测|时间序列|预测模型|预测分析/i,
    ],
  },
  {
    kind: 'computation',
    label: '高级分析或代码计算',
    patterns: [
      /相关性|相关矩阵|热力图|显著性|假设检验|统计检验|方差分析/i,
      /\bt\s*检验\b|\bp\s*值\b|卡方|置信区间|蒙特卡洛|模拟|仿真|优化求解/i,
    ],
  },
];

export const classifyAskNativeCapabilityBoundary = (
  question: string,
): Pick<AskNativeCapabilityBoundary, 'kind' | 'label'> | null => {
  const normalized = String(question || '').trim();
  if (!normalized) return null;
  const matched = ASK_NATIVE_ADVANCED_BOUNDARY_RULES.find((rule) =>
    rule.patterns.some((pattern) => pattern.test(normalized)),
  );
  return matched ? { kind: matched.kind, label: matched.label } : null;
};

const formatAskNativeAdvancedHandoffAnswer = (question: string) => {
  const boundary = classifyAskNativeCapabilityBoundary(question);
  const capability = boundary?.label || '高级分析';
  return `普通 Ask 只支持查数据、生成 SQL、解释结果和基础图表建议。${capability}需要使用深度分析，请切换到深度分析后继续。`;
};

const buildCapabilityFallbackAnswer = ({
  routeIntent,
  routeReason,
  question,
}: {
  routeIntent?: string;
  routeReason?: string;
  question?: string;
}) => {
  const normalizedRouteReason = String(routeReason || '');
  const normalizedQuestion = String(question || '');
  if (classifyAskNativeCapabilityBoundary(normalizedQuestion)) {
    return formatAskNativeAdvancedHandoffAnswer(normalizedQuestion);
  }
  if (routeIntent === 'artifact') {
    return '普通 Ask 主要支持查数据、生成 SQL、解释结果和基础图表建议。涉及文件、附件或可下载产物时，请切换到深度分析后继续。';
  }
  if (
    routeIntent !== 'capability' &&
    !/^capability\b/i.test(normalizedRouteReason)
  ) {
    return '';
  }
  if (isAskPlusGeneralCapabilityIntroQuestion(normalizedQuestion)) {
    return (
      getStaticAskCapabilityReply({
        question: normalizedQuestion,
        mode: 'ask',
      }) || ''
    );
  }
  return (
    getStaticAskCapabilityReply({
      question: normalizedQuestion,
      mode: 'ask',
    }) ||
    '我可以先帮你把业务问题收敛成可查的数据口径，再查数据、生成 SQL、解释结果，并给出基础图表建议。你可以直接说想了解的业务场景、数据对象、指标或时间范围。'
  );
};

const extractRetrievedTables = (sql: string) => {
  const tables = new Set<string>();
  const pattern = /\b(?:from|join)\s+("?[\w.:-]+"?)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(sql))) {
    tables.add(match[1].replace(/^"|"$/g, ''));
  }
  return [...tables].slice(0, 20);
};

export const buildAskNativeResultFromGoose = ({
  text,
  toolCalls,
  traceId,
  routeReason,
  routeIntent,
  question,
  tables = [],
}: {
  text: string;
  toolCalls: any[];
  traceId: string;
  routeReason?: string;
  routeIntent?: string;
  question?: string;
  tables?: string[];
}): AskResult => {
  const answer = sanitizeAnswer(text);
  if (
    /Ran into this error|Execution error|Invalid base URL|Authentication error|Invalid token|401\s*Unauthorized|Unauthorized/i.test(
      answer,
    )
  ) {
    const isAuthError =
      /Authentication error|Invalid token|401\s*Unauthorized|Unauthorized/i.test(
        answer,
      );
    return {
      type: AskResultType.TEXT_TO_SQL,
      status: AskResultStatus.FAILED,
      response: [],
      error: {
        code: Errors.GeneralErrorCodes.INTERNAL_SERVER_ERROR,
        message: isAuthError
          ? '模型渠道鉴权失败：当前项目绑定的 LLM Profile 密钥或 API 地址不可用。请在配置中心检查项目运行绑定和大模型配置后重试。'
          : answer || 'Ask native runtime failed',
      },
      traceId,
    };
  }
  const toolSql = extractAskNativeSqlFromToolCalls(toolCalls);
  const textSql = toolSql ? '' : extractAskNativeSqlFromText(answer);
  const previewSql = buildAskNativePreviewSql({
    question: question || '',
    sql: toolSql || textSql,
    tables,
    defaultLimit: readAskNativePreviewDefaultLimit(),
  });
  const simpleFactSql =
    previewSql || toolSql || textSql
      ? ''
      : buildAskNativeSimpleFactSql(question || '', tables);
  const sql = previewSql || toolSql || textSql || simpleFactSql;
  if (sql) {
    return {
      type: AskResultType.TEXT_TO_SQL,
      status: AskResultStatus.FINISHED,
      response: [
        {
          type: AskCandidateType.LLM,
          sql,
        },
      ],
      error: null,
      intentReasoning: routeReason || '已生成可执行 SQL 候选。',
      sqlGenerationReasoning:
        answer ||
        (previewSql
          ? '按表数据预览请求展示明细样例。'
          : simpleFactSql
            ? '按明确表名统计整表行数。'
            : ''),
      retrievedTables: extractRetrievedTables(sql),
      traceId,
    };
  }
  const fallbackAnswer = buildCapabilityFallbackAnswer({
    routeIntent,
    routeReason,
    question,
  });
  const hasBoundaryHandoff = Boolean(
    classifyAskNativeCapabilityBoundary(question || ''),
  );
  const isGeneralCapabilityIntro = isAskPlusGeneralCapabilityIntroQuestion(
    question || '',
  );
  const isCapabilityRoute =
    routeIntent === 'capability' || /^capability\b/i.test(routeReason || '');
  const shouldUseFallbackAnswer = Boolean(
    fallbackAnswer &&
      (routeIntent === 'artifact' ||
        hasBoundaryHandoff ||
        isGeneralCapabilityIntro ||
        (isCapabilityRoute && !answer)),
  );
  if (
    shouldUseFallbackAnswer &&
    (routeIntent === 'capability' || routeIntent === 'artifact')
  ) {
    return {
      type: AskResultType.GENERAL,
      status: AskResultStatus.FINISHED,
      response: [],
      error: null,
      intentReasoning: fallbackAnswer,
      sqlGenerationReasoning: fallbackAnswer,
      traceId,
      isImmediateAnswer: true,
    };
  }
  return {
    type: AskResultType.GENERAL,
    status: AskResultStatus.FINISHED,
    response: [],
    error: null,
    intentReasoning:
      answer ||
      fallbackAnswer ||
      '我还需要一点信息：请补充要查询的数据范围、字段或业务口径后继续。',
    sqlGenerationReasoning: answer || fallbackAnswer,
    traceId,
    isImmediateAnswer: true,
  };
};

export const buildAskNativeFailureResult = (
  error: any,
  traceId: string,
): AskResult => ({
  type: AskResultType.TEXT_TO_SQL,
  status: AskResultStatus.FAILED,
  response: [],
  error: {
    code: Errors.GeneralErrorCodes.INTERNAL_SERVER_ERROR,
    message: error?.message || String(error || 'Ask native runtime failed'),
  },
  traceId,
});

export const runAskNativeGoose = async (
  input: AskInput,
  queryId: string,
  options: AskNativeRunOptions = {},
): Promise<AskNativeRunResult> => {
  const projectId = Number(input.projectId);
  const staticCapabilityReply = getStaticAskCapabilityReply({
    question: input.query,
    mode: 'ask',
  });
  if (staticCapabilityReply) {
    const traceId = `ask-native:static-capability:${Date.now().toString(36)}`;
    const askResult: AskResult = {
      type: AskResultType.GENERAL,
      status: AskResultStatus.FINISHED,
      response: [],
      error: null,
      intentReasoning: staticCapabilityReply,
      sqlGenerationReasoning: staticCapabilityReply,
      traceId,
      isImmediateAnswer: true,
    };
    const trace = {
      runtimeMode: 'static_capability',
      route: classifyAskPlusOutputRoute(input.query),
      toolCallCount: 0,
    };
    return {
      gooseSessionId: undefined,
      toolCalls: [],
      askResult,
      artifacts: buildAskNativeLiteArtifacts({
        question: input.query,
        answer: staticCapabilityReply,
        toolCalls: [],
        trace,
      }),
      trace,
    };
  }
  const [projectMcp, toolPolicy] = await Promise.all([
    Number.isFinite(projectId)
      ? readProjectMcpRuntimeConfig(projectId)
      : Promise.resolve(undefined),
    Number.isFinite(projectId)
      ? readProjectRuntimeToolPolicy(projectId)
      : Promise.resolve([]),
  ]);
  const payload: AskNativePayload = {
    question: input.query,
    projectId,
    userId: input.userId,
    userEmail: input.userEmail,
    userRoles: input.userRoles,
    threadId: (input as any).threadId,
    histories: input.histories,
    configurations: input.configurations,
    customInstruction: input.customInstruction,
    tables: input.tables,
    modelContext: input.modelContext,
    projectMcp,
    toolPolicy,
  };
  const route = classifyAskPlusOutputRoute(input.query);
  const llmProfile = await resolveAskNativeLlmProfile(input, projectId);
  const runtime = await startAskNativeRuntime({ projectId, llmProfile });
  const endpoint = runtime.endpoint;
  const llm = await readAskNativeLlmConfig(llmProfile);
  const askNativeProviderId = await ensureAskNativeLlmProvider({
    endpoint,
    llm,
  });
  const llmProvider =
    askNativeProviderId || builtinProviderForAskNativeLlm(llm);
  const recipeDeeplink = buildAskNativeRecipeDeeplink({
    provider: llmProvider,
    model: llm.model,
    temperature: llm.temperature,
  });
  const requestContext = getRequestContext();
  const sessionUserId = input.userId || requestContext.userId || '';
  const gooseSessionId = buildAskNativeGooseSessionId({
    projectId,
    userId: sessionUserId,
    threadId: (input as any).threadId,
    queryId,
  });
  const mcpServers =
    route.intent === 'capability'
      ? []
      : buildAskNativeMcpServers(payload, gooseSessionId);
  const cwd = buildAskNativeWorkspaceCwd(queryId);
  const liveNotifications: any[] = [];
  const emitLiveActivity = async (notifications: any[]) => {
    if (!options.onActivity) return;
    try {
      await options.onActivity(
        extractGooseLiveActivity(notifications),
        extractAskNativeToolCalls(notifications),
      );
    } catch {
      // Live progress is best-effort; the main Ask answer must continue.
    }
  };
  let pendingLiveActivityEmit: Promise<void> = Promise.resolve();
  const queueLiveActivity = (message: any) => {
    liveNotifications.push(message);
    pendingLiveActivityEmit = pendingLiveActivityEmit
      .then(() => emitLiveActivity(liveNotifications))
      .catch(() => undefined);
  };
  const result = await runWithAskNativeConcurrencyLimit(() =>
    callGooseAcpOnce({
      endpoint,
      sessionId: gooseSessionId,
      cwd,
      mcpServers,
      sessionMeta: {
        projectId: String(projectId),
        ...(sessionUserId ? { userId: String(sessionUserId) } : {}),
        provider: llmProvider,
        model: llm.model,
        recipeDeeplink,
        ...(Number.isFinite(llm.temperature)
          ? { temperature: llm.temperature }
          : {}),
        ...(Number.isFinite(llm.maxTokens) && Number(llm.maxTokens) > 0
          ? { maxTokens: Math.floor(Number(llm.maxTokens)) }
          : {}),
      },
      text: ({ sessionSystemPromptApplied }) =>
        sessionSystemPromptApplied
          ? buildAskNativeTurnPrompt(payload)
          : [
              buildAskNativeSessionSystemPrompt(payload),
              buildAskNativeTurnPrompt(payload),
            ].join('\n\n'),
      sessionSystemPrompts:
        process.env.ASK_NATIVE_GOOSE_SESSION_SYSTEM_PROMPT === 'false'
          ? undefined
          : [
              {
                key: 'askone-service-ask-rules-v1',
                mode: 'append',
                text: buildAskNativeSessionSystemPrompt(payload),
              },
            ],
      toolListCheck: mcpServers.length ? 'created-session' : 'off',
      timeoutMs: Number(
        process.env.ASK_NATIVE_ACP_REQUEST_TIMEOUT_MS ||
          process.env.ASK_PLUS_ACP_REQUEST_TIMEOUT_MS ||
          15 * 60 * 1000,
      ),
      firstActivityTimeoutMs: Number(
        process.env.ASK_NATIVE_ACP_FIRST_ACTIVITY_TIMEOUT_MS ||
          process.env.ASK_PLUS_ACP_FIRST_ACTIVITY_TIMEOUT_MS ||
          15 * 60 * 1000,
      ),
      onNotification: queueLiveActivity,
    }),
  );
  await pendingLiveActivityEmit;
  await emitLiveActivity(result.notifications);
  let toolCalls = extractAskNativeToolCalls(result.notifications);
  const traceId = `ask-native:${result.sessionId}:${Date.now().toString(36)}`;
  const initialAskResult = buildAskNativeResultFromGoose({
    text: result.text,
    toolCalls,
    traceId,
    routeReason: route.reason,
    routeIntent: route.intent,
    question: input.query,
    tables: payload.tables,
  });
  const fallbackQuery = await maybeExecuteAskNativeFallbackQuery({
    routeIntent: route.intent,
    sql: initialAskResult.response?.[0]?.sql,
    projectId,
    userContext: {
      userId: sessionUserId || undefined,
      email: input.userEmail,
      roles: input.userRoles,
    },
    toolCalls,
  });
  toolCalls = fallbackQuery.toolCalls;
  const askResult = buildAskNativeResultFromGoose({
    text: result.text,
    toolCalls,
    traceId,
    routeReason: route.reason,
    routeIntent: route.intent,
    question: input.query,
    tables: payload.tables,
  });
  const trace = {
    runtimeMode: 'ask_native_goose_acp',
    endpoint,
    cwd,
    route,
    mcpServers: mcpServers.map((server: any) => ({
      name: server.name,
      type: server.type,
      url: server.url,
    })),
    runtimeKey: runtime.runtimeKey,
    containerName: runtime.containerName,
    llmProfile: runtime.llmProfile,
    llmProvider,
    llmModel: llm.model,
    requestedGooseSessionId: gooseSessionId,
    notificationCount: result.notifications.length,
    toolCallCount: toolCalls.length,
    gooseSessionId: result.sessionId,
    createdSession: result.createdSession,
    loadedSession: result.loadedSession,
    sessionSystemPromptApplied: result.sessionSystemPromptApplied || false,
    sessionSystemPromptError: result.sessionSystemPromptError || null,
    toolListCount: result.toolList?.length || 0,
    toolNames: (result.toolList || [])
      .map((tool: any) => String(tool?.name || '').trim())
      .filter(Boolean)
      .slice(0, 80),
    toolListError: result.toolListError || null,
    fallbackQuery: fallbackQuery.trace,
    acpConnectionReused: result.acpConnectionReused,
    acpConnectionPoolEnabled: result.acpConnectionPoolEnabled,
  };
  const liveActivity = extractGooseLiveActivity(result.notifications);
  return {
    gooseSessionId: result.sessionId,
    toolCalls,
    askResult,
    artifacts: buildAskNativeLiteArtifacts({
      question: input.query,
      answer:
        askResult.sqlGenerationReasoning ||
        askResult.intentReasoning ||
        sanitizeAnswer(result.text),
      toolCalls,
      liveActivity,
      trace,
    }),
    trace,
  };
};
