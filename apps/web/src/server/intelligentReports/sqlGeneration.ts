import axios from 'axios';
import { getPlatformConfigValue } from '@/lib/platformConfig';

type LlmConfig = {
  model: string;
  apiBase: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
};

const readSecretRefValue = (secretRef: any) => {
  const value = String(secretRef || '').trim();
  if (value.startsWith('env://')) return process.env[value.slice(6)] || '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return '';
  return value;
};

const readLlmConfig = async (
  profile = 'default_generation',
): Promise<LlmConfig> => {
  const value: Record<string, any> = await getPlatformConfigValue(
    'llm',
    profile,
  ).catch(() => ({}));
  const model = String(
    value.model || process.env.GENERATION_MODEL || 'gpt-4.1-mini',
  ).trim();
  const apiBase = String(
    value.apiBase || value.api_base || process.env.OPENAI_BASE_URL || '',
  )
    .trim()
    .replace(/\/+$/, '');
  const secretRef =
    value.secretRef ||
    value.secret_ref ||
    process.env.GENERATION_API_KEY_SECRET_REF ||
    (process.env.OPENAI_API_KEY ? 'env://OPENAI_API_KEY' : '');
  const apiKey =
    value.apiKey ||
    value.api_key ||
    readSecretRefValue(secretRef) ||
    process.env.OPENAI_API_KEY ||
    '';
  if (!apiBase || !apiKey || !model) {
    throw new Error('LLM 配置不完整：请配置 apiBase、model 和 API Key');
  }
  return {
    model,
    apiBase,
    apiKey,
    temperature: Number(value.temperature ?? 0),
    maxTokens: Math.min(Number(value.maxTokens ?? 1200), 2000),
  };
};

export const extractSqlGenerationResult = (text: string) => {
  const raw = String(text || '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const jsonText = fenced || raw;
  let parsed: any;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    const sqlMatch = raw.match(/\b(with|select)\b[\s\S]*/i);
    parsed = { sql: sqlMatch?.[0]?.replace(/```$/g, '').trim() };
  }
  const sql = String(parsed?.sql || '').trim();
  if (!sql) throw new Error('模型没有返回 SQL');
  return {
    sql,
    notes: String(parsed?.notes || '').trim() || undefined,
  };
};

export const generateIntelligentReportSql = async ({
  prompt,
  metadata,
  businessTerms,
  sqlExamples,
  llmProfile = 'default_generation',
}: {
  prompt: string;
  metadata: any;
  businessTerms: any;
  sqlExamples: any;
  llmProfile?: string;
}) => {
  const llm = await readLlmConfig(llmProfile);
  const response = await axios.post(
    `${llm.apiBase}/chat/completions`,
    {
      model: llm.model,
      temperature: llm.temperature,
      max_tokens: llm.maxTokens,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            '你是 AskOne 智能报表 SQL 生成器。只返回 JSON：{"sql":"...","notes":"..."}。SQL 必须是 SELECT 或 WITH，只能使用提供的 metadata、业务术语和 SQL 案例中能证明的表字段。',
        },
        {
          role: 'user',
          content: JSON.stringify({
            reportRequest: prompt,
            metadata,
            businessTerms,
            sqlExamples,
          }),
        },
      ],
    },
    {
      timeout: 30000,
      headers: {
        authorization: `Bearer ${llm.apiKey}`,
        'content-type': 'application/json',
      },
    },
  );
  return extractSqlGenerationResult(
    response.data?.choices?.[0]?.message?.content || '',
  );
};
