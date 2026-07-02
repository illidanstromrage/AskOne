import crypto from "node:crypto";

export const DEFAULT_RUNTIME_MEMORY_BYTES = 8 * 1024 * 1024 * 1024;
export const DEFAULT_RUNTIME_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const DEFAULT_RUNTIME_PREWARM_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
export const DEFAULT_RUNTIME_NANO_CPUS = 1_000_000_000;
export const DEFAULT_RUNTIME_PIDS_LIMIT = 512;

export function readPositiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed)
    : fallback;
}

export function readNonNegativeInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0
    ? Math.floor(parsed)
    : fallback;
}

export function resolveRuntimeMemoryBytes(env = process.env) {
  return readPositiveInteger(
    env.GOOSE_RUNTIME_MEMORY_BYTES,
    DEFAULT_RUNTIME_MEMORY_BYTES,
  );
}

export function resolveRuntimeResourcePolicy({
  env = process.env,
  override = {},
} = {}) {
  const idleTimeoutMs = readPositiveInteger(
    env.GOOSE_IDLE_TIMEOUT_MS,
    DEFAULT_RUNTIME_IDLE_TIMEOUT_MS,
  );
  return {
    memoryBytes: readPositiveInteger(
      override.memoryBytes,
      resolveRuntimeMemoryBytes(env),
    ),
    idleTimeoutMs: readNonNegativeInteger(override.idleTimeoutMs, idleTimeoutMs),
    prewarmIdleTimeoutMs: readNonNegativeInteger(
      override.prewarmIdleTimeoutMs,
      readPositiveInteger(
        env.GOOSE_PREWARM_IDLE_TIMEOUT_MS,
        Math.min(idleTimeoutMs, DEFAULT_RUNTIME_PREWARM_IDLE_TIMEOUT_MS),
      ),
    ),
    nanoCpus: readPositiveInteger(
      override.nanoCpus,
      readPositiveInteger(env.GOOSE_RUNTIME_NANO_CPUS, DEFAULT_RUNTIME_NANO_CPUS),
    ),
    pidsLimit: readPositiveInteger(
      override.pidsLimit,
      readPositiveInteger(env.GOOSE_RUNTIME_PIDS_LIMIT, DEFAULT_RUNTIME_PIDS_LIMIT),
    ),
  };
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function secretFingerprint(value) {
  return value ? sha256(value).slice(0, 16) : "";
}

export function buildGooseLlmConfig(llm = {}) {
  const provider = normalizeGooseProvider(llm.provider, llm);
  const model =
    llm.model || process.env.GOOSE_MODEL || process.env.GENERATION_MODEL || "";
  const apiBase = String(llm.apiBase || "").trim();
  const apiKey = resolveSecretRef(llm.secretRef);
  const fallbackOpenAiKey = process.env.OPENAI_API_KEY || "";
  const fallbackAnthropicKey = process.env.ANTHROPIC_API_KEY || "";

  if (provider === "anthropic") {
    const host =
      apiBase ||
      process.env.ANTHROPIC_HOST ||
      process.env.ANTHROPIC_BASE_URL ||
      "";
    const anthropicApiKey = apiKey || fallbackAnthropicKey;
    return {
      provider,
      model,
      host,
      apiKey: anthropicApiKey,
      apiKeyPresent: Boolean(anthropicApiKey),
      apiKeyFingerprint: secretFingerprint(anthropicApiKey),
      openaiApiKey: fallbackOpenAiKey,
      openaiBaseUrl: process.env.OPENAI_BASE_URL || "",
      openaiHost: process.env.OPENAI_HOST || "",
      openaiBasePath: process.env.OPENAI_BASE_PATH || "",
      anthropicApiKey,
      anthropicHost: host,
      anthropicBaseUrl: host,
      anthropicModel: model || process.env.ANTHROPIC_MODEL || "",
    };
  }

  if (provider === "ollama") {
    return {
      provider,
      model,
      host: apiBase || process.env.OLLAMA_HOST || "",
      apiKey,
      apiKeyPresent: Boolean(apiKey),
      apiKeyFingerprint: secretFingerprint(apiKey),
      openaiApiKey: fallbackOpenAiKey,
      openaiBaseUrl: process.env.OPENAI_BASE_URL || "",
      openaiHost: process.env.OPENAI_HOST || "",
      openaiBasePath: process.env.OPENAI_BASE_PATH || "",
      anthropicApiKey: fallbackAnthropicKey,
      anthropicHost: process.env.ANTHROPIC_HOST || "",
      anthropicBaseUrl: process.env.ANTHROPIC_BASE_URL || "",
      anthropicModel: process.env.ANTHROPIC_MODEL || "",
    };
  }

  const openaiEndpoint = normalizeOpenAiEndpoint(
    apiBase || process.env.OPENAI_BASE_URL || process.env.OPENAI_HOST || "",
  );
  const openaiApiKey = apiKey || fallbackOpenAiKey;
  return {
    provider: "openai",
    model,
    host: openaiEndpoint.host,
    apiKey: openaiApiKey,
    apiKeyPresent: Boolean(openaiApiKey),
    apiKeyFingerprint: secretFingerprint(openaiApiKey),
    openaiApiKey,
    openaiBaseUrl: apiBase || process.env.OPENAI_BASE_URL || "",
    openaiHost: openaiEndpoint.host,
    openaiBasePath: openaiEndpoint.basePath,
    anthropicApiKey: fallbackAnthropicKey,
    anthropicHost: process.env.ANTHROPIC_HOST || "",
    anthropicBaseUrl: process.env.ANTHROPIC_BASE_URL || "",
    anthropicModel: process.env.ANTHROPIC_MODEL || "",
  };
}

export function buildLlmConfigFingerprint(llmConfig = {}) {
  return sha256(
    stableStringify({
      provider: llmConfig.provider,
      model: llmConfig.model,
      host: llmConfig.host,
      openaiBaseUrl: llmConfig.openaiBaseUrl,
      openaiHost: llmConfig.openaiHost,
      openaiBasePath: llmConfig.openaiBasePath,
      anthropicHost: llmConfig.anthropicHost,
      anthropicBaseUrl: llmConfig.anthropicBaseUrl,
      anthropicModel: llmConfig.anthropicModel,
      apiKeyFingerprint: llmConfig.apiKeyFingerprint,
    }),
  ).slice(0, 32);
}

export function isRuntimeCompatibleWithRequest({
  container,
  inspect,
  llmConfig,
}) {
  if (inspect?.error) {
    return { ok: false, reason: "inspect_failed", detail: inspect.error };
  }
  const labels = container?.Labels || {};
  const expectedFingerprint = buildLlmConfigFingerprint(llmConfig);
  const actualFingerprint = labels["askdata.llmConfigHash"] || "";
  if (!actualFingerprint) {
    return { ok: false, reason: "missing_llm_config_hash" };
  }
  if (actualFingerprint !== expectedFingerprint) {
    return { ok: false, reason: "llm_config_mismatch" };
  }

  const env = envArrayToMap(inspect?.Config?.Env || []);
  if (llmConfig.provider === "openai") {
    if (llmConfig.apiKeyPresent && !env.OPENAI_API_KEY) {
      return { ok: false, reason: "missing_openai_api_key" };
    }
    if (
      llmConfig.openaiBaseUrl &&
      env.OPENAI_BASE_URL &&
      env.OPENAI_BASE_URL !== llmConfig.openaiBaseUrl
    ) {
      return { ok: false, reason: "openai_base_url_mismatch" };
    }
  }
  if (
    llmConfig.provider === "anthropic" &&
    llmConfig.apiKeyPresent &&
    !env.ANTHROPIC_API_KEY
  ) {
    return { ok: false, reason: "missing_anthropic_api_key" };
  }
  return { ok: true, reason: "compatible" };
}

export function envArrayToMap(env = []) {
  return env.reduce((record, item) => {
    const index = String(item).indexOf("=");
    if (index < 0) return record;
    return {
      ...record,
      [String(item).slice(0, index)]: String(item).slice(index + 1),
    };
  }, {});
}

export function normalizeGooseProvider(provider, llm = {}) {
  const value = String(
    provider || process.env.GOOSE_PROVIDER || "",
  ).toLowerCase();
  const model = String(llm.model || "").toLowerCase();
  const apiBase = String(llm.apiBase || "")
    .toLowerCase()
    .replace(/\/+$/, "");
  const openAiLike =
    value.includes("openai") ||
    value.includes("openai-compatible") ||
    value.includes("one-api") ||
    value.includes("gpt") ||
    value.includes("deepseek") ||
    value.includes("minimax") ||
    value.includes("mini-max") ||
    value.includes("qwen") ||
    value.includes("dashscope") ||
    value.includes("moonshot") ||
    value.includes("kimi") ||
    value.includes("siliconflow") ||
    value.includes("volc") ||
    model.includes("deepseek") ||
    model.includes("minimax") ||
    apiBase.endsWith("/v1");
  if (openAiLike) return "openai";
  if (value.includes("anthropic") || value.includes("claude")) {
    return "anthropic";
  }
  if (value.includes("ollama")) return "ollama";
  return value || "openai";
}

export function normalizeOpenAiEndpoint(rawEndpoint) {
  const endpoint = String(rawEndpoint || "").trim();
  const fallbackBasePath = process.env.OPENAI_BASE_PATH || "";
  if (!endpoint) {
    return {
      host: process.env.OPENAI_HOST || "",
      basePath: fallbackBasePath,
    };
  }

  try {
    const url = new URL(endpoint);
    const path = url.pathname.replace(/^\/+|\/+$/g, "");
    if (!path) {
      return { host: url.origin, basePath: fallbackBasePath };
    }
    if (path.endsWith("chat/completions")) {
      return { host: url.origin, basePath: path };
    }
    return {
      host: url.origin,
      basePath: `${path}/chat/completions`,
    };
  } catch (_error) {
    return {
      host: endpoint,
      basePath: fallbackBasePath,
    };
  }
}

export function resolveSecretRef(secretRef) {
  const value = String(secretRef || "").trim();
  if (!value) return "";
  if (value.startsWith("env://")) {
    const envName = value.slice("env://".length);
    return process.env[envName] || "";
  }
  if (value.startsWith("secret://")) {
    return "";
  }
  return value;
}
