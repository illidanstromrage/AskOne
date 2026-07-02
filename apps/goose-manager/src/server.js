import express from "express";
import http from "node:http";
import {
  buildGooseLlmConfig,
  buildLlmConfigFingerprint,
  isRuntimeCompatibleWithRequest,
  resolveRuntimeMemoryBytes,
  resolveRuntimeResourcePolicy,
} from "./runtime-config.js";
import {
  createRequestLogMiddleware,
  createServiceLogger,
  renderPrometheusMetrics,
} from "./observability.js";
import {
  assertManualStopAllowed,
  buildContainerListPath,
  toContainerSummary,
} from "./container-inventory.js";

const app = express();
const logger = createServiceLogger({ service: "goose-manager" });
const port = Number(process.env.PORT || 3200);
const dockerSocket = process.env.DOCKER_SOCKET || "/var/run/docker.sock";
const runtimeImage =
  process.env.GOOSE_RUNTIME_IMAGE || "wren-askdata-goose:latest";
const dockerNetwork = process.env.DOCKER_NETWORK || "wren-askdata_default";
const runtimeMode = process.env.GOOSE_RUNTIME_MODE || "native_goose";
const executionMcpPort = process.env.ASKONE_EXECUTION_MCP_PORT || "3310";
const webMcpEndpoint =
  process.env.ASKONE_WEB_MCP_ENDPOINT || "http://web:3000/api/internal/mcp";
const webArtifactEndpoint =
  process.env.ASKONE_WEB_ARTIFACT_ENDPOINT ||
  "http://web:3000/api/internal/artifacts/register";
const LOCAL_DEV_INTERNAL_TOKEN = "local-dev-mcp-token";
const isLocalEnvironment = () =>
  process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
const readInternalMcpToken = () => {
  const configuredToken = process.env.INTERNAL_MCP_TOKEN;
  const token = configuredToken || LOCAL_DEV_INTERNAL_TOKEN;
  if (/^change[_-]?me/i.test(String(token).trim())) {
    throw new Error("INTERNAL_MCP_TOKEN must be configured");
  }
  if (
    process.env.REQUIRE_STRONG_INTERNAL_MCP_TOKEN === "true" &&
    (!configuredToken ||
      (!isLocalEnvironment() && token === LOCAL_DEV_INTERNAL_TOKEN))
  ) {
    throw new Error("INTERNAL_MCP_TOKEN must not use the local default");
  }
  return token;
};
const internalMcpToken = readInternalMcpToken();
const registeredArtifactsVolume =
  process.env.ASKONE_ARTIFACTS_VOLUME || "wren-askdata_askone-artifacts";
const registeredArtifactsDir =
  process.env.ASKDATA_REGISTERED_ARTIFACT_DIR ||
  "/data/askone-registered-artifacts";
const sessionStoragePath =
  process.env.GOOSE_SESSION_STORAGE_PATH || "/home/goose/.local/share/goose";
const configStoragePath =
  process.env.GOOSE_CONFIG_STORAGE_PATH || "/home/goose/.config/goose";
const idleTimeoutMs = Number(process.env.GOOSE_IDLE_TIMEOUT_MS || 1800000);
const prewarmIdleTimeoutMs = Number(
  process.env.GOOSE_PREWARM_IDLE_TIMEOUT_MS || Math.min(idleTimeoutMs, 300000),
);
const warmPoolEnabled = process.env.GOOSE_WARM_POOL_ENABLED !== "false";
const maxContainersPerUser = Number(
  process.env.GOOSE_MAX_CONTAINERS_PER_USER || 0,
);
const runtimeMemoryBytes = resolveRuntimeMemoryBytes();
const runtimeNanoCpus = Number(
  process.env.GOOSE_RUNTIME_NANO_CPUS || 1_000_000_000,
);
const runtimePidsLimit = Number(process.env.GOOSE_RUNTIME_PIDS_LIMIT || 512);
const runtimeReadOnlyRootfs =
  process.env.GOOSE_RUNTIME_READONLY_ROOTFS !== "false";
const runtimeNoNewPrivileges =
  process.env.GOOSE_RUNTIME_NO_NEW_PRIVILEGES !== "false";
const runtimeCapDrop = parseListEnv(
  process.env.GOOSE_RUNTIME_CAP_DROP || "ALL",
);
const managerNodeKey = normalizeManagerNodeKey(
  process.env.GOOSE_MANAGER_NODE_KEY || process.env.HOSTNAME || "default",
);
const managerNodeLabel =
  String(process.env.GOOSE_MANAGER_NODE_LABEL || "").trim() || managerNodeKey;
const runtimeBuiltins =
  process.env.ASK_PLUS_GOOSE_BUILTINS !== undefined
    ? process.env.ASK_PLUS_GOOSE_BUILTINS
    : process.env.GOOSE_BUILTINS !== undefined
      ? process.env.GOOSE_BUILTINS
      : "skills";
const runtimeDisableDefaultBuiltins =
  process.env.GOOSE_SERVE_DISABLE_DEFAULT_BUILTINS || "true";
const runtimeTmpfs = parseTmpfsEnv(
  process.env.GOOSE_RUNTIME_TMPFS ||
    [
      "/tmp:rw,noexec,nosuid,size=128m,uid=1000,gid=1000",
      "/workspace:rw,nosuid,size=512m,uid=1000,gid=1000",
      "/home/goose/.cache:rw,nosuid,size=256m,uid=1000,gid=1000",
      "/home/goose/.local/state:rw,nosuid,size=64m,uid=1000,gid=1000",
    ].join(","),
);
const runtimeState = new Map();
const runtimeStartLocks = new Map();

app.use(createRequestLogMiddleware({ service: "goose-manager", logger }));
app.use(express.json({ limit: "1mb" }));

app.get("/metrics", (_req, res) => {
  res
    .type("text/plain; version=0.0.4; charset=utf-8")
    .send(renderPrometheusMetrics({ service: "goose-manager" }));
});

app.get("/health", async (_req, res) => {
  const runtimeImageInfo = await inspectRuntimeImage().catch((error) => ({
    error: formatError(error),
    labels: {},
  }));
  const labels = runtimeImageInfo.labels || {};
  const nativeModeEnabled = true;
  const imageDeclaresNativeGoose = labels["askdata.nativeGooseInstalled"];
  const nativeGooseInstalled =
    imageDeclaresNativeGoose === "true" ||
    (imageDeclaresNativeGoose !== "false" &&
      process.env.GOOSE_NATIVE_INSTALLED === "true");
  const policy = runtimePolicy();
  res.json({
    status: "ok",
    service: "goose-manager",
    nodeKey: managerNodeKey,
    nodeLabel: managerNodeLabel,
    runtimeImage,
    dockerNetwork,
    runtimeMode,
    nativeModeEnabled,
    nativeGooseInstalled,
    gooseVersion:
      labels["askdata.gooseVersion"] || process.env.GOOSE_VERSION || "unknown",
    sessionStoragePath,
    configStoragePath,
    runtimeImageLabels: labels,
    runtimeImageError: runtimeImageInfo.error,
    policy,
    gooseRuntimeControls: {
      builtins: runtimeBuiltins,
      disableDefaultBuiltins: runtimeDisableDefaultBuiltins,
    },
    securityPosture: evaluateRuntimePolicySecurityPosture(policy),
  });
});

