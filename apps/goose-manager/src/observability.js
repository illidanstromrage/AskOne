import crypto from "node:crypto";

const SECRET_FIELD_PATTERN =
  /authorization|api[-_]?key|token|secret|password|credential|cookie/i;
const HTTP_DURATION_BUCKETS_MS = [
  50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000, 60000, 300000, 900000,
];
const defaultMetricsRegistry = {};

function normalizeTraceId(value) {
  return String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_.:-]+/g, "-")
    .replace(/[_.:-]{2,}/g, "-")
    .replace(/^[_.:-]+|[_.:-]+$/g, "")
    .slice(0, 80);
}

function createTraceId() {
  return `req_${Date.now().toString(36)}_${crypto
    .randomBytes(5)
    .toString("hex")}`;
}

function redactLogFields(value, key = "") {
  if (SECRET_FIELD_PATTERN.test(key)) return "[redacted]";
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      ...(value.code ? { code: value.code } : {}),
      ...(value.statusCode ? { statusCode: value.statusCode } : {}),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactLogFields(item));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([field, fieldValue]) => [
        field,
        redactLogFields(fieldValue, field),
      ]),
    );
  }
  return value;
}

function buildLogRecord({
  service,
  level = "info",
  event,
  fields = {},
  timestamp = new Date(),
}) {
  return {
    ts: timestamp.toISOString(),
    service,
    level,
    event,
    ...redactLogFields(fields),
  };
}

function createServiceLogger({ service, writer = console }) {
  const write = (level, event, fields = {}) => {
    const record = buildLogRecord({ service, level, event, fields });
    const line = JSON.stringify(record);
    if (level === "error") {
      writer.error(line);
      return;
    }
    if (level === "warn") {
      writer.warn(line);
      return;
    }
    writer.log(line);
  };
  return {
    log: write,
    debug: (event, fields) => write("debug", event, fields),
    info: (event, fields) => write("info", event, fields),
    warn: (event, fields) => write("warn", event, fields),
    error: (event, fields) => write("error", event, fields),
  };
}

function readHeader(req, name) {
  return req.get?.(name) || req.headers?.[name.toLowerCase()] || "";
}

function metricMap(registry, key) {
  registry[key] ||= new Map();
  return registry[key];
}

function incrementMetric(map, labels, amount = 1) {
  const key = JSON.stringify(labels);
  const current = map.get(key) || { labels, value: 0 };
  current.value += amount;
  map.set(key, current);
}

function observeMetric(map, labels, value) {
  const key = JSON.stringify(labels);
  const current = map.get(key) || { labels, count: 0, sum: 0, buckets: {} };
  current.count += 1;
  current.sum += value;
  HTTP_DURATION_BUCKETS_MS.forEach((bucket) => {
    if (value <= bucket)
      current.buckets[bucket] = (current.buckets[bucket] || 0) + 1;
  });
  current.buckets["+Inf"] = (current.buckets["+Inf"] || 0) + 1;
  map.set(key, current);
}

function normalizeMetricPath(reqOrPath) {
  if (typeof reqOrPath === "string") return reqOrPath.split("?")[0] || "/";
  const routePath = reqOrPath.route?.path;
  if (typeof routePath === "string") return routePath;
  if (Array.isArray(routePath)) return routePath.join(",");
  return (
    String(reqOrPath.originalUrl || reqOrPath.url || "/").split("?")[0] || "/"
  );
}

function recordHttpMetric({
  registry = defaultMetricsRegistry,
  service,
  method,
  path,
  statusCode,
  durationMs,
}) {
  const normalizedPath = normalizeMetricPath(path);
  incrementMetric(metricMap(registry, "httpRequests"), {
    service,
    method: String(method || "UNKNOWN").toUpperCase(),
    path: normalizedPath,
    status: String(statusCode || 0),
  });
  observeMetric(
    metricMap(registry, "httpDurationMs"),
    {
      service,
      method: String(method || "UNKNOWN").toUpperCase(),
      path: normalizedPath,
    },
    Number(durationMs || 0),
  );
}

function escapeMetricLabel(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n");
}

function formatLabels(labels) {
  return Object.entries(labels)
    .map(([key, value]) => `${key}="${escapeMetricLabel(value)}"`)
    .join(",");
}

function renderPrometheusMetrics({
  registry = defaultMetricsRegistry,
  service,
  extraLines = [],
} = {}) {
  const lines = [
    "# HELP askone_http_requests_total Total HTTP requests by service, method, path and status.",
    "# TYPE askone_http_requests_total counter",
  ];
  for (const item of metricMap(registry, "httpRequests").values()) {
    if (service && item.labels.service !== service) continue;
    lines.push(
      `askone_http_requests_total{${formatLabels(item.labels)}} ${item.value}`,
    );
  }
  lines.push(
    "# HELP askone_http_request_duration_ms HTTP request duration in milliseconds.",
    "# TYPE askone_http_request_duration_ms histogram",
  );
  for (const item of metricMap(registry, "httpDurationMs").values()) {
    if (service && item.labels.service !== service) continue;
    [...HTTP_DURATION_BUCKETS_MS, "+Inf"].forEach((bucket) => {
      lines.push(
        `askone_http_request_duration_ms_bucket{${formatLabels({
          ...item.labels,
          le: bucket,
        })}} ${item.buckets[bucket] || 0}`,
      );
    });
    lines.push(
      `askone_http_request_duration_ms_sum{${formatLabels(item.labels)}} ${item.sum}`,
      `askone_http_request_duration_ms_count{${formatLabels(item.labels)}} ${item.count}`,
    );
  }
  lines.push(...extraLines);
  return `${lines.join("\n")}\n`;
}

function createRequestLogMiddleware({ service, logger }) {
  const activeLogger = logger || createServiceLogger({ service });
  return (req, res, next) => {
    const startedAt = Date.now();
    const requestId =
      normalizeTraceId(readHeader(req, "x-request-id")) || createTraceId();
    const correlationId =
      normalizeTraceId(readHeader(req, "x-correlation-id")) || requestId;
    req.observability = { correlationId, requestId };
    res.setHeader("x-correlation-id", correlationId);
    res.setHeader("x-request-id", requestId);
    res.on("finish", () => {
      const durationMs = Date.now() - startedAt;
      recordHttpMetric({
        service,
        method: req.method,
        path: normalizeMetricPath(req),
        statusCode: res.statusCode,
        durationMs,
      });
      activeLogger.info("http.request", {
        correlationId,
        requestId,
        method: req.method,
        path: req.originalUrl || req.url,
        statusCode: res.statusCode,
        durationMs,
        userAgent: readHeader(req, "user-agent"),
      });
    });
    next();
  };
}

export {
  buildLogRecord,
  createRequestLogMiddleware,
  createServiceLogger,
  normalizeTraceId,
  recordHttpMetric,
  redactLogFields,
  renderPrometheusMetrics,
};
