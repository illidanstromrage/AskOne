import assert from "node:assert/strict";
import test from "node:test";

import {
  assertManualStopAllowed,
  buildContainerListPath,
  toContainerSummary,
} from "./container-inventory.js";

test("lists every Docker container by default instead of only dynamic runtimes", () => {
  assert.equal(buildContainerListPath({ all: true }), "/containers/json?all=1");

  const dynamicOnlyPath = buildContainerListPath({
    all: true,
    dynamicOnly: true,
    userId: "u1",
  });

  assert.match(dynamicOnlyPath, /^\/containers\/json\?all=1&filters=/);
  const filters = JSON.parse(
    decodeURIComponent(dynamicOnlyPath.split("filters=")[1]),
  );
  assert.deepEqual(filters, {
    label: ["askdata.askPlus=true", "askdata.userId=u1"],
  });
});

test("marks dynamic AskOne containers with stop permission and leaves other containers read-only", () => {
  const dynamic = toContainerSummary({
    Id: "dynamic-runtime-1",
    Names: ["/askone-runtime-u1-p23"],
    Image: "wren-askdata-goose:latest",
    State: "running",
    Status: "Up 2 minutes",
    Labels: {
      "askdata.askPlus": "true",
      "askdata.containerKind": "dynamic",
      "askdata.runtimeKey": "user-u1-project-23",
      "askdata.sessionId": "apx_1",
      "askdata.userId": "u1",
      "askdata.userEmail": "u1@example.com",
      "askdata.projectId": "23",
    },
  });
  const platform = toContainerSummary({
    Id: "postgres-1",
    Names: ["/askone-postgres-1"],
    Image: "postgres:16",
    State: "running",
    Status: "Up 1 hour",
    Labels: {
      "com.docker.compose.service": "postgres",
    },
  });

  assert.equal(dynamic.kind, "dynamic");
  assert.equal(dynamic.isDynamic, true);
  assert.equal(dynamic.canManualStop, true);
  assert.equal(platform.kind, "platform");
  assert.equal(platform.isDynamic, false);
  assert.equal(platform.canManualStop, false);
});

test("carries runtime manager node metadata for cross-machine routing", () => {
  const dynamic = toContainerSummary({
    Id: "dynamic-runtime-1",
    Names: ["/askone-runtime-u1-p23"],
    Image: "wren-askdata-goose:latest",
    State: "running",
    Status: "Up 2 minutes",
    Labels: {
      "askdata.askPlus": "true",
      "askdata.containerKind": "dynamic",
      "askdata.runtimeManagerNodeKey": "gpu-a",
      "askdata.runtimeManagerNodeLabel": "GPU 分析节点 A",
    },
  });
  const platform = toContainerSummary(
    {
      Id: "postgres-1",
      Names: ["/askone-postgres-1"],
      Image: "postgres:16",
      State: "running",
      Status: "Up 1 hour",
      Labels: {
        "com.docker.compose.service": "postgres",
      },
    },
    {
      managerNodeKey: "default",
      managerNodeLabel: "默认运行节点",
    },
  );

  assert.equal(dynamic.runtimeManagerNodeKey, "gpu-a");
  assert.equal(dynamic.runtimeManagerNodeLabel, "GPU 分析节点 A");
  assert.equal(platform.runtimeManagerNodeKey, "default");
  assert.equal(platform.runtimeManagerNodeLabel, "默认运行节点");
});

test("allows manual stop only for dynamic AskOne containers", () => {
  assert.doesNotThrow(() =>
    assertManualStopAllowed({
      Labels: { "askdata.askPlus": "true" },
    }),
  );

  assert.throws(
    () =>
      assertManualStopAllowed({
        Labels: { "com.docker.compose.service": "web" },
      }),
    /只有动态分析容器可以手工停止/,
  );
});
