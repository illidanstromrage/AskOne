import assert from "node:assert/strict";
import test from "node:test";

import {
  buildGooseLlmConfig,
  buildLlmConfigFingerprint,
  isRuntimeCompatibleWithRequest,
  resolveRuntimeMemoryBytes,
  resolveRuntimeResourcePolicy,
} from "./runtime-config.js";

test("maps OpenAI-compatible project LLM config to a runtime auth config", () => {
  process.env.TEST_RUNTIME_LLM_KEY = "secret-value";

  const config = buildGooseLlmConfig({
    provider: "MiniMax",
    model: "MiniMax-M2.7-highspeed",
    apiBase: "http://120.24.86.32:3000/v1",
    secretRef: "env://TEST_RUNTIME_LLM_KEY",
  });

  assert.equal(config.provider, "openai");
  assert.equal(config.openaiBaseUrl, "http://120.24.86.32:3000/v1");
  assert.equal(config.openaiHost, "http://120.24.86.32:3000");
  assert.equal(config.openaiBasePath, "v1/chat/completions");
  assert.equal(config.openaiApiKey, "secret-value");
  assert.equal(config.apiKeyPresent, true);
});

test("runtime compatibility rejects prewarmed containers without LLM fingerprint", () => {
  const llmConfig = buildGooseLlmConfig({
    provider: "MiniMax",
    model: "MiniMax-M2.7-highspeed",
    apiBase: "http://120.24.86.32:3000/v1",
    secretRef: "env://TEST_RUNTIME_LLM_KEY",
  });

  assert.equal(
    isRuntimeCompatibleWithRequest({
      container: { Labels: {} },
      inspect: { Config: { Env: ["OPENAI_API_KEY=secret-value"] } },
      llmConfig,
    }).ok,
    false,
  );
});

test("runtime compatibility rejects containers that would call the model without auth", () => {
  const llmConfig = buildGooseLlmConfig({
    provider: "MiniMax",
    model: "MiniMax-M2.7-highspeed",
    apiBase: "http://120.24.86.32:3000/v1",
    secretRef: "env://TEST_RUNTIME_LLM_KEY",
  });
  const fingerprint = buildLlmConfigFingerprint(llmConfig);

  const result = isRuntimeCompatibleWithRequest({
    container: { Labels: { "askdata.llmConfigHash": fingerprint } },
    inspect: { Config: { Env: ["OPENAI_API_KEY="] } },
    llmConfig,
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing_openai_api_key");
});

test("runtime compatibility accepts a matching authenticated runtime", () => {
  const llmConfig = buildGooseLlmConfig({
    provider: "MiniMax",
    model: "MiniMax-M2.7-highspeed",
    apiBase: "http://120.24.86.32:3000/v1",
    secretRef: "env://TEST_RUNTIME_LLM_KEY",
  });
  const fingerprint = buildLlmConfigFingerprint(llmConfig);

  const result = isRuntimeCompatibleWithRequest({
    container: { Labels: { "askdata.llmConfigHash": fingerprint } },
    inspect: {
      Config: {
        Env: [
          "OPENAI_API_KEY=secret-value",
          "OPENAI_BASE_URL=http://120.24.86.32:3000/v1",
        ],
      },
    },
    llmConfig,
  });

  assert.equal(result.ok, true);
});

test("runtime memory policy defaults to 8GiB and allows env override", () => {
  assert.equal(resolveRuntimeMemoryBytes({}), 8 * 1024 * 1024 * 1024);
  assert.equal(
    resolveRuntimeMemoryBytes({ GOOSE_RUNTIME_MEMORY_BYTES: "1073741824" }),
    1024 * 1024 * 1024,
  );
});

test("runtime resource policy accepts per-runtime overrides", () => {
  const policy = resolveRuntimeResourcePolicy({
    env: {
      GOOSE_RUNTIME_MEMORY_BYTES: "2147483648",
      GOOSE_IDLE_TIMEOUT_MS: "1800000",
      GOOSE_PREWARM_IDLE_TIMEOUT_MS: "300000",
      GOOSE_RUNTIME_NANO_CPUS: "1000000000",
      GOOSE_RUNTIME_PIDS_LIMIT: "512",
    },
    override: {
      memoryBytes: "1073741824",
      idleTimeoutMs: "900000",
    },
  });

  assert.equal(policy.memoryBytes, 1024 * 1024 * 1024);
  assert.equal(policy.idleTimeoutMs, 900000);
  assert.equal(policy.prewarmIdleTimeoutMs, 300000);
  assert.equal(policy.nanoCpus, 1_000_000_000);
  assert.equal(policy.pidsLimit, 512);
});

test("runtime resource policy allows idle recycling to be disabled", () => {
  const policy = resolveRuntimeResourcePolicy({
    override: {
      idleTimeoutMs: 0,
      prewarmIdleTimeoutMs: 0,
    },
  });

  assert.equal(policy.idleTimeoutMs, 0);
  assert.equal(policy.prewarmIdleTimeoutMs, 0);
});
