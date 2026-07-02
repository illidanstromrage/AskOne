export const DYNAMIC_CONTAINER_LABEL = "askdata.askPlus";
export const DYNAMIC_CONTAINER_KIND_LABEL = "askdata.containerKind";

export function buildContainerListPath({
  all = true,
  dynamicOnly = false,
  userId,
} = {}) {
  const base = `/containers/json?all=${all ? "1" : "0"}`;
  if (!dynamicOnly) return base;
  const filters = {
    label: [
      `${DYNAMIC_CONTAINER_LABEL}=true`,
      ...(userId ? [`askdata.userId=${userId}`] : []),
    ],
  };
  return `${base}&filters=${encodeURIComponent(JSON.stringify(filters))}`;
}

export function isDynamicAskOneContainer(containerOrLabels = {}) {
  const labels = containerOrLabels.Labels || containerOrLabels || {};
  return (
    labels[DYNAMIC_CONTAINER_LABEL] === "true" ||
    labels[DYNAMIC_CONTAINER_KIND_LABEL] === "dynamic"
  );
}

export function assertManualStopAllowed(containerOrSummary = {}) {
  const canStop =
    containerOrSummary.canManualStop === true ||
    isDynamicAskOneContainer(containerOrSummary);
  if (canStop) return;
  const error = new Error("只有动态分析容器可以手工停止");
  error.statusCode = 403;
  throw error;
}

export function toContainerSummary(container = {}, options = {}) {
  const labels = container.Labels || {};
  const name = String(container.Names?.[0] || container.Name || "").replace(
    /^\//,
    "",
  );
  const runtimeKey =
    labels["askdata.runtimeKey"] || labels["askdata.sessionId"] || "";
  const isDynamic = isDynamicAskOneContainer(labels);
  const state = options.runtimeState?.get?.(runtimeKey) || {};
  const lastActiveAt = state.lastActiveAt || labels["askdata.lastActiveAt"];
  const lastActiveAtMs = Number(lastActiveAt || 0);
  const policyIdleTimeoutMs = Number(
    labels["askdata.runtimeIdleTimeoutMs"] || options.idleTimeoutMs || 0,
  );
  const policyPrewarmIdleTimeoutMs = Number(
    labels["askdata.runtimePrewarmIdleTimeoutMs"] ||
      options.prewarmIdleTimeoutMs ||
      policyIdleTimeoutMs,
  );
  const runtimeIdleTimeoutMs =
    state.prewarmed && !state.lastUsedAt
      ? Math.min(policyPrewarmIdleTimeoutMs, policyIdleTimeoutMs)
      : policyIdleTimeoutMs;
  const idleRemainingMs =
    runtimeIdleTimeoutMs > 0 && lastActiveAtMs
      ? Math.max(0, runtimeIdleTimeoutMs - (Date.now() - lastActiveAtMs))
      : null;
  const kind = resolveContainerKind({ labels, name, isDynamic });

  return {
    id: container.Id,
    name,
    image: container.Image || "",
    imageId: container.ImageID || "",
    command: container.Command || "",
    created: container.Created,
    createdAt: container.Created
      ? new Date(Number(container.Created) * 1000).toISOString()
      : null,
    kind,
    kindLabel: containerKindLabel(kind),
    isDynamic,
    canInspectLogs: true,
    canManualStop: isDynamic,
    sessionId: labels["askdata.sessionId"],
    gooseSessionId: labels["askdata.gooseSessionId"] || null,
    runtimeKey,
    runtimeManagerNodeKey:
      labels["askdata.runtimeManagerNodeKey"] || options.managerNodeKey || "",
    runtimeManagerNodeLabel:
      labels["askdata.runtimeManagerNodeLabel"] ||
      options.managerNodeLabel ||
      labels["askdata.runtimeManagerNodeKey"] ||
      options.managerNodeKey ||
      "",
    runtimeMode: labels["askdata.runtimeMode"] || options.runtimeMode || "",
    userId: labels["askdata.userId"] || "",
    userEmail: labels["askdata.userEmail"],
    projectId: labels["askdata.projectId"],
    composeProject: labels["com.docker.compose.project"] || "",
    composeService: labels["com.docker.compose.service"] || "",
    lastActiveAt,
    idleRemainingMs,
    idleExpiresAt:
      lastActiveAtMs && idleRemainingMs !== null
        ? new Date(lastActiveAtMs + runtimeIdleTimeoutMs).toISOString()
        : null,
    warmPool: isDynamic
      ? {
          enabled: Boolean(options.warmPoolEnabled),
          prewarmed: Boolean(state.prewarmed && !state.lastUsedAt),
          warmedAt: state.warmedAt
            ? new Date(state.warmedAt).toISOString()
            : null,
          lastUsedAt: state.lastUsedAt
            ? new Date(state.lastUsedAt).toISOString()
            : null,
          startupMetrics: state.lastStartMetrics || null,
        }
      : null,
    state: container.State,
    status: container.Status,
    policy: isDynamic
      ? {
          memoryBytes: Number(
            labels["askdata.runtimeMemoryBytes"] ||
              options.runtimeMemoryBytes ||
              0,
          ),
          nanoCpus: Number(
            labels["askdata.runtimeNanoCpus"] || options.runtimeNanoCpus || 0,
          ),
          pidsLimit: Number(
            labels["askdata.runtimePidsLimit"] || options.runtimePidsLimit || 0,
          ),
          idleTimeoutMs: runtimeIdleTimeoutMs,
          readonlyRootfs:
            labels["askdata.runtimeReadOnlyRootfs"] === "true" ||
            Boolean(options.runtimeReadOnlyRootfs),
          noNewPrivileges:
            labels["askdata.runtimeNoNewPrivileges"] === "true" ||
            Boolean(options.runtimeNoNewPrivileges),
          capDrop: labels["askdata.runtimeCapDrop"]
            ? labels["askdata.runtimeCapDrop"].split(",").filter(Boolean)
            : options.runtimeCapDrop || [],
        }
      : null,
  };
}

function resolveContainerKind({ labels, name, isDynamic }) {
  if (isDynamic) return "dynamic";
  const explicit = String(labels[DYNAMIC_CONTAINER_KIND_LABEL] || "").trim();
  if (explicit) return explicit;
  if (
    labels["com.docker.compose.service"] ||
    labels["com.docker.compose.project"] ||
    /^ask(one|data|native|goose|wren)[-_]/i.test(name)
  ) {
    return "platform";
  }
  return "external";
}

function containerKindLabel(kind) {
  if (kind === "dynamic") return "动态容器";
  if (kind === "platform") return "平台容器";
  return "其他容器";
}
