import assert from "node:assert/strict";
import test from "node:test";

import {
  buildLogRecord,
  normalizeTraceId,
  recordHttpMetric,
  redactLogFields,
  renderPrometheusMetrics,
} from "./observability.js";

test("normalizeTraceId keeps compact trace identifiers safe for logs and headers", () => {
  assert.equal(normalizeTraceId(" trace:ask+1/unsafe "), "trace:ask-1-unsafe");
  assert.equal(normalizeTraceId("..bad..id.."), "bad-id");
  assert.equal(normalizeTraceId("x".repeat(120)).length, 80);
});

test("buildLogRecord emits structured JSON-safe fields and redacts secrets", () => {
  const record = buildLogRecord({
    service: "goose-manager",
    level: "info",
    event: "runtime.start",
    fields: {
      runtimeKey: "runtime-1",
      authorization: "Bearer secret",
      nested: { apiKey: "secret-key", ok: true },
    },
  });

  assert.equal(record.service, "goose-manager");
  assert.equal(record.level, "info");
  assert.equal(record.event, "runtime.start");
  assert.equal(record.runtimeKey, "runtime-1");
  assert.equal(record.authorization, "[redacted]");
  assert.equal(record.nested.apiKey, "[redacted]");
  assert.equal(record.nested.ok, true);
  assert.match(record.ts, /^\d{4}-\d{2}-\d{2}T/);
});

test("redactLogFields handles arrays and error objects without leaking token fields", () => {
  const fields = redactLogFields({
    token: "abc",
    errors: [new Error("boom"), { password: "pw" }],
  });

  assert.equal(fields.token, "[redacted]");
  assert.equal(fields.errors[0].message, "boom");
  assert.equal(fields.errors[1].password, "[redacted]");
});

test("renderPrometheusMetrics exposes HTTP counters and duration buckets", () => {
  const registry = {};
  recordHttpMetric({
    registry,
    service: "goose-manager",
    method: "GET",
    path: "/health",
    statusCode: 200,
    durationMs: 42,
  });
  recordHttpMetric({
    registry,
    service: "goose-manager",
    method: "GET",
    path: "/health",
    statusCode: 500,
    durationMs: 1200,
  });

  const metrics = renderPrometheusMetrics({
    registry,
    service: "goose-manager",
  });

  assert.match(
    metrics,
    /askone_http_requests_total\{service="goose-manager",method="GET",path="\/health",status="200"\} 1/,
  );
  assert.match(
    metrics,
    /askone_http_requests_total\{service="goose-manager",method="GET",path="\/health",status="500"\} 1/,
  );
  assert.match(
    metrics,
    /askone_http_request_duration_ms_count\{service="goose-manager",method="GET",path="\/health"\} 2/,
  );
});
