import {
  buildLlmProfilePayload,
  canDeleteLlmProfile,
  normalizeLlmProfileKey,
} from '@/pages/api/config-center/llms';

describe('config center LLM profile helpers', () => {
  test('builds metadata-service payload with a stable key and custom display name', () => {
    expect(
      buildLlmProfilePayload({
        key: 'writer_model',
        value: {
          displayName: '写作模型',
          provider: 'OpenAI Compatible',
          model: 'openai/gpt-4.1',
          apiBase: 'https://one-api.example.com/v1',
          secretRef: 'env://OPENAI_API_KEY',
          temperature: 0.2,
          maxTokens: 8192,
        },
      }),
    ).toMatchObject({
      namespace: 'llm',
      key: 'writer_model',
      value: {
        displayName: '写作模型',
        provider: 'OpenAI Compatible',
        model: 'openai/gpt-4.1',
        apiBase: 'https://one-api.example.com/v1',
        secretRef: 'env://OPENAI_API_KEY',
        temperature: 0.2,
        maxTokens: 8192,
        source: 'metadata-service',
      },
    });
  });

  test('defaults a new profile to an OpenAI-compatible preset instead of a vendor-specific local model', () => {
    const payload = buildLlmProfilePayload({
      key: 'default_generation',
      value: {
        displayName: '默认生成模型',
      },
    });

    expect(payload.value).toMatchObject({
      provider: 'OpenAI Compatible',
      model: 'openai/gpt-4.1-mini',
      apiBase: 'https://api.openai.com/v1',
      secretRef: 'env://OPENAI_API_KEY',
    });
  });

  test('fills provider-specific defaults when model fields are omitted', () => {
    const payload = buildLlmProfilePayload({
      key: 'claude_generation',
      value: {
        displayName: 'Claude 生成模型',
        provider: 'Anthropic Compatible',
      },
    });

    expect(payload.value).toMatchObject({
      provider: 'Anthropic Compatible',
      model: 'anthropic/claude-sonnet-4',
      apiBase: 'https://api.anthropic.com',
      secretRef: 'env://ANTHROPIC_API_KEY',
    });
  });

  test('trims model connection fields before saving to metadata', () => {
    const payload = buildLlmProfilePayload({
      key: 'minimax_m3',
      value: {
        displayName: ' MiniMax M3 ',
        provider: 'OpenAI Compatible',
        model: ' MiniMax-M3 ',
        apiBase: ' https://api.minimaxi.com/v1 ',
        secretRef: ' sk-local ',
      },
    });

    expect(payload.value).toMatchObject({
      displayName: 'MiniMax M3',
      model: 'MiniMax-M3',
      apiBase: 'https://api.minimaxi.com/v1',
      secretRef: 'sk-local',
    });
  });

  test('treats DeepSeek as a first-class provider while keeping OpenAI-compatible wiring', () => {
    const payload = buildLlmProfilePayload({
      key: 'deepseek_generation',
      value: {
        displayName: 'DeepSeek 生成模型',
        provider: 'DeepSeek',
      },
    });

    expect(payload.value).toMatchObject({
      provider: 'DeepSeek',
      model: 'deepseek-v4-pro',
      apiBase: 'https://api.deepseek.com/v1',
      secretRef: 'env://DEEPSEEK_API_KEY',
    });
  });

  test('normalizes profile keys and protects the default profile from deletion', () => {
    expect(normalizeLlmProfileKey(' Sales Agent Model ')).toBe(
      'sales_agent_model',
    );
    expect(canDeleteLlmProfile('default_generation')).toBe(false);
    expect(canDeleteLlmProfile('sales_agent_model')).toBe(true);
  });
});
