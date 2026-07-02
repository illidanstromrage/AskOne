export const DEFAULT_LLM_PROFILE_KEY = 'default_generation';

export type LlmProviderPreset = {
  label: string;
  value: string;
  compatibilityLabel: string;
  description: string;
  gooseProviderId: string;
  defaultModel: string;
  defaultApiBase: string;
  defaultSecretRef: string;
};

export const LLM_PROVIDER_PRESETS: LlmProviderPreset[] = [
  {
    label: 'DeepSeek',
    value: 'DeepSeek',
    compatibilityLabel: 'OpenAI Compatible',
    description: '适合中文问数、推理和通用生成，通常通过 OpenAI 兼容接口接入。',
    gooseProviderId: 'openai',
    defaultModel: 'deepseek-v4-pro',
    defaultApiBase: 'https://api.deepseek.com/v1',
    defaultSecretRef: 'env://DEEPSEEK_API_KEY',
  },
  {
    label: 'OpenAI Compatible',
    value: 'OpenAI Compatible',
    compatibilityLabel: 'OpenAI Compatible',
    description: '适合 OpenAI、OneAPI、LiteLLM、国产模型网关等兼容接口。',
    gooseProviderId: 'openai',
    defaultModel: 'openai/gpt-4.1-mini',
    defaultApiBase: 'https://api.openai.com/v1',
    defaultSecretRef: 'env://OPENAI_API_KEY',
  },
  {
    label: 'Anthropic Compatible',
    value: 'Anthropic Compatible',
    compatibilityLabel: 'Anthropic Compatible',
    description: '适合 Claude 或 Anthropic 兼容网关。',
    gooseProviderId: 'anthropic',
    defaultModel: 'anthropic/claude-sonnet-4',
    defaultApiBase: 'https://api.anthropic.com',
    defaultSecretRef: 'env://ANTHROPIC_API_KEY',
  },
  {
    label: 'Azure OpenAI',
    value: 'Azure OpenAI',
    compatibilityLabel: 'OpenAI Compatible',
    description: '适合 Azure OpenAI 资源和企业专线网关。',
    gooseProviderId: 'openai',
    defaultModel: 'azure/gpt-4.1-mini',
    defaultApiBase: 'https://<resource>.openai.azure.com',
    defaultSecretRef: 'env://AZURE_OPENAI_API_KEY',
  },
  {
    label: 'Google Gemini Compatible',
    value: 'Google Gemini Compatible',
    compatibilityLabel: 'Gemini Compatible',
    description: '适合 Gemini 官方接口或 Gemini 兼容网关。',
    gooseProviderId: 'google',
    defaultModel: 'gemini/gemini-2.5-flash',
    defaultApiBase: 'https://generativelanguage.googleapis.com/v1beta',
    defaultSecretRef: 'env://GOOGLE_API_KEY',
  },
  {
    label: 'MiniMax',
    value: 'MiniMax',
    compatibilityLabel: 'OpenAI Compatible',
    description: '适合 MiniMax 官方或企业代理接口，按 OpenAI 兼容协议接入。',
    gooseProviderId: 'openai',
    defaultModel: 'openai/MiniMax-M2.7-highspeed',
    defaultApiBase: 'https://api.minimax.io/v1',
    defaultSecretRef: 'env://MINIMAX_API_KEY',
  },
  {
    label: 'Ollama / Local',
    value: 'Ollama / Local',
    compatibilityLabel: 'Ollama Compatible',
    description: '适合本地 Ollama 或内网自托管模型。',
    gooseProviderId: 'ollama',
    defaultModel: 'ollama/llama3.1',
    defaultApiBase: 'http://host.docker.internal:11434/v1',
    defaultSecretRef: 'env://OLLAMA_API_KEY',
  },
];

export const DEFAULT_LLM_PROVIDER = 'OpenAI Compatible';

export const getLlmProviderPreset = (provider?: string) =>
  LLM_PROVIDER_PRESETS.find((preset) => preset.value === provider) ||
  LLM_PROVIDER_PRESETS[0];

export const inferLlmProvider = (value: {
  provider?: string;
  model?: string;
  apiBase?: string;
  api_base?: string;
  secretRef?: string;
}) => {
  if (value.provider) return value.provider;

  const haystack = [value.model, value.apiBase, value.api_base, value.secretRef]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (haystack.includes('deepseek')) return 'DeepSeek';
  if (haystack.includes('minimax')) return 'MiniMax';
  if (haystack.includes('anthropic') || haystack.includes('claude')) {
    return 'Anthropic Compatible';
  }
  if (haystack.includes('azure')) return 'Azure OpenAI';
  if (haystack.includes('gemini') || haystack.includes('google')) {
    return 'Google Gemini Compatible';
  }
  if (haystack.includes('ollama') || haystack.includes('localhost')) {
    return 'Ollama / Local';
  }
  return DEFAULT_LLM_PROVIDER;
};

export const getDefaultLlmValue = (provider = DEFAULT_LLM_PROVIDER) => {
  const preset = getLlmProviderPreset(provider);
  return {
    provider: preset.value,
    model: preset.defaultModel,
    apiBase: preset.defaultApiBase,
    secretRef: preset.defaultSecretRef,
    temperature: 0,
    maxTokens: 4096,
  };
};