app.get("/sessions", async (_req, res) => {
  const containers = await listAskPlusContainers({ all: true });
  res.json({ items: containers.map(toManagedContainerSummary) });
});

app.get("/containers", async (_req, res) => {
  try {
    const containers = await listContainers({ all: true });
    res.json({ items: containers.map(toManagedContainerSummary) });
  } catch (error) {
    res.status(500).json({ error: formatError(error) });
  }
});

app.get("/sessions/:id/inspect", async (req, res) => {
  try {
    const container =
      (req.query.runtimeKey
        ? await findContainerByRuntimeKey(String(req.query.runtimeKey))
        : null) || (await findContainerBySession(req.params.id));
    if (!container) {
      res.status(404).json({ error: "Ask+ 容器不存在" });
      return;
    }
    res.json(await buildContainerInspection(container, Number(req.query.tail)));
  } catch (error) {
    res.status(500).json({ error: formatError(error) });
  }
});

app.get("/containers/:id/inspect", async (req, res) => {
  try {
    const container = await findContainerByIdOrName(req.params.id);
    if (!container) {
      res.status(404).json({ error: "容器不存在" });
      return;
    }
    res.json(await buildContainerInspection(container, Number(req.query.tail)));
  } catch (error) {
    res.status(500).json({ error: formatError(error) });
  }
});

app.all("/runtimes/:runtimeKey/proxy/:targetPort/*", async (req, res) => {
  try {
    const runtimeKey = String(req.params.runtimeKey || "");
    const targetPort = Number(req.params.targetPort || 0);
    if (![3100, Number(executionMcpPort)].includes(targetPort)) {
      res.status(400).json({ error: "Unsupported runtime proxy target port" });
      return;
    }
    const container = await findContainerByRuntimeKey(runtimeKey);
    if (!container) {
      res.status(404).json({ error: "Ask+ runtime not found", runtimeKey });
      return;
    }
    const summary = toSessionSummary(container);
    if (String(summary.state || "").toLowerCase() !== "running") {
      res.status(409).json({
        error: "Ask+ runtime is not running",
        runtimeKey,
        state: summary.state,
      });
      return;
    }
    const targetPath = `/${req.params[0] || ""}`;
    await proxyRuntimeRequest({
      req,
      res,
      containerName: summary.name,
      targetPort,
      targetPath,
    });
  } catch (error) {
    if (!res.headersSent) {
      res.status(502).json({ error: formatError(error) });
    } else {
      res.end();
    }
  }
});

app.post("/sessions/start", async (req, res) => {
  try {
    const result = await ensureRuntime(req.body || {}, {
      reason: "interactive",
    });
    res
      .status(result.created ? 201 : 200)
      .json(formatRuntimeStartResponse(result));
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
});

app.post("/runtimes/prewarm", async (req, res) => {
  try {
    if (!warmPoolEnabled) {
      res.status(202).json({
        ok: true,
        skipped: true,
        reason: "warm_pool_disabled",
      });
      return;
    }
    const result = await ensureRuntime(req.body || {}, {
      reason: "prewarm",
    });
    res
      .status(result.created ? 201 : 200)
      .json(formatRuntimeStartResponse(result));
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
});

app.post("/sessions/:id/touch", async (req, res) => {
  try {
    const runtimeKey = resolveRuntimeKey(req.body || {});
    const container =
      (runtimeKey ? await findContainerByRuntimeKey(runtimeKey) : null) ||
      (await findContainerBySession(req.params.id));
    if (!container) {
      res.status(404).json({ error: "Ask+ 容器不存在" });
      return;
    }
    touchRuntime(container.Labels?.["askdata.runtimeKey"] || req.params.id, {
      prewarmed: false,
      used: true,
    });
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: formatError(error) });
  }
});

