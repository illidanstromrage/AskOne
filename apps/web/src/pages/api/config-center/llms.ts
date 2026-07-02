import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { getDefaultProjectId } from '@/lib/projects';
import {
  DEFAULT_LLM_PROFILE_KEY,
  getDefaultLlmValue,
  getLlmProviderPreset,
  inferLlmProvider,
} from '@/lib/llmProfiles';
import {
  clearConfigCenterMetadataCache,
  listLlmProfilesCached,
} from '@/server/configCenter/metadataCache';
import { clearPlatformConfigValueCache } from '@/lib/platformConfig';

const fallbackModel = {
  key: DEFAULT_LLM_PROFILE_KEY,
  namespace: 'llm',
  value: buildFallbackLlmValue(),
};

export const normalizeLlmProfileKey = (value: any) => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_.:-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return normalized || DEFAULT_LLM_PROFILE_KEY;
};

export const canDeleteLlmProfile = (key: any) =>
  normalizeLlmProfileKey(key) !== DEFAULT_LLM_PROFILE_KEY;

export const buildLlmProfilePayload = (input: any) => {
  const value = input?.value || input || {};
  const key = normalizeLlmProfileKey(input?.key || value.key);
  const displayName = String(value.displayName || value.name || key).trim();
  const provider = inferLlmProvider(value);
  const preset = getLlmProviderPreset(provider);
  return {
    namespace: 'llm',
    key,
    value: {
      displayName,
      provider,
      model: normalizeLiteLlmModel(value.model || preset.defaultModel),
      apiBase: String(
        value.apiBase || value.api_base || preset.defaultApiBase,
      ).trim(),
      secretRef: String(value.secretRef || preset.defaultSecretRef).trim(),
      temperature: Number(value.temperature ?? 0),
      maxTokens: Number(value.maxTokens ?? 4096),
      source: 'metadata-service',
    },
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
  if (
    !(await canAccessFunctionalModule({
      projectId: await getDefaultProjectId(user),
      email: user.email,
      roles: user.roles || [],
      module: 'settings',
    }))
  ) {
    res.status(403).json({ error: '无权访问大模型配置' });
    return;
  }

  const config = getConfig();

  if (req.method === 'POST' || req.method === 'PUT') {
    if (!config.wrenMetadataEndpoint) {
      res.status(503).json({ error: 'Metadata service is not configured' });
      return;
    }

    const payload = buildLlmProfilePayload(req.body);

    try {
      const response = await axios.put(
        `${config.wrenMetadataEndpoint}/v1/config/llm/${encodeURIComponent(payload.key)}`,
        payload,
        {
          headers: config.wrenMetadataServiceToken
            ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
            : {},
        },
      );
      clearConfigCenterMetadataCache({
        namespace: 'llm',
        key: payload.key,
        llms: true,
      });
      clearPlatformConfigValueCache('llm', payload.key);
      res.status(req.method === 'POST' ? 201 : 200).json(response.data);
    } catch (error: any) {
      res.status(error.response?.status || 502).json({
        error: error.response?.data?.detail || error.message,
      });
    }
    return;
  }

  if (req.method === 'DELETE') {
    if (!config.wrenMetadataEndpoint) {
      res.status(503).json({ error: 'Metadata service is not configured' });
      return;
    }
    const key = normalizeLlmProfileKey(req.query.key || req.body?.key);
    if (!canDeleteLlmProfile(key)) {
      res.status(400).json({ error: '默认生成模型不能删除' });
      return;
    }
    try {
      await axios.delete(
        `${config.wrenMetadataEndpoint}/v1/config/llm/${encodeURIComponent(key)}`,
        {
          headers: config.wrenMetadataServiceToken
            ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
            : {},
        },
      );
      clearConfigCenterMetadataCache({ namespace: 'llm', key, llms: true });
      clearPlatformConfigValueCache('llm', key);
      res.status(200).json({ ok: true, key });
    } catch (error: any) {
      res.status(error.response?.status || 502).json({
        error: error.response?.data?.detail || error.message,
      });
    }
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!config.wrenMetadataEndpoint) {
    res.status(200).json({ items: [fallbackModel] });
    return;
  }

  try {
    const items = await listLlmProfilesCached();
    res.status(200).json({
      items: (items.length ? items : [fallbackModel]).map(normalizeLlmItem),
    });
  } catch (error: any) {
    res.status(200).json({ items: [fallbackModel], warning: error.message });
  }
}

function normalizeLiteLlmModel(model: string) {
  return String(model || '').trim();
}

function resolveFallbackSecretRef(provider: string) {
  if (process.env.GENERATION_API_KEY_SECRET_REF) {
    return process.env.GENERATION_API_KEY_SECRET_REF;
  }
  if (process.env.OPENAI_API_KEY) return 'env://OPENAI_API_KEY';
  if (process.env.ANTHROPIC_API_KEY) return 'env://ANTHROPIC_API_KEY';
  if (process.env.MINIMAX_API_KEY) return 'env://MINIMAX_API_KEY';
  return getLlmProviderPreset(provider).defaultSecretRef;
}

function buildFallbackLlmValue() {
  const model =
    process.env.GENERATION_MODEL ||
    process.env.ANTHROPIC_MODEL ||
    getDefaultLlmValue().model;
  const provider = inferLlmProvider({
    provider: process.env.GENERATION_PROVIDER || process.env.LLM_PROVIDER,
    model,
    apiBase: process.env.ANTHROPIC_BASE_URL || process.env.OPENAI_BASE_URL,
  });
  const preset = getLlmProviderPreset(provider);
  return {
    displayName: '默认生成模型',
    provider,
    model,
    apiBase:
      process.env.GENERATION_API_BASE ||
      process.env.OPENAI_BASE_URL ||
      process.env.ANTHROPIC_BASE_URL ||
      preset.defaultApiBase,
    secretRef: resolveFallbackSecretRef(provider),
    source: 'deploy/docker/.env + metadata fallback',
  };
}

function normalizeLlmItem(item: any) {
  const key = normalizeLlmProfileKey(item?.key);
  return {
    ...item,
    key,
    namespace: item?.namespace || 'llm',
    value: {
      ...(item?.value || {}),
      displayName: item?.value?.displayName || item?.value?.name || key,
    },
  };
}
