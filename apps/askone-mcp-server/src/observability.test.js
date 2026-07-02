import assert from "node:assert/strict";
import test from "node:test";

import {
  buildLogRecord,
  normalizeTraceId,
  recordHttpMetric,
  redactLogFields,
  renderPrometheusMetrics,
} from "./observability.js";

test("normalizeTraceId normalizes incoming trace headers", () => {
  assert.equal(normalizeTraceId(" req mcp/1 "), "req-mcp-1");
  assert.equal(normalizeTraceId("::::"), "");
  assert.equal(normalizeTraceId("x".repeat(120)).length, 80);
});

test("buildLogRecord redacts MCP execution secrets", () => {
  const record = buildLogRecord({
    service: "askone-mcp-server",
    level: "warn",
    event: "tool.error",
    fields: {
      tool: "python",
      artifactDownloadHeaders: {
        authorization: "Bearer secret",
        "x-correlation-id": "trace-1",
      },
    },
  });

  assert.equal(record.service, "askone-mcp-server");
  assert.equal(record.tool, "python");
  assert.equal(record.artifactDownloadHeaders.authorization, "[redacted]");
  assert.equal(record.artifactDownloadHeaders["x-correlation-id"], "trace-1");
});

test("redactLogFields keeps primitive observability fields intact", () => {
  assert.deepEqual(
    redactLogFields({
      correlationId: "trace-1",
      requestId: "req-1",
      apiKey: "secret",
    }),
    {
      correlationId: "trace-1",
      requestId: "req-1",
      apiKey: "[redacted]",
    },
  );
});

test("renderPrometheusMetrics exposes MCP HTTP status and latency metrics", () => {
  const registry = {};
  recordHttpMetric({
    registry,
    service: "askone-mcp-server",
    method: "POST",
    path: "/mcp",
    statusCode: 202,
    durationMs: 75,
  });

  const metrics = renderPrometheusMetrics({
    registry,
    service: "askone-mcp-server",
  });

  assert.match(
    metrics,
    /askone_http_requests_total\{service="askone-mcp-server",method="POST",path="\/mcp",status="202"\} 1/,
  );
  assert.match(
    metrics,
    /askone_http_request_duration_ms_bucket\{service="askone-mcp-server",method="POST",path="\/mcp",le="100"\} 1/,
  );
});