app.post("/sessions/:id/stop", async (req, res) => {
  try {
    const runtimeKey =
      resolveRuntimeKey(req.body || {}) ||
      String(req.query.runtimeKey || "").trim();
    const container =
      (runtimeKey ? await findContainerByRuntimeKey(runtimeKey) : null) ||
      (await findContainerBySession(req.params.id));
    if (container) {
      const resolvedRuntimeKey =
        container.Labels?.["askdata.runtimeKey"] ||
        container.Labels?.["askdata.sessionId"];
      assertManualStopAllowed(container);
      await stopAndRemove(container.Id);
      runtimeState.delete(resolvedRuntimeKey);
    }
    res.json({ ok: true, stopped: Boolean(container) });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
});

app.post("/runtimes/stop", async (req, res) => {
  try {
    const runtimeKey = requireValue(
      resolveRuntimeKey(req.body || {}),
      "runtimeKey",
    );
    const container = await findContainerByRuntimeKey(runtimeKey);
    if (container) {
      assertManualStopAllowed(container);
      await stopAndRemove(container.Id);
      runtimeState.delete(runtimeKey);
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
});

app.post("/containers/:id/stop", async (req, res) => {
  try {
    const container = await findContainerByIdOrName(req.params.id);
    if (!container) {
      res.status(404).json({ error: "容器不存在" });
      return;
    }
    assertManualStopAllowed(container);
    const runtimeKey =
      container.Labels?.["askdata.runtimeKey"] ||
      container.Labels?.["askdata.sessionId"];
    await stopAndRemove(container.Id);
    if (runtimeKey) runtimeState.delete(runtimeKey);
    res.json({ ok: true, stopped: true });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
});

async function ensureRuntime(rawPayload, { reason }) {
  const payload = normalizeRuntimePayload(rawPayload);
  let lockWaitMs = 0;
  while (runtimeStartLocks.has(payload.runtimeKey)) {
    const waitStartedAt = Date.now();
    await runtimeStartLocks.get(payload.runtimeKey).catch(() => undefined);
    lockWaitMs += Date.now() - waitStartedAt;
  }

  const promise = ensureRuntimeUnlocked(payload, { reason, lockWaitMs });
  runtimeStartLocks.set(payload.runtimeKey, promise);
  try {
    return await promise;
  } finally {
    if (runtimeStartLocks.get(payload.runtimeKey) === promise) {
      runtimeStartLocks.delete(payload.runtimeKey);
    }
  }
}

async function ensureRuntimeUnlocked(payload, { reason, lockWaitMs }) {
  const startedAt = Date.now();
  const metrics = {
    reason,
    startedAt: new Date(startedAt).toISOString(),
    lockWaitMs,
    created: false,
    reused: false,
    wasPrewarmed: false,
    findExistingMs: 0,
    capacityCheckMs: 0,
    createMs: 0,
    startMs: 0,
    healthMs: 0,
    totalMs: 0,
  };
  const markFinished = () => {
    metrics.totalMs = Date.now() - startedAt;
    rememberStartupMetrics(payload.runtimeKey, metrics);
  };

  const llmConfig = buildGooseLlmConfig(payload.llm);
  let existing = await measureStartupStage(metrics, "findExistingMs", () =>
    findContainerByRuntimeKey(payload.runtimeKey).then(
      (container) => container || findContainerBySession(payload.sessionId),
    ),
  );
  if (existing) {
    const existingInspect = await inspectContainer(existing.Id).catch(
      (error) => ({
        error: formatError(error),
      }),
    );
    const compatibility = isRuntimeCompatibleWithRequest({
      container: existing,
      inspect: existingInspect,
      llmConfig,
    });
    if (!compatibility.ok) {
      await stopAndRemove(existing.Id).catch((error) => {
        logger.error("runtime.recycle_incompatible_failed", {
          runtimeKey: payload.runtimeKey,
          error,
        });
      });
      runtimeState.delete(payload.runtimeKey);
      metrics.recreatedReason = compatibility.reason;
      existing = null;
    } else if (!isRuntimePolicyCompatible(existing, payload.runtimePolicy)) {
      await stopAndRemove(existing.Id).catch((error) => {
        logger.error("runtime.recycle_policy_mismatch_failed", {
          runtimeKey: payload.runtimeKey,
          error,
        });
      });
      runtimeState.delete(payload.runtimeKey);
      metrics.recreatedReason = "runtime_policy_mismatch";
      existing = null;
    }
  }
  if (existing) {
    const state = runtimeState.get(payload.runtimeKey) || {};
    metrics.reused = true;
    metrics.wasPrewarmed = Boolean(state.prewarmed && reason !== "prewarm");
    await measureStartupStage(metrics, "startMs", () =>
      startContainer(existing.Id).catch(() => undefined),
    );
    touchRuntime(payload.runtimeKey, {
      prewarmed: reason === "prewarm",
      used: reason !== "prewarm",
    });
    await measureStartupStage(metrics, "healthMs", () =>
      waitForRuntime(toSessionSummary(existing).name),
    );
    markFinished();
    const refreshed =
      (await findContainerByRuntimeKey(payload.runtimeKey)) || existing;
    return {
      created: false,
      summary: toSessionSummary(refreshed),
      metrics,
    };
  }

  const active = await measureStartupStage(metrics, "capacityCheckMs", () =>
    listAskPlusContainers({ userId: payload.userId, all: false }),
  );
  if (maxContainersPerUser > 0 && active.length >= maxContainersPerUser) {
    const error = new Error(
      `当前用户在线 Ask+ 容器已达 ${maxContainersPerUser} 个`,
    );
    error.statusCode = 409;
    throw error;
  }

  const name = `askdata-goose-${sanitize(payload.runtimeKey)}`;
  const container = await measureStartupStage(metrics, "createMs", () =>
    createContainer({
      name,
      sessionId: payload.sessionId,
      userId: payload.userId,
      userEmail: payload.userEmail,
      projectId: payload.projectId,
      runtimeKey: payload.runtimeKey,
      runtimePlacement: payload.runtimePlacement,
      llm: payload.llm,
      llmConfig,
      runtimePolicy: payload.runtimePolicy,
      createdReason: reason,
    }),
  );
  metrics.created = true;
  await measureStartupStage(metrics, "startMs", () =>
    startContainer(container.Id),
  );
  touchRuntime(payload.runtimeKey, {
    prewarmed: reason === "prewarm",
    used: reason !== "prewarm",
  });
  await measureStartupStage(metrics, "healthMs", () => waitForRuntime(name));
  markFinished();
  const refreshed = (await findContainerByRuntimeKey(payload.runtimeKey)) || {
    ...container,
    Names: [`/${name}`],
    Labels: {
      "askdata.askPlus": "true",
      "askdata.containerKind": "dynamic",
      "askdata.manualStopAllowed": "true",
      "askdata.sessionId": payload.sessionId,
      "askdata.runtimeKey": payload.runtimeKey,
      "askdata.runtimeMode": runtimeMode,
      "askdata.userId": payload.userId,
      "askdata.userEmail": payload.userEmail,
      "askdata.projectId": String(payload.projectId),
      "askdata.runtimeManagerNodeKey": payload.runtimePlacement.nodeKey,
      "askdata.runtimeManagerNodeLabel": payload.runtimePlacement.nodeLabel,
      "askdata.runtimeManagerRequestedNodeKey":
        payload.runtimePlacement.requestedNodeKey,
      "askdata.runtimeManagerPlacementFallback": String(
        payload.runtimePlacement.fallback,
      ),
    },
    State: "running",
    Status: "running",
  };
  return {
    created: true,
    summary: toSessionSummary(refreshed),
    metrics,
  };
}

async function measureStartupStage(metrics, key, fn) {
  const stageStartedAt = Date.now();
  try {
    return await fn();
  } finally {
    metrics[key] = Date.now() - stageStartedAt;
  }
}

function isRuntimePolicyCompatible(container, policy = {}) {
  const labels = container?.Labels || {};
  const checks = [
    ["askdata.runtimeMemoryBytes", policy.memoryBytes, true],
    ["askdata.runtimeIdleTimeoutMs", policy.idleTimeoutMs, false],
    ["askdata.runtimePrewarmIdleTimeoutMs", policy.prewarmIdleTimeoutMs, false],
    ["askdata.runtimeNanoCpus", policy.nanoCpus, true],
    ["askdata.runtimePidsLimit", policy.pidsLimit, true],
  ];
  return checks.every(([label, expected, positiveRequired]) => {
    const actual = Number(labels[label] || 0);
    const expectedNumber = Number(expected || 0);
    return (!positiveRequired || actual > 0) && actual === expectedNumber;
  });
}

function formatRuntimeStartResponse(result) {
  const summary = result.summary || {};
  return {
    ...summary,
    endpoint: summary.name ? `http://${summary.name}:3100` : "",
    startupMetrics: result.metrics,
    warmPool: {
      enabled: warmPoolEnabled,
      prewarmed: Boolean(summary.warmPool?.prewarmed),
      wasPrewarmed: Boolean(result.metrics?.wasPrewarmed),
      prewarmIdleTimeoutMs,
    },
  };
}

function normalizeRuntimePayload(payload) {
  const sessionId = requireValue(payload.sessionId, "sessionId");
  const userId = requireValue(payload.userId, "userId");
  const userEmail = requireValue(payload.userEmail, "userEmail");
  const projectId = requireValue(payload.projectId, "projectId");
  return {
    sessionId,
    userId,
    userEmail,
    projectId,
    runtimeKey: payload.runtimeKey || buildRuntimeKey({ userId, projectId }),
    runtimePlacement: normalizeRuntimePlacement(payload.runtimePlacement),
    llm: payload.llm || {},
    runtimePolicy: resolveRuntimeResourcePolicy({
      override: payload.runtimePolicy || {},
    }),
  };
}

function normalizeRuntimePlacement(value = {}) {
  const nodeKey = normalizeManagerNodeKey(value.nodeKey || managerNodeKey);
  const nodeLabel =
    String(value.nodeLabel || managerNodeLabel || nodeKey).trim() || nodeKey;
  const requestedNodeKey = String(
    value.requestedNodeKey || value.nodeKey || "",
  ).trim();
  return {
    nodeKey,
    nodeLabel,
    requestedNodeKey: requestedNodeKey
      ? normalizeManagerNodeKey(requestedNodeKey)
      : "",
    fallback: Boolean(value.fallback),
  };
}

async function createContainer({
  name,
  sessionId,
  userId,
  userEmail,
  projectId,
  runtimeKey,
  runtimePlacement,
  llm,
  llmConfig,
  runtimePolicy,
  createdReason = "interactive",
}) {
  const httpProxy = process.env.ASKDATA_RUNTIME_HTTP_PROXY || "";
  const httpsProxy = process.env.ASKDATA_RUNTIME_HTTPS_PROXY || httpProxy;
  const allProxy = process.env.ASKDATA_RUNTIME_ALL_PROXY || "";
  const noProxy =
    process.env.ASKDATA_RUNTIME_NO_PROXY ||
    "localhost,127.0.0.1,postgres,qdrant,metadata-service,core-api,web,goose,goose-manager,askone-mcp-server";
  const env = [
    "PORT=3100",
    `ASKDATA_SESSION_ID=${sessionId}`,
    `ASKDATA_RUNTIME_KEY=${runtimeKey}`,
    `ASKDATA_RUNTIME_MANAGER_NODE_KEY=${runtimePlacement.nodeKey}`,
    `ASKDATA_RUNTIME_MANAGER_NODE_LABEL=${runtimePlacement.nodeLabel}`,
    `ASKDATA_USER_ID=${userId}`,
    `ASKDATA_USER_EMAIL=${userEmail}`,
    `ASKDATA_PROJECT_ID=${projectId}`,
    `ASKONE_EXECUTION_MCP_PORT=${executionMcpPort}`,
    `ASKONE_WEB_MCP_ENDPOINT=${webMcpEndpoint}`,
    `ASKONE_WEB_ARTIFACT_ENDPOINT=${webArtifactEndpoint}`,
    `INTERNAL_MCP_TOKEN=${internalMcpToken}`,
    "ASKDATA_ARTIFACTS_DIR=/workspace/.askone-artifacts",
    `ASKDATA_REGISTERED_ARTIFACT_DIR=${registeredArtifactsDir}`,
    "ASKDATA_WORKSPACE_ROOT=/workspace",
    "ASKDATA_PYTHON_BIN=/opt/askone-python/bin/python",
    `ASKDATA_PYTHON_TIMEOUT_MS=${process.env.ASKDATA_PYTHON_TIMEOUT_MS || 300000}`,
    "ASKDATA_EXECUTION_SOURCE=goose-project-container",
    `GOOSE_RUNTIME_MODE=${runtimeMode}`,
    `GOOSE_PROVIDER=${llmConfig.provider}`,
    `GOOSE_MODEL=${llmConfig.model}`,
    "GOOSE_CONTEXT_STRATEGY=summarize",
    "GOOSE_AUTO_COMPACT_THRESHOLD=0.7",
    "GOOSE_DISABLE_SESSION_NAMING=true",
    `GOOSE_BUILTINS=${runtimeBuiltins}`,
    `GOOSE_SERVE_DISABLE_DEFAULT_BUILTINS=${runtimeDisableDefaultBuiltins}`,
    'CONTEXT_FILE_NAMES=[".goosehints","AGENTS.md"]',
    `GENERATION_MODEL=${llm.model || process.env.GENERATION_MODEL || ""}`,
    `GOOSE_PROVIDER__HOST=${llmConfig.host}`,
    `GOOSE_PROVIDER__API_KEY=${llmConfig.apiKey}`,
    `OPENAI_BASE_URL=${llmConfig.openaiBaseUrl}`,
    `OPENAI_HOST=${llmConfig.openaiHost}`,
    `OPENAI_BASE_PATH=${llmConfig.openaiBasePath}`,
    `ANTHROPIC_HOST=${llmConfig.anthropicHost}`,
    `ANTHROPIC_BASE_URL=${llmConfig.anthropicBaseUrl}`,
    `ANTHROPIC_MODEL=${llmConfig.anthropicModel}`,
    `OPENAI_API_KEY=${llmConfig.openaiApiKey}`,
    `ANTHROPIC_API_KEY=${llmConfig.anthropicApiKey}`,
    `MINIMAX_API_KEY=${process.env.MINIMAX_API_KEY || ""}`,
    `HTTP_PROXY=${httpProxy}`,
    `HTTPS_PROXY=${httpsProxy}`,
    `ALL_PROXY=${allProxy}`,
    `http_proxy=${httpProxy}`,
    `https_proxy=${httpsProxy}`,
    `all_proxy=${allProxy}`,
    `NO_PROXY=${noProxy}`,
    `no_proxy=${noProxy}`,
  ];
  return docker("POST", `/containers/create?name=${encodeURIComponent(name)}`, {
    Image: runtimeImage,
    Env: env,
    Labels: {
      "askdata.askPlus": "true",
      "askdata.containerKind": "dynamic",
      "askdata.manualStopAllowed": "true",
      "askdata.managedBy": "askone-goose-manager",
      "askdata.sessionId": sessionId,
      "askdata.runtimeKey": runtimeKey,
      "askdata.runtimeMode": runtimeMode,
      "askdata.createdReason": createdReason,
      "askdata.userId": userId,
      "askdata.userEmail": userEmail,
      "askdata.projectId": String(projectId),
      "askdata.runtimeManagerNodeKey": runtimePlacement.nodeKey,
      "askdata.runtimeManagerNodeLabel": runtimePlacement.nodeLabel,
      "askdata.runtimeManagerRequestedNodeKey":
        runtimePlacement.requestedNodeKey,
      "askdata.runtimeManagerPlacementFallback": String(
        runtimePlacement.fallback,
      ),
      "askdata.lastActiveAt": String(Date.now()),
      "askdata.runtimeMemoryBytes": String(runtimePolicy.memoryBytes),
      "askdata.runtimeIdleTimeoutMs": String(runtimePolicy.idleTimeoutMs),
      "askdata.runtimePrewarmIdleTimeoutMs": String(
        runtimePolicy.prewarmIdleTimeoutMs,
      ),
      "askdata.runtimeNanoCpus": String(runtimePolicy.nanoCpus),
      "askdata.runtimePidsLimit": String(runtimePolicy.pidsLimit),
      "askdata.runtimeReadOnlyRootfs": String(runtimeReadOnlyRootfs),
      "askdata.runtimeNoNewPrivileges": String(runtimeNoNewPrivileges),
      "askdata.runtimeCapDrop": runtimeCapDrop.join(","),
      "askdata.gooseBuiltins": runtimeBuiltins,
      "askdata.disableDefaultBuiltins": runtimeDisableDefaultBuiltins,
      "askdata.llmConfigHash": buildLlmConfigFingerprint(llmConfig),
      "askdata.llmProvider": llmConfig.provider,
      "askdata.llmModel": llmConfig.model,
    },
    User: "1000:1000",
    WorkingDir: "/workspace",
    HostConfig: {
      AutoRemove: false,
      NetworkMode: dockerNetwork,
      Memory: runtimePolicy.memoryBytes,
      MemorySwap: runtimePolicy.memoryBytes,
      NanoCpus: runtimePolicy.nanoCpus,
      PidsLimit: runtimePolicy.pidsLimit,
      ReadonlyRootfs: runtimeReadOnlyRootfs,
      CapDrop: runtimeCapDrop,
      SecurityOpt: runtimeNoNewPrivileges ? ["no-new-privileges:true"] : [],
      Tmpfs: runtimeTmpfs,
      Mounts: [
        {
          Type: "volume",
          Source: `askone-goose-data-${sanitize(runtimeKey)}`,
          Target: sessionStoragePath,
        },
        {
          Type: "volume",
          Source: `askone-goose-config-${sanitize(runtimeKey)}`,
          Target: configStoragePath,
        },
        {
          Type: "volume",
          Source: registeredArtifactsVolume,
          Target: "/data",
          ReadOnly: true,
        },
      ],
    },
  });
}

async function listAskPlusContainers({ userId, all }) {
  return docker(
    "GET",
    buildContainerListPath({ all, dynamicOnly: true, userId }),
  );
}

async function listContainers({ all }) {
  return docker("GET", buildContainerListPath({ all, dynamicOnly: false }));
}

async function findContainerBySession(sessionId) {
  const filters = {
    label: ["askdata.askPlus=true", `askdata.sessionId=${sessionId}`],
  };
  const containers = await docker(
    "GET",
    `/containers/json?all=1&filters=${encodeURIComponent(JSON.stringify(filters))}`,
  );
  if (containers[0]) return containers[0];
  return findContainerByLabelFallback("askdata.sessionId", sessionId);
}

async function findContainerByRuntimeKey(runtimeKey) {
  const filters = {
    label: ["askdata.askPlus=true", `askdata.runtimeKey=${runtimeKey}`],
  };
  const containers = await docker(
    "GET",
    `/containers/json?all=1&filters=${encodeURIComponent(JSON.stringify(filters))}`,
  );
  if (containers[0]) return containers[0];
  return findContainerByLabelFallback("askdata.runtimeKey", runtimeKey);
}

async function findContainerByIdOrName(containerIdOrName) {
  const key = String(containerIdOrName || "").trim();
  if (!key) return null;
  const containers = await listContainers({ all: true });
  return (
    containers.find((container) => {
      const id = String(container.Id || "");
      const names = (container.Names || []).map((name) =>
        String(name || "").replace(/^\//, ""),
      );
      return id === key || id.startsWith(key) || names.includes(key);
    }) || null
  );
}

async function findContainerByLabelFallback(labelName, expectedValue) {
  const containers = await listAskPlusContainers({ all: true });
  return (
    containers.find(
      (container) =>
        String(container.Labels?.[labelName] || "") === String(expectedValue),
    ) || null
  );
}

async function inspectRuntimeImage() {
  const image = await docker(
    "GET",
    `/images/${encodeURIComponent(runtimeImage)}/json`,
  );
  return {
    id: image.Id,
    labels: image.Config?.Labels || {},
  };
}

async function inspectContainer(containerId) {
  return docker("GET", `/containers/${containerId}/json`);
}

async function inspectContainerStats(containerId) {
  return docker("GET", `/containers/${containerId}/stats?stream=false`);
}

async function inspectContainerProcesses(containerId) {
  return docker(
    "GET",
    `/containers/${containerId}/top?ps_args=${encodeURIComponent("auxww")}`,
  );
}

async function readContainerLogs(containerId, tail = 160) {
  const raw = await dockerRawBuffer(
    "GET",
    `/containers/${containerId}/logs?stdout=1&stderr=1&timestamps=1&tail=${Math.min(
      Math.max(tail, 20),
      500,
    )}`,
  );
  return redactSensitiveText(stripDockerLogFrames(raw).trim());
}

async function startContainer(containerId) {
  await docker("POST", `/containers/${containerId}/start`, undefined, [304]);
}

async function stopAndRemove(containerId) {
  await docker(
    "POST",
    `/containers/${containerId}/stop?t=2`,
    undefined,
    [304, 404],
  );
  await docker(
    "DELETE",
    `/containers/${containerId}?force=1`,
    undefined,
    [404],
  );
}

async function recycleIdleContainers() {
  const containers = await listAskPlusContainers({ all: false });
  const now = Date.now();
  await Promise.all(
    containers.map(async (container) => {
      const lastActiveAt = Number(
        container.Labels?.["askdata.lastActiveAt"] || 0,
      );
      const runtimeKey =
        container.Labels?.["askdata.runtimeKey"] ||
        container.Labels?.["askdata.sessionId"];
      const state = runtimeState.get(runtimeKey) || {};
      const activeAt =
        runtimeState.get(runtimeKey)?.lastActiveAt || lastActiveAt;
      const containerIdleTimeoutMs = Number(
        container.Labels?.["askdata.runtimeIdleTimeoutMs"] || idleTimeoutMs,
      );
      const containerPrewarmIdleTimeoutMs = Number(
        container.Labels?.["askdata.runtimePrewarmIdleTimeoutMs"] ||
          prewarmIdleTimeoutMs,
      );
      const timeoutMs =
        state.prewarmed && !state.lastUsedAt
          ? Math.min(containerPrewarmIdleTimeoutMs, containerIdleTimeoutMs)
          : containerIdleTimeoutMs;
      if (timeoutMs <= 0) return;
      if (activeAt && now - activeAt > timeoutMs) {
        await stopAndRemove(container.Id)
          .then(() => {
            runtimeState.delete(runtimeKey);
            logger.info("runtime.recycle_idle", {
              runtimeKey,
              idleMs: now - activeAt,
            });
          })
          .catch((error) => {
            logger.error("runtime.recycle_idle_failed", {
              runtimeKey,
              error,
            });
          });
      }
    }),
  );
}

async function waitForRuntime(name) {
  const endpoint = `http://${name}:3100/health`;
  let lastError;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const response = await fetch(endpoint);
      if (response.ok) return;
      lastError = new Error(`health HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Ask+ runtime 未就绪：${formatError(lastError)}`);
}

function proxyRuntimeRequest({
  req,
  res,
  containerName,
  targetPort,
  targetPath,
}) {
  const queryIndex = req.originalUrl.indexOf("?");
  const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : "";
  const headers = { ...req.headers };
  delete headers.host;
  delete headers.connection;
  delete headers["content-length"];

  let body;
  if (!["GET", "HEAD"].includes(req.method)) {
    if (Buffer.isBuffer(req.body)) {
      body = req.body;
    } else if (req.body !== undefined) {
      body = JSON.stringify(req.body);
      headers["content-type"] = headers["content-type"] || "application/json";
    }
    if (body !== undefined) {
      headers["content-length"] = Buffer.byteLength(body);
    }
  }

  return new Promise((resolve, reject) => {
    const upstream = http.request(
      {
        hostname: containerName,
        port: targetPort,
        method: req.method,
        path: `${targetPath}${query}`,
        headers,
      },
      (upstreamRes) => {
        res.status(upstreamRes.statusCode || 502);
        Object.entries(upstreamRes.headers).forEach(([key, value]) => {
          if (value !== undefined) res.setHeader(key, value);
        });
        upstreamRes.pipe(res);
        upstreamRes.on("end", resolve);
        upstreamRes.on("error", reject);
      },
    );
    upstream.on("error", reject);
    if (body !== undefined) {
      upstream.end(body);
    } else {
      req.pipe(upstream);
    }
  });
}

function docker(method, path, body, acceptedStatuses = []) {
  return dockerRaw(method, path, body, acceptedStatuses).then((data) => {
    if (!data) return {};
    try {
      return JSON.parse(data);
    } catch {
      return data;
    }
  });
}

function dockerRaw(method, path, body, acceptedStatuses = []) {
  return dockerRawBuffer(method, path, body, acceptedStatuses).then((buffer) =>
    buffer.toString("utf8"),
  );
}

function dockerRawBuffer(method, path, body, acceptedStatuses = []) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: dockerSocket,
        method,
        path,
        headers: body ? { "content-type": "application/json" } : undefined,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => {
          chunks.push(Buffer.from(chunk));
        });
        res.on("end", () => {
          const data = Buffer.concat(chunks);
          if (
            (res.statusCode >= 200 && res.statusCode < 300) ||
            acceptedStatuses.includes(res.statusCode)
          ) {
            resolve(data);
            return;
          }
          reject(
            new Error(data.toString("utf8") || `Docker HTTP ${res.statusCode}`),
          );
        });
      },
    );
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function stripDockerLogFrames(buffer) {
  if (!Buffer.isBuffer(buffer)) return String(buffer || "");
  const chunks = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const streamType = buffer[offset];
    const size = buffer.readUInt32BE(offset + 4);
    if (
      ![1, 2].includes(streamType) ||
      size < 0 ||
      offset + 8 + size > buffer.length
    ) {
      return buffer.toString("utf8").replace(/\u0000/g, "");
    }
    chunks.push(buffer.subarray(offset + 8, offset + 8 + size));
    offset += 8 + size;
  }
  return Buffer.concat(chunks).toString("utf8");
}

function summarizeContainerInspect(inspect = {}) {
  if (inspect.error) return inspect;
  return {
    id: inspect.Id,
    name: String(inspect.Name || "").replace(/^\//, ""),
    image: inspect.Config?.Image,
    created: inspect.Created,
    startedAt: inspect.State?.StartedAt,
    finishedAt: inspect.State?.FinishedAt,
    status: inspect.State?.Status,
    running: inspect.State?.Running,
    exitCode: inspect.State?.ExitCode,
    oomKilled: inspect.State?.OOMKilled,
    restartCount: inspect.RestartCount,
    mounts: (inspect.Mounts || []).map((mount) => ({
      type: mount.Type,
      name: mount.Name,
      destination: mount.Destination,
    })),
    networkMode: inspect.HostConfig?.NetworkMode,
    memoryBytes: inspect.HostConfig?.Memory,
    nanoCpus: inspect.HostConfig?.NanoCpus,
    pidsLimit: inspect.HostConfig?.PidsLimit,
    readonlyRootfs: inspect.HostConfig?.ReadonlyRootfs,
    capDrop: inspect.HostConfig?.CapDrop,
    securityOpt: inspect.HostConfig?.SecurityOpt,
    tmpfs: inspect.HostConfig?.Tmpfs,
    user: inspect.Config?.User,
    workingDir: inspect.Config?.WorkingDir,
  };
}

function summarizeContainerStats(stats = {}) {
  if (stats.error) return stats;
  const cpuDelta =
    stats.cpu_stats?.cpu_usage?.total_usage -
    stats.precpu_stats?.cpu_usage?.total_usage;
  const systemDelta =
    stats.cpu_stats?.system_cpu_usage - stats.precpu_stats?.system_cpu_usage;
  const onlineCpus =
    stats.cpu_stats?.online_cpus ||
    stats.cpu_stats?.cpu_usage?.percpu_usage?.length ||
    1;
  const cpuPercent =
    cpuDelta > 0 && systemDelta > 0
      ? Number(((cpuDelta / systemDelta) * onlineCpus * 100).toFixed(2))
      : 0;
  const memoryUsage = stats.memory_stats?.usage || 0;
  const memoryLimit = stats.memory_stats?.limit || 0;
  return {
    read: stats.read,
    cpuPercent,
    memoryUsage,
    memoryLimit,
    memoryPercent: memoryLimit
      ? Number(((memoryUsage / memoryLimit) * 100).toFixed(2))
      : 0,
    pidsCurrent: stats.pids_stats?.current || 0,
    networkRxBytes: sumNetworkStat(stats.networks, "rx_bytes"),
    networkTxBytes: sumNetworkStat(stats.networks, "tx_bytes"),
    blockReadBytes: stats.blkio_stats?.io_service_bytes_recursive
      ?.filter((item) => item.op === "Read")
      .reduce((sum, item) => sum + Number(item.value || 0), 0),
    blockWriteBytes: stats.blkio_stats?.io_service_bytes_recursive
      ?.filter((item) => item.op === "Write")
      .reduce((sum, item) => sum + Number(item.value || 0), 0),
  };
}

function summarizeContainerProcesses(top = {}) {
  if (top.error) return top;
  const titles = top.Titles || [];
  const processes = (top.Processes || []).map((values) => {
    const row = {};
    titles.forEach((title, index) => {
      row[normalizeProcessTitle(title)] = values[index];
    });
    return row;
  });
  return {
    count: processes.length,
    titles,
    items: processes.slice(0, 80),
  };
}

function normalizeProcessTitle(title) {
  const value = String(title || "").toLowerCase();
  if (value === "%cpu") return "cpu";
  if (value === "%mem") return "memory";
  if (value === "command") return "command";
  return value.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function sumNetworkStat(networks = {}, key) {
  return Object.values(networks || {}).reduce(
    (sum, item) => sum + Number(item?.[key] || 0),
    0,
  );
}

function toManagedContainerSummary(container) {
  return toContainerSummary(container, {
    runtimeState,
    runtimeMode,
    idleTimeoutMs,
    prewarmIdleTimeoutMs,
    warmPoolEnabled,
    runtimeMemoryBytes,
    runtimeNanoCpus,
    runtimePidsLimit,
    runtimeReadOnlyRootfs,
    runtimeNoNewPrivileges,
    runtimeCapDrop,
    managerNodeKey,
    managerNodeLabel,
  });
}

function toSessionSummary(container) {
  return toManagedContainerSummary(container);
}

async function buildContainerInspection(container, tail = 160) {
  const [inspect, stats, logs, processes] = await Promise.all([
    inspectContainer(container.Id).catch((error) => ({
      error: formatError(error),
    })),
    inspectContainerStats(container.Id).catch((error) => ({
      error: formatError(error),
    })),
    readContainerLogs(container.Id, tail || 160).catch(
      (error) => `读取容器日志失败：${formatError(error)}`,
    ),
    inspectContainerProcesses(container.Id).catch((error) => ({
      error: formatError(error),
    })),
  ]);
  const summary = toManagedContainerSummary(container);
  const inspectSummary = summarizeContainerInspect(inspect);
  const statsSummary = summarizeContainerStats(stats);
  const processSummary = summarizeContainerProcesses(processes);
  const securityPosture = summary.isDynamic
    ? evaluateContainerSecurityPosture({
        summary,
        inspect: inspectSummary,
      })
    : null;
  const activity = buildRuntimeActivity({
    summary,
    inspect: inspectSummary,
    stats: statsSummary,
    processes: processSummary,
    logs,
  });
  const diagnostics = buildRuntimeDiagnostics({
    summary,
    inspect: inspectSummary,
    stats: statsSummary,
    processes: processSummary,
    logs,
    securityPosture: securityPosture || {},
  });
  return {
    summary,
    inspect: inspectSummary,
    stats: statsSummary,
    processes: processSummary,
    logs,
    activity,
    securityPosture,
    diagnostics,
  };
}

function runtimePolicy() {
  return {
    idleTimeoutMs,
    prewarmIdleTimeoutMs,
    warmPoolEnabled,
    maxContainersPerUser,
    runtimeMemoryBytes,
    runtimeNanoCpus,
    runtimePidsLimit,
    runtimeReadOnlyRootfs,
    runtimeNoNewPrivileges,
    runtimeCapDrop,
    runtimeTmpfs,
  };
}

function evaluateContainerSecurityPosture({ summary = {}, inspect = {} }) {
  const policy = summary.policy || {};
  const capDrop = inspect.capDrop || policy.capDrop || [];
  const checks = [
    {
      key: "non_root_user",
      label: "非 root 用户",
      ok: Boolean(
        inspect.user && inspect.user !== "0" && inspect.user !== "root",
      ),
      detail: inspect.user || "-",
    },
    {
      key: "readonly_rootfs",
      label: "只读根文件系统",
      ok: Boolean(inspect.readonlyRootfs ?? policy.readonlyRootfs),
      detail: String(inspect.readonlyRootfs ?? policy.readonlyRootfs ?? false),
    },
    {
      key: "no_new_privileges",
      label: "禁止提权",
      ok:
        (inspect.securityOpt || []).some((item) =>
          String(item).includes("no-new-privileges:true"),
        ) || Boolean(policy.noNewPrivileges),
      detail:
        (inspect.securityOpt || []).join(",") || String(policy.noNewPrivileges),
    },
    {
      key: "cap_drop_all",
      label: "丢弃 Linux capabilities",
      ok: capDrop.includes("ALL"),
      detail: capDrop.join(",") || "-",
    },
    {
      key: "memory_limit",
      label: "内存限制",
      ok: Number(inspect.memoryBytes || policy.memoryBytes || 0) > 0,
      detail: String(inspect.memoryBytes || policy.memoryBytes || "-"),
    },
    {
      key: "pids_limit",
      label: "Pids 限制",
      ok: Number(inspect.pidsLimit || policy.pidsLimit || 0) > 0,
      detail: String(inspect.pidsLimit || policy.pidsLimit || "-"),
    },
  ];
  const passed = checks.filter((check) => check.ok).length;
  const score = Math.round((passed / checks.length) * 100);
  return {
    status: score >= 90 ? "hardened" : score >= 70 ? "warning" : "unsafe",
    score,
    passed,
    total: checks.length,
    checks,
  };
}

function evaluateRuntimePolicySecurityPosture(policy = {}) {
  return evaluateContainerSecurityPosture({
    summary: {
      policy: {
        memoryBytes: policy.runtimeMemoryBytes,
        pidsLimit: policy.runtimePidsLimit,
        readonlyRootfs: policy.runtimeReadOnlyRootfs,
        noNewPrivileges: policy.runtimeNoNewPrivileges,
        capDrop: policy.runtimeCapDrop,
      },
    },
    inspect: {
      user: "1000:1000",
      memoryBytes: policy.runtimeMemoryBytes,
      pidsLimit: policy.runtimePidsLimit,
      readonlyRootfs: policy.runtimeReadOnlyRootfs,
      securityOpt: policy.runtimeNoNewPrivileges
        ? ["no-new-privileges:true"]
        : [],
      capDrop: policy.runtimeCapDrop,
    },
  });
}

function buildRuntimeDiagnostics({
  summary = {},
  inspect = {},
  stats = {},
  processes = {},
  logs = "",
  securityPosture = {},
}) {
  const warnings = [];
  if (inspect.error) warnings.push({ level: "error", message: inspect.error });
  if (stats.error) warnings.push({ level: "warning", message: stats.error });
  if (processes.error) {
    warnings.push({ level: "warning", message: processes.error });
  }
  if (inspect.oomKilled) {
    warnings.push({ level: "error", message: "容器发生 OOMKilled" });
  }
  if (inspect.exitCode && inspect.exitCode !== 0) {
    warnings.push({
      level: "error",
      message: `容器退出码 ${inspect.exitCode}`,
    });
  }
  if (Number(stats.memoryPercent || 0) >= 90) {
    warnings.push({ level: "warning", message: "内存使用率超过 90%" });
  }
  if (Number(stats.cpuPercent || 0) >= 90) {
    warnings.push({ level: "warning", message: "CPU 使用率超过 90%" });
  }
  const pidsLimit = Number(inspect.pidsLimit || summary.policy?.pidsLimit || 0);
  if (pidsLimit && Number(stats.pidsCurrent || 0) / pidsLimit >= 0.8) {
    warnings.push({ level: "warning", message: "进程数接近 Pids 限制" });
  }
  if (securityPosture.status && securityPosture.status !== "hardened") {
    warnings.push({
      level: "warning",
      message: `安全基线未全部通过：${securityPosture.score || 0} 分`,
    });
  }
  const logSignalCount = countLogSignals(logs);
  if (logSignalCount > 0) {
    warnings.push({
      level: "warning",
      message: `最近日志包含 ${logSignalCount} 条异常信号`,
    });
  }
  return {
    status: warnings.some((item) => item.level === "error")
      ? "error"
      : warnings.length
        ? "warning"
        : "ok",
    warnings,
    processCount: processes.count || 0,
    logSignalCount,
  };
}

function buildRuntimeActivity({
  summary = {},
  inspect = {},
  stats = {},
  processes = {},
  logs = "",
}) {
  const logEvents = parseRuntimeLogEvents(logs, 120);
  const latestLog = logEvents[logEvents.length - 1] || null;
  const latestErrorLog = [...logEvents]
    .reverse()
    .find((event) => event.level === "error");
  const recentErrorLog = isRecentLogEvent(
    latestErrorLog,
    Number(process.env.GOOSE_RUNTIME_LOG_ERROR_ACTIVE_MS || 5 * 60 * 1000),
  );
  const logLevelCounts = countLogEventLevels(logEvents);
  const resourcePressure = summarizeResourcePressure({
    summary,
    inspect,
    stats,
  });
  const processActivity = summarizeProcessActivity(processes);
  const hasInspectError = Boolean(inspect.error);
  const hasRuntimeProbeError = Boolean(stats.error || processes.error);
  const hasCriticalPressure = Object.values(resourcePressure).some(
    (item) => item.status === "critical",
  );
  const hasWarningPressure = Object.values(resourcePressure).some(
    (item) => item.status === "warning",
  );
  const running =
    inspect.running !== undefined
      ? Boolean(inspect.running)
      : summary.state === "running";
  const status = hasInspectError
    ? "error"
    : !running
      ? "exited"
      : (logLevelCounts.error && recentErrorLog) || hasCriticalPressure
        ? "error"
        : logLevelCounts.warning || hasWarningPressure || hasRuntimeProbeError
          ? "warning"
          : latestLog || processActivity.active.length
            ? "active"
            : "idle";

  return {
    status,
    updatedAt: new Date().toISOString(),
    latestLogAt: latestLog?.timestamp || null,
    latestMessage: latestLog?.message || "",
    logLevelCounts,
    resourcePressure,
    processActivity,
    logEvents: logEvents.slice(-80).reverse(),
    order: "newest_first",
  };
}

function isRecentLogEvent(event, activeMs) {
  if (!event?.timestamp || !Number.isFinite(activeMs) || activeMs <= 0) {
    return Boolean(event);
  }
  const time = Date.parse(event.timestamp);
  if (!Number.isFinite(time)) return Boolean(event);
  return Date.now() - time <= activeMs;
}

function parseRuntimeLogEvents(logs, limit = 120) {
  return String(logs || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-limit)
    .map((line, index) => {
      const parsed = parseRuntimeLogLine(line);
      return {
        id: `${parsed.timestamp || "line"}-${index}`,
        ...parsed,
      };
    });
}

function parseRuntimeLogLine(line) {
  const match = String(line || "").match(/^(\d{4}-\d{2}-\d{2}T[^\s]+)\s+(.*)$/);
  const message = redactSensitiveText(match ? match[2] : line).slice(0, 800);
  return {
    timestamp: match ? match[1] : null,
    level: inferLogLevel(message),
    source: inferLogSource(message),
    message,
  };
}

function inferLogLevel(message) {
  const text = String(message || "").toLowerCase();
  if (
    /\b(error|exception|traceback|permission denied|oom|killed|panic|failed|fatal)\b/.test(
      text,
    )
  ) {
    return "error";
  }
  if (/\b(warn|warning|retry|timeout|slow|rate limit)\b/.test(text)) {
    return "warning";
  }
  if (/\b(done|success|finished|completed|listening|started)\b/.test(text)) {
    return "success";
  }
  return "info";
}

function inferLogSource(message) {
  const text = String(message || "").toLowerCase();
  if (/\b(mcp|tool|function call|tools\/call)\b/.test(text)) return "tool";
  if (/\b(sql|query|preview|dashboard|view)\b/.test(text)) return "askdata";
  if (/\b(goose|session|assistant|model|token|compact)\b/.test(text)) {
    return "goose";
  }
  if (/\b(http|server|listening|health|port)\b/.test(text)) return "runtime";
  return "runtime";
}

function countLogEventLevels(events) {
  return events.reduce(
    (counts, event) => ({
      ...counts,
      [event.level]: Number(counts[event.level] || 0) + 1,
    }),
    { error: 0, warning: 0, success: 0, info: 0 },
  );
}

function summarizeResourcePressure({ summary = {}, inspect = {}, stats = {} }) {
  const pidsLimit = Number(inspect.pidsLimit || summary.policy?.pidsLimit || 0);
  const pidsPercent = pidsLimit
    ? Number(((Number(stats.pidsCurrent || 0) / pidsLimit) * 100).toFixed(2))
    : 0;
  return {
    cpu: classifyPressure(Number(stats.cpuPercent || 0), 70, 90),
    memory: classifyPressure(Number(stats.memoryPercent || 0), 70, 90),
    pids: classifyPressure(pidsPercent, 70, 90),
  };
}

function classifyPressure(value, warningAt, criticalAt) {
  return {
    value,
    status:
      value >= criticalAt ? "critical" : value >= warningAt ? "warning" : "ok",
  };
}

function summarizeProcessActivity(processes = {}) {
  const items = (processes.items || []).map((process) => {
    const command = String(
      process.command || process.cmd || process.args || "",
    );
    return {
      pid: process.pid || "",
      cpu: process.cpu || "",
      memory: process.memory || "",
      command,
      kind: inferProcessKind(command),
    };
  });
  return {
    count: processes.count || items.length,
    active: items.filter((item) => item.kind !== "system").slice(0, 12),
  };
}

function inferProcessKind(command) {
  const text = String(command || "").toLowerCase();
  if (!text) return "system";
  if (text.includes("goose")) return "goose";
  if (text.includes("node")) return "node";
  if (text.includes("python")) return "python";
  if (text.includes("curl") || text.includes("wget") || text.includes("http")) {
    return "network";
  }
  if (/\b(bash|sh|zsh)\b/.test(text)) return "shell";
  return "system";
}

function countLogSignals(logs) {
  const matches = String(logs || "").match(
    /\b(error|exception|traceback|permission denied|oom|killed|panic|failed)\b/gi,
  );
  return matches ? matches.length : 0;
}

function redactSensitiveText(value) {
  return String(value || "")
    .replace(
      /\b((?:api[_-]?key|token|secret|password|authorization)\s*[=:]\s*)([^\s'"`]+)/gi,
      "$1[REDACTED]",
    )
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, "$1[REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,})\b/g, "[REDACTED]");
}

function touchRuntime(runtimeKey, options = {}) {
  const now = Date.now();
  const previous = runtimeState.get(runtimeKey) || {};
  runtimeState.set(runtimeKey, {
    ...previous,
    lastActiveAt: now,
    prewarmed:
      options.prewarmed === undefined ? previous.prewarmed : options.prewarmed,
    warmedAt: options.prewarmed && !previous.warmedAt ? now : previous.warmedAt,
    lastUsedAt: options.used ? now : previous.lastUsedAt,
  });
}

function rememberStartupMetrics(runtimeKey, metrics) {
  const previous = runtimeState.get(runtimeKey) || {};
  runtimeState.set(runtimeKey, {
    ...previous,
    lastStartMetrics: {
      ...metrics,
    },
  });
}

function requireValue(value, name) {
  if (value === undefined || value === null || value === "") {
    throw new Error(`${name} is required`);
  }
  return value;
}

function sanitize(value) {
  return String(value)
    .replace(/[^a-zA-Z0-9_.-]/g, "-")
    .slice(0, 48);
}

function normalizeManagerNodeKey(value) {
  return (
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "default"
  );
}

function buildRuntimeKey({ userId, projectId }) {
  return `user-${sanitize(userId)}-project-${sanitize(projectId)}`;
}

function resolveRuntimeKey(payload) {
  if (payload.runtimeKey) return payload.runtimeKey;
  if (payload.userId && payload.projectId) {
    return buildRuntimeKey({
      userId: payload.userId,
      projectId: payload.projectId,
    });
  }
  return "";
}

function parseListEnv(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseTmpfsEnv(value) {
  return String(value || "")
    .split(/,(?=\/)/)
    .map((item) => item.trim())
    .filter(Boolean)
    .reduce((record, item) => {
      const [target, ...options] = item.split(":");
      if (!target) return record;
      return {
        ...record,
        [target]: options.join(":") || "rw,nosuid,size=64m",
      };
    }, {});
}

function formatError(error) {
  return error?.message || String(error || "未知错误");
}

setInterval(() => {
  recycleIdleContainers().catch((error) =>
    logger.error("runtime.recycle_idle_loop_failed", { error }),
  );
}, 30000).unref();

app.listen(port, "0.0.0.0", () => {
  logger.info("server.started", { port });
});
