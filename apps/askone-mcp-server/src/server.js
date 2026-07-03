import express from "express";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createRequestLogMiddleware,
  createServiceLogger,
  normalizeTraceId,
  renderPrometheusMetrics,
} from "./observability.js";

const app = express();
const logger = createServiceLogger({ service: "askone-mcp-server" });
const port = Number(process.env.PORT || 3300);
const webMcpEndpoint = (
  process.env.ASKONE_WEB_MCP_ENDPOINT ||
  process.env.ASKDATA_MCP_ENDPOINT ||
  "http://web:3000/api/internal/mcp"
).replace(/\/$/, "");
const webArtifactEndpoint = (
  process.env.ASKONE_WEB_ARTIFACT_ENDPOINT ||
  webMcpEndpoint.replace(
    /\/api\/internal\/mcp(?:\/tools\/call)?$/,
    "/api/internal/artifacts/register",
  )
).replace(/\/$/, "");
const LOCAL_DEV_INTERNAL_TOKEN = "local-dev-mcp-token";
const isLocalEnvironment = () =>
  process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
const readInternalToken = () => {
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
const internalToken = readInternalToken();
const pythonBin = process.env.ASKDATA_PYTHON_BIN || "python3";
const artifactsRoot =
  process.env.ASKDATA_ARTIFACTS_DIR || "/tmp/askdata-artifacts";
const workspaceRoot = process.env.ASKDATA_WORKSPACE_ROOT || "/workspace";
const skillCatalogRoot =
  process.env.ASKONE_SKILL_CATALOG_DIR || "/opt/askone-skills";
const executionSource =
  process.env.ASKDATA_EXECUTION_SOURCE || "askone-mcp-server";
const DEFAULT_TOOL_TIMEOUT_MS = 15 * 60 * 1000;
const pythonTimeoutMs = Number(
  process.env.ASKDATA_PYTHON_TIMEOUT_MS || DEFAULT_TOOL_TIMEOUT_MS,
);
const pythonMaxCodeBytes = Number(
  process.env.ASKDATA_PYTHON_MAX_CODE_BYTES || 128000,
);
const deckRunnerTemplateUrl = new URL(
  "./pptMasterDeckRunner.py",
  import.meta.url,
);
const defaultPptMasterRunnerPath = fileURLToPath(
  new URL(
    "../vendor/ppt-master/skills/ppt-master/scripts/svg_to_pptx.py",
    import.meta.url,
  ),
);
const pptMasterRunnerPath =
  process.env.ASKDATA_PPT_MASTER_RUNNER || defaultPptMasterRunnerPath;

const tools = [
  {
    name: "metadata",
    description:
      "List and search verified AskOne data models, fields, business names, and table references for the current project. Always call this before writing SQL.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string" },
        compact: { type: "boolean" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "query",
    description:
      "Execute a read-only SELECT/WITH SQL query against the current AskOne project datasource. Use only verified model and field identifiers from metadata, a current tool result, or user-provided data. Do not probe guessed columns such as *_code, *_symbol, or *_name; when business labels are unclear, call metadata first or use one small SELECT * preview to inspect actual fields.",
    inputSchema: {
      type: "object",
      properties: {
        sql: { type: "string" },
        limit: { type: "number" },
      },
      required: ["sql"],
    },
  },
  {
    name: "business_terms",
    description: "Read project business terms, metric definitions, and rules.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "sql_examples",
    description:
      "Read approved natural-language-to-SQL examples for the project.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "python",
    description:
      "Run Python inside the current Goose project container to calculate, analyze, model, visualize, parse files, or create artifacts including charts, Excel, and Word. Submit one complete, self-contained script on every call; do not send partial patches, notebook-style fragments, or only the line that failed. Common runtime aliases such as pd, np, plt, sns, json, os, and Path are bootstrapped for convenience, but explicit imports are still recommended for clarity. If Python fails, inspect the error and retry at most once with a full corrected script; after another failure, stop and explain the concrete error. Supports data science workflows such as cleaning, statistics, regression, classification, clustering, decision trees/random forests, forecasting, model evaluation, feature importance, PDF text extraction, image processing, and OCR when the relevant data is provided. PPT generation must use the registered presentation.deck tool instead of this Python tool; do not import python-pptx or write PPTX files here. Matplotlib is preconfigured for non-interactive rendering and common Chinese fonts; prefer matplotlib.font_manager for font discovery and do not use subprocess or shell font-listing commands. Preinstalled packages include pandas, numpy, scipy, scikit-learn, statsmodels, matplotlib, plotly, seaborn, pillow, openpyxl for XLSX/XLSM, xlrd for legacy XLS, python-docx, and pypdfium2; pdfplumber, opencv-python-headless, tesserocr, and pytesseract are available when their offline wheels are bundled in the runtime image. For OCR, prefer tesserocr because it binds Tesseract directly; use pytesseract as a compatibility fallback only when tesserocr is unavailable or fails. Write output files to ASKDATA_OUTPUT_DIR so AskOne can register them as downloadable artifacts.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string" },
        inputData: { type: "object" },
      },
      required: ["code"],
    },
  },
  {
    name: "deck",
    description:
      "Generate PPTX inside the current Goose project container through the registered AskOne presentation.deck provider. Use this when the user asks for PPT, PPTX, PowerPoint, slides, 演示文稿, or 幻灯片. sourceText is required and should be authored by the model from the user's intent: include the task goal, necessary conversation context, verified data/source or SQL rationale, sample rows or actual values when data was queried, source field identifiers alongside user-facing labels for queried columns, user-required business keys/metrics/dates that must appear in the deck, key numbers, conclusions, and slide priorities; do not call this with only a title, generic template text, table names, field names, or schema-only summaries. When the deck should reuse charts/images already generated in the conversation, pass them through sourceArtifacts with localPath/filename/mimeType, and include their role in sourceText. The returned execution spec must lead to a downloadable .pptx artifact.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        sourceText: { type: "string" },
        sourceArtifactIds: {
          type: "array",
          items: { type: "string" },
        },
        sourceArtifacts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              artifactId: { type: "string" },
              filename: { type: "string" },
              mimeType: { type: "string" },
              kind: { type: "string" },
              localPath: { type: "string" },
              role: { type: "string" },
              caption: { type: "string" },
            },
          },
        },
        templateArtifactId: { type: "string" },
      },
      required: ["sourceText"],
    },
  },
  {
    name: "superset.auth.exchange",
    description:
      "Verify that AskOne can authenticate to the configured Superset API. Use this before creating Superset charts when credentials or connectivity are uncertain.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "superset.dataset.resolve",
    description:
      "Resolve the configured Superset dataset or database target for a report SQL. Returns datasetId/databaseId that downstream Superset tools should use.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "number" },
        datasetId: { type: "number" },
        databaseId: { type: "number" },
        sql: { type: "string" },
      },
    },
  },
  {
    name: "superset.sql.validate",
    description:
      "Validate that SQL intended for Superset report creation is read-only SELECT/WITH SQL and return the normalized SQL.",
    inputSchema: {
      type: "object",
      properties: {
        sql: { type: "string" },
      },
      required: ["sql"],
    },
  },
  {
    name: "superset.chart.create",
    description:
      "Create a Superset chart from validated read-only SQL using the configured Superset dataset. Prefer validating and previewing SQL through AskOne before calling this.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "number" },
        sql: { type: "string" },
        chartType: { type: "string" },
        chartTitle: { type: "string" },
      },
      required: ["sql", "chartType", "chartTitle"],
    },
  },
  {
    name: "superset.dashboard.create",
    description: "Create a Superset dashboard and return its id and URL.",
    inputSchema: {
      type: "object",
      properties: {
        dashboardTitle: { type: "string" },
        title: { type: "string" },
      },
    },
  },
  {
    name: "superset.dashboard.add_chart",
    description:
      "Attach an existing Superset chart to an existing Superset dashboard.",
    inputSchema: {
      type: "object",
      properties: {
        dashboardId: { type: "number" },
        chartId: { type: "number" },
      },
      required: ["dashboardId", "chartId"],
    },
  },
  {
    name: "superset.dashboard.get",
    description: "Read a Superset dashboard by id and return its API payload and URL.",
    inputSchema: {
      type: "object",
      properties: {
        dashboardId: { type: "number" },
      },
      required: ["dashboardId"],
    },
  },
];

app.use(createRequestLogMiddleware({ service: "askone-mcp-server", logger }));
app.use(express.json({ limit: "16mb" }));

app.get("/metrics", (_req, res) => {
  res
    .type("text/plain; version=0.0.4; charset=utf-8")
    .send(renderPrometheusMetrics({ service: "askone-mcp-server" }));
});

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "askone-mcp-server",
    webMcpEndpoint,
    webArtifactEndpoint,
    pythonBin,
    artifactsRoot,
    workspaceRoot,
    skillCatalogRoot,
    executionSource,
  });
});

app.post("/workspace/ensure", async (req, res) => {
  try {
    assertToken(req);
    const workspace = await ensureWorkspaceDirectory(req.body || {});
    res.json({ ok: true, ...workspace });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
});

app.post("/artifacts/download", async (req, res) => {
  try {
    assertToken(req);
    const result = await downloadWorkspaceArtifact(req.body || {});
    res.json({ ok: true, ...result });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
});

app.get(["/mcp", "/"], (_req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write(": askone mcp ready\n\n");
  res.end();
});

app.post(["/mcp", "/"], async (req, res) => {
  try {
    assertToken(req);
    const body = req.body;
    const result = Array.isArray(body)
      ? (await Promise.all(body.map((item) => handleRpc(req, item)))).filter(
          Boolean,
        )
      : await handleRpc(req, body);
    if (!result) {
      res.status(202).end();
      return;
    }
    res.status(200).json(result);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: formatError(error) });
  }
});

async function handleRpc(req, message) {
  const method = String(message?.method || "");
  const id = message?.id;
  if (method === "initialize") {
    return jsonRpc(id, {
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "askone", version: "0.1.0" },
      instructions:
        "AskOne project-scoped data and artifact tools. Do not invent schemas. Use metadata before query. For complex, ambiguous, high-cardinality, export, report, PPT, or machine-learning tasks, work progressively: verify scope and sample/count first, summarize progress, then ask the user to confirm the next expensive stage before continuing. Use askdata.python for Word/Excel/chart/calculation/statistics/machine-learning work, and use presentation.deck for PPT/PPTX. Register or return generated artifacts instead of leaving files in temporary directories.",
    });
  }
  if (method === "tools/list") {
    return jsonRpc(id, {
      tools: await listProjectTools(req, message.params || {}),
    });
  }
  if (method === "tools/call") {
    return jsonRpc(id, await callTool(req, message.params || {}));
  }
  if (method === "notifications/initialized") return null;
  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}

async function callTool(req, params) {
  const name = normalizeToolName(params.name);
  const args = params.arguments || {};
  const projectId = readProjectId(req, params, args);
  const effectiveArgs = enrichArgsContext(req, args, projectId);
  let policyResult;
  try {
    policyResult = await assertProjectToolPolicy({
      tool: name,
      args: effectiveArgs,
      projectId,
    });
    const data =
      name === "askdata.python"
        ? await callPythonTool({
            req,
            args: effectiveArgs,
            projectId,
            policyResult,
          })
        : name === "presentation.deck"
          ? await callDeckTool({
              req,
              args: effectiveArgs,
              projectId,
              policyResult,
            })
          : await callWebMcpTool({
              tool: name,
              args: effectiveArgs,
              projectId,
              policyResult,
            });
    const structuredContent = {
      ok: true,
      data,
      governance: policyResult?.governance,
    };
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(structuredContent, null, 2),
        },
      ],
      structuredContent,
    };
  } catch (error) {
    const structuredContent = {
      ok: false,
      error: formatError(error),
      governance: policyResult?.governance || error?.governance,
    };
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(structuredContent),
        },
      ],
      structuredContent,
    };
  }
}

async function listProjectTools(req, params = {}) {
  const projectId = readProjectId(req, params, {});
  if (!Number.isFinite(projectId)) return [];

  const requestedToolNames = readRequestedToolNames(req, params);
  const requestedSet = requestedToolNames.length
    ? new Set(requestedToolNames)
    : null;
  const effectiveArgs = enrichArgsContext(req, {}, projectId);
  const checks = await Promise.all(
    tools.map(async (tool) => {
      const internalTool = normalizeToolName(tool.name);
      if (requestedSet && !requestedSet.has(internalTool)) return null;
      try {
        await assertProjectToolPolicy({
          tool: internalTool,
          args: effectiveArgs,
          projectId,
        });
        return tool;
      } catch {
        return null;
      }
    }),
  );
  return checks.filter(Boolean);
}

function enrichArgsContext(req, args, projectId) {
  const headerRoles = readHeader(req, "x-askdata-user-roles")
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
  const queryRoles = readQuery(req, "roles")
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
  return {
    ...args,
    context: {
      ...(args.context || {}),
      projectId,
      userId:
        args.context?.userId ||
        readHeader(req, "x-askdata-user-id") ||
        readQuery(req, "userId"),
      userEmail:
        args.context?.userEmail ||
        readHeader(req, "x-askdata-user-email") ||
        readQuery(req, "userEmail"),
      roles: Array.isArray(args.context?.roles)
        ? args.context.roles
        : headerRoles.length
          ? headerRoles
          : queryRoles,
    },
  };
}

function readRequestedToolNames(req, params = {}) {
  return String(
    req.query.tools ||
      params.tools ||
      readHeader(req, "x-askdata-enabled-tools") ||
      "",
  )
    .split(",")
    .map((name) => {
      const trimmed = name.trim();
      if (!trimmed) return "";
      try {
        return normalizeToolName(trimmed);
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

async function callWebMcpTool({ tool, args, projectId, policyResult }) {
  if (!Number.isFinite(projectId)) {
    throw new Error("projectId is required");
  }
  const timeoutMs = policyTimeoutMs(policyResult);
  const response = await fetchWithTimeout(
    `${webMcpEndpoint}/tools/call`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${internalToken}`,
        ...askdataForwardHeaders(args),
      },
      body: JSON.stringify({
        tool,
        arguments: {
          ...args,
          context: {
            ...(args.context || {}),
            projectId,
          },
        },
        question: args.question || "",
      }),
    },
    timeoutMs,
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      body.error || body.message || `Web MCP HTTP ${response.status}`,
    );
    error.statusCode = response.status;
    error.governance = body.governance;
    throw error;
  }
  return body;
}

function askdataForwardHeaders(args = {}) {
  const context = args.context || {};
  const headers = {};
  if (context.userId) headers["x-askdata-user-id"] = String(context.userId);
  if (context.userEmail) {
    headers["x-askdata-user-email"] = String(context.userEmail);
  }
  if (Array.isArray(context.roles) && context.roles.length) {
    headers["x-askdata-user-roles"] = context.roles.join(",");
  }
  return headers;
}

function normalizePythonOutputPaths(code) {
  let rewritten = String(code || "");
  const original = rewritten;
  const artifactPathExtensions =
    "csv|tsv|doc|docx|xls|xlsx|xlsm|ppt|pptx|png|jpe?g|svg|pdf|html|htm";
  rewritten = rewritten.replace(
    new RegExp(
      `(["'])((?:/workspace/sessions|/tmp)(?:/[^/"'\\n\\r]+)*/([^/"'\\n\\r]+\\.(?:${artifactPathExtensions})))\\1`,
      "gi",
    ),
    (_match, _quote, _fullPath, filename) =>
      `os.path.join(os.environ["ASKDATA_OUTPUT_DIR"], ${JSON.stringify(filename)})`,
  );
  rewritten = rewritten.replace(
    /(["'])\/var\/askone\/output\/([^"'\n\r]+)\1/g,
    (_match, _quote, filename) =>
      `os.path.join(os.environ["ASKDATA_OUTPUT_DIR"], ${JSON.stringify(filename)})`,
  );
  rewritten = rewritten.replace(
    /(["'])\/var\/askone\/output\1/g,
    'os.environ["ASKDATA_OUTPUT_DIR"]',
  );
  if (
    rewritten !== original &&
    !/(^|\n)\s*(import\s+os\b|from\s+os\s+import\b)/.test(rewritten)
  ) {
    rewritten = `import os\n${rewritten}`;
  }
  return rewritten;
}

async function callPythonTool({ req, args, projectId, policyResult }) {
  if (!Number.isFinite(projectId)) {
    throw new Error("projectId is required");
  }
  const policy = policyResult.policy || {};
  const effectiveTimeoutMs = clampNumber(
    policy.timeoutMs,
    pythonTimeoutMs,
    1000,
    pythonTimeoutMs,
  );
  const maxArtifactBytes =
    clampNumber(policy.maxArtifactSizeMb, 16, 1, 128) * 1024 * 1024;
  const code = normalizePythonOutputPaths(String(args.code || "").trim());
  if (!code) throw new Error("askdata.python code is required");
  assertSafePythonCode(code);

  const sessionId = sanitizePathSegment(
    args.sessionId ||
      req.headers["x-askdata-session-id"] ||
      req.query.sessionId ||
      "session",
  );
  const runId = crypto.randomBytes(6).toString("hex");
  const outputDir = path.join(artifactsRoot, sessionId, runId);
  await fs.mkdir(outputDir, { recursive: true });

  const scriptPath = path.join(outputDir, "script.py");
  const inputPath = path.join(outputDir, "input.json");
  await fs.writeFile(inputPath, JSON.stringify(args.inputData || {}, null, 2));
  await fs.writeFile(scriptPath, buildPythonExecutionCode(code));

  const { stdout, stderr } = await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: effectiveTimeoutMs,
    pptEngine: normalizePresentationEngine(
      readHeader(req, "x-askdata-ppt-engine") || args.pptEngine,
    ),
  });
  const artifacts = await registerCollectedArtifacts({
    req,
    projectId,
    sessionId,
    runId,
    outputDir,
    artifacts: await collectArtifacts(outputDir, { maxArtifactBytes }),
  });
  return {
    stdout,
    stderr,
    artifacts,
    outputDir,
  };
}

async function callDeckTool({ req, args, projectId, policyResult }) {
  if (!Number.isFinite(projectId)) {
    throw new Error("projectId is required");
  }
  const policy = policyResult.policy || {};
  const effectiveTimeoutMs = clampNumber(
    policy.timeoutMs,
    pythonTimeoutMs,
    1000,
    Math.max(pythonTimeoutMs, 600000),
  );
  const maxArtifactBytes =
    clampNumber(policy.maxArtifactSizeMb, 16, 1, 128) * 1024 * 1024;
  const sessionId = sanitizePathSegment(
    args.sessionId ||
      req.headers["x-askdata-session-id"] ||
      req.query.sessionId ||
      "session",
  );
  const runId = crypto.randomBytes(6).toString("hex");
  const outputDir = path.join(artifactsRoot, sessionId, runId);
  await fs.mkdir(outputDir, { recursive: true });

  const scriptPath = path.join(outputDir, "deck.py");
  const inputPath = path.join(outputDir, "input.json");
  const sourceText = assertDeckSourceText(
    args.sourceText || args.markdown || args.prompt || "",
  );
  const pptEngine = normalizePresentationEngine(
    args.pptEngine || readHeader(req, "x-askdata-ppt-engine"),
  );
  await fs.writeFile(
    inputPath,
    JSON.stringify(
      {
        title: args.title || "AskOne PPT",
        sourceText,
        sourceArtifactIds: normalizeDeckSourceArtifactIds(
          args.sourceArtifactIds,
        ),
        sourceArtifacts: normalizeDeckSourceArtifacts(args.sourceArtifacts),
      },
      null,
      2,
    ),
  );
  await fs.writeFile(scriptPath, buildDeckPythonCode());

  const { stdout, stderr } = await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: effectiveTimeoutMs,
    pptEngine,
  });
  const artifacts = await registerCollectedArtifacts({
    req,
    projectId,
    sessionId,
    runId,
    outputDir,
    toolName: "presentation.deck",
    artifacts: await collectArtifacts(outputDir, { maxArtifactBytes }),
  });
  const deckSummary = parseDeckStdout(stdout);
  return {
    route: {
      toolId: "presentation.deck",
      provider: policyResult?.governance?.providerName || pptEngine,
      adapter: "ppt_master_svg_runner",
    },
    execution: {
      slides: deckSummary.slides,
      runner: deckSummary.runner,
      stderr: stderr ? stderr.slice(0, 2000) : "",
    },
    artifacts,
  };
}

function assertDeckSourceText(value) {
  const text = String(value || "").trim();
  if (text.replace(/\s+/g, "").length < 80) {
    throw new Error(
      "presentation.deck sourceText 过短：请先根据用户意图整理任务目标、必要会话上下文、数据来源/口径、关键数据和结论后再生成 PPT。",
    );
  }
  if (
    !/(意图|任务|目标|会话|用户要求|上下文|数据|SQL|查询|结果|表格|指标|结论|洞察|建议|输出|brief|analysis|context)/i.test(
      text,
    )
  ) {
    throw new Error(
      "presentation.deck sourceText 信息不足：必须包含用户意图、必要上下文、数据口径、关键结论或演示重点，不能只传标题或模板描述。",
    );
  }
  return text;
}

function normalizeDeckSourceArtifactIds(value) {
  return Array.isArray(value)
    ? value.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 20)
    : [];
}

function normalizeDeckSourceArtifacts(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const filename = String(item.filename || item.name || "").trim();
      const mimeType = String(item.mimeType || item.mime || "").trim();
      const localPath = String(item.localPath || item.path || "").trim();
      const artifactId = String(item.artifactId || item.id || "").trim();
      if (!localPath && !artifactId) return null;
      return {
        id: artifactId || undefined,
        artifactId: artifactId || undefined,
        filename: filename || artifactId || "artifact",
        mimeType,
        kind: String(item.kind || "").trim(),
        localPath: localPath || undefined,
        role: String(item.role || "").trim(),
        caption: String(item.caption || "").trim(),
      };
    })
    .filter(Boolean)
    .slice(0, 20);
}

function parseDeckStdout(stdout) {
  const text = String(stdout || "").trim();
  try {
    const parsed = JSON.parse(text);
    return {
      slides: Number(parsed.slides || 0),
      runner: String(parsed.runner || ""),
    };
  } catch {
    return { slides: 0, runner: "" };
  }
}

function buildDeckPythonCode() {
  return fsSync.readFileSync(deckRunnerTemplateUrl, "utf8");
}

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(number, min), max);
}

async function assertProjectToolPolicy({ tool, args, projectId }) {
  const response = await fetchWithTimeout(
    `${webMcpEndpoint}/policy/check`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${internalToken}`,
        ...askdataForwardHeaders(args),
      },
      body: JSON.stringify({
        tool,
        arguments: {
          context: {
            ...(args.context || {}),
            projectId,
          },
        },
      }),
    },
    30000,
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.allowed === false) {
    const error = new Error(
      body.reason ||
        body.error ||
        body.message ||
        `Project tool policy blocked ${tool}`,
    );
    error.statusCode = response.status;
    error.governance = body.governance;
    throw error;
  }
  return body;
}

function policyTimeoutMs(policyResult = {}) {
  return clampNumber(
    policyResult?.governance?.timeoutMs || policyResult?.policy?.timeoutMs,
    DEFAULT_TOOL_TIMEOUT_MS,
    1000,
    DEFAULT_TOOL_TIMEOUT_MS,
  );
}

async function fetchWithTimeout(
  url,
  options = {},
  timeoutMs = DEFAULT_TOOL_TIMEOUT_MS,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(`工具执行超过项目策略超时时间 ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function registerCollectedArtifacts({
  req,
  projectId,
  sessionId,
  runId,
  outputDir,
  toolName = "askdata.python",
  artifacts,
}) {
  if (!artifacts.length) return artifacts;
  const userId =
    readHeader(req, "x-askdata-user-id") || readQuery(req, "userId");
  const userEmail =
    readHeader(req, "x-askdata-user-email") || readQuery(req, "userEmail");
  return Promise.all(
    artifacts.map(async (artifact, artifactIndex) => {
      try {
        const response = await fetch(webArtifactEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${internalToken}`,
          },
          body: JSON.stringify({
            projectId,
            userId,
            userEmail,
            sessionId,
            kind: artifact.kind,
            filename: artifact.filename,
            mimeType: artifact.mimeType,
            contentBase64: artifact.contentBase64,
            metadata: {
              source: executionSource,
              tool: toolName,
              runId,
              outputDir,
              artifactIndex,
            },
          }),
        });
        const registered = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(
            registered.error ||
              registered.message ||
              `Artifact register HTTP ${response.status}`,
          );
        }
        const { contentBase64, ...artifactRef } = artifact;
        return {
          ...artifactRef,
          id: registered.id || registered.artifactId,
          artifactId: registered.artifactId || registered.id,
          downloadUrl: registered.downloadUrl,
          storageBackend: registered.storageBackend,
          registered: true,
        };
      } catch (error) {
        return {
          ...artifact,
          registered: false,
          registrationError: formatError(error),
        };
      }
    }),
  );
}

function assertSafePythonCode(code) {
  const bytes = Buffer.byteLength(code, "utf8");
  if (bytes > pythonMaxCodeBytes) {
    throw new Error(
      `askdata.python code is too large: ${bytes} bytes, limit ${pythonMaxCodeBytes}`,
    );
  }
  const rules = [
    {
      pattern:
        /\bimport\s+(subprocess|socket|ftplib|paramiko|requests|httpx|urllib)\b/,
      reason: "禁止导入系统、网络或文件批量操作模块",
    },
    {
      pattern:
        /\bfrom\s+(subprocess|socket|ftplib|paramiko|requests|httpx|urllib)\b\s+import\b/,
      reason: "禁止导入系统、网络或文件批量操作模块",
    },
    {
      pattern: /\b(eval|exec|compile|__import__|input|breakpoint)\s*\(/,
      reason: "禁止动态执行和交互输入",
    },
    {
      pattern:
        /\b(os\.system|os\.popen|subprocess\.|socket\.|shutil\.rmtree|shutil\.move|shutil\.copytree|shutil\.copyfile|shutil\.copy2|shutil\.copy)\b/,
      reason: "禁止系统命令、网络连接和危险文件操作",
    },
    {
      pattern: /(^|\s)(pip|conda|curl|wget|nc|ssh|scp)\s+/,
      reason: "禁止安装依赖、下载外部内容或建立远程连接",
    },
  ];
  const matched = rules.find((rule) => rule.pattern.test(code));
  if (matched) {
    throw new Error(`askdata.python 安全检查未通过：${matched.reason}`);
  }
}

function buildPythonExecutionCode(code) {
  return [
    [
      "# AskOne runtime bootstrap: make generated charts readable in Chinese.",
      "try:",
      "    import os",
      "    import json",
      "    from pathlib import Path",
      "    os.environ.setdefault('MPLBACKEND', 'Agg')",
      "    os.environ.setdefault('MPLCONFIGDIR', os.path.join(os.environ.get('ASKDATA_OUTPUT_DIR', '.'), '.matplotlib'))",
      "    try:",
      "        import numpy as np",
      "    except Exception:",
      "        pass",
      "    try:",
      "        import pandas as pd",
      "    except Exception:",
      "        pass",
      "    try:",
      "        import seaborn as sns",
      "    except Exception:",
      "        pass",
      "    try:",
      "        import matplotlib",
      "        matplotlib.use('Agg', force=True)",
      "        from matplotlib import font_manager",
      "        import matplotlib.pyplot as plt",
      "        from matplotlib.figure import Figure",
      "        candidates = [",
      "            'Noto Sans CJK SC', 'Noto Sans CJK JP', 'Noto Sans CJK TC',",
      "            'Noto Sans SC', 'Source Han Sans SC', 'WenQuanYi Micro Hei',",
      "            'Microsoft YaHei', 'SimHei', 'Arial Unicode MS', 'DejaVu Sans'",
      "        ]",
      "        font_files = [",
      "            '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',",
      "            '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',",
      "        ]",
      "        def _askone_pick_cjk_font():",
      "            available = {font.name for font in font_manager.fontManager.ttflist}",
      "            for name in candidates:",
      "                if name in available:",
      "                    return name",
      "            for font_file in font_files:",
      "                if os.path.exists(font_file):",
      "                    try:",
      "                        font_manager.fontManager.addfont(font_file)",
      "                        return font_manager.FontProperties(fname=font_file).get_name()",
      "                    except Exception:",
      "                        pass",
      "            return None",
      "        def _askone_apply_cjk_font():",
      "            selected = _askone_pick_cjk_font()",
      "            if selected:",
      "                plt.rcParams['font.family'] = 'sans-serif'",
      "                plt.rcParams['font.sans-serif'] = [selected, 'Noto Sans CJK SC', 'Noto Sans CJK JP', 'DejaVu Sans']",
      "                plt.rcParams['font.serif'] = [selected, 'Noto Serif CJK SC', 'DejaVu Serif']",
      "            plt.rcParams['axes.unicode_minus'] = False",
      "        _askone_apply_cjk_font()",
      "        _askone_original_pyplot_savefig = plt.savefig",
      "        def _askone_pyplot_savefig(*args, **kwargs):",
      "            _askone_apply_cjk_font()",
      "            return _askone_original_pyplot_savefig(*args, **kwargs)",
      "        plt.savefig = _askone_pyplot_savefig",
      "        _askone_original_figure_savefig = Figure.savefig",
      "        def _askone_figure_savefig(self, *args, **kwargs):",
      "            _askone_apply_cjk_font()",
      "            return _askone_original_figure_savefig(self, *args, **kwargs)",
      "        Figure.savefig = _askone_figure_savefig",
      "    except Exception:",
      "        pass",
      "except Exception:",
      "    pass",
      "",
    ].join("\n"),
    code,
  ].join("\n");
}

function execPython({
  scriptPath,
  outputDir,
  inputPath,
  timeoutMs,
  pptEngine = "presentation.deck",
}) {
  return new Promise((resolve, reject) => {
    execFile(
      pythonBin,
      [scriptPath],
      {
        timeout: timeoutMs || pythonTimeoutMs,
        maxBuffer: 1024 * 1024 * 4,
        cwd: outputDir,
        env: {
          ...process.env,
          ASKDATA_OUTPUT_DIR: outputDir,
          ASKDATA_INPUT_JSON: inputPath,
          ASKDATA_PPT_ENGINE: pptEngine,
          ASKDATA_PPT_MASTER_RUNNER: pptMasterRunnerPath,
          MPLCONFIGDIR: path.join(outputDir, ".matplotlib"),
          MPLBACKEND: "Agg",
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            new Error(
              [
                error.message,
                stdout ? `stdout:\n${stdout}` : "",
                stderr ? `stderr:\n${stderr}` : "",
              ]
                .filter(Boolean)
                .join("\n\n"),
            ),
          );
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });
}

async function collectArtifacts(outputDir, options = {}) {
  const entries = await fs.readdir(outputDir, { withFileTypes: true });
  const artifacts = [];
  let totalBytes = 0;
  const maxArtifactBytes = Number(options.maxArtifactBytes || 16 * 1024 * 1024);
  for (const entry of entries) {
    if (artifacts.length >= 12) break;
    if (
      !entry.isFile() ||
      ["script.py", "deck.py", "input.json"].includes(entry.name) ||
      path.extname(entry.name).toLowerCase() === ".py"
    ) {
      continue;
    }
    const filePath = path.join(outputDir, entry.name);
    const stat = await fs.stat(filePath);
    if (stat.size > maxArtifactBytes) continue;
    if (totalBytes + stat.size > maxArtifactBytes) continue;
    const content = await fs.readFile(filePath);
    totalBytes += stat.size;
    artifacts.push({
      filename: entry.name,
      mimeType: guessMimeType(entry.name),
      kind: inferArtifactKind(entry.name),
      size: stat.size,
      contentBase64: content.toString("base64"),
    });
  }
  return artifacts;
}

function readProjectId(req, params, args) {
  const value =
    req.query.projectId ||
    req.headers["x-askdata-project-id"] ||
    params.projectId ||
    args.projectId ||
    args.context?.projectId;
  const projectId = Number(value);
  return Number.isFinite(projectId) ? projectId : NaN;
}

function readHeader(req, name) {
  const value = req.headers[String(name).toLowerCase()];
  if (Array.isArray(value)) return String(value[0] || "");
  return String(value || "");
}

function readQuery(req, name) {
  const value = req.query?.[name];
  if (Array.isArray(value)) return String(value[0] || "");
  return String(value || "");
}

function normalizePresentationEngine(value) {
  const text = String(value || "").trim();
  const normalized = text.toLowerCase();
  if (
    !normalized ||
    normalized === "ppt-master" ||
    normalized === "python-pptx" ||
    normalized === "deck" ||
    normalized === "presentation.deck"
  ) {
    return "presentation.deck";
  }
  return text;
}

function normalizeToolName(name) {
  const value = String(name || "");
  if (value === "metadata" || value === "askdata.metadata")
    return "askdata.metadata";
  if (value === "query" || value === "askdata.query") return "askdata.query";
  if (value === "business_terms" || value === "askdata.business_terms") {
    return "askdata.business_terms";
  }
  if (value === "sql_examples" || value === "askdata.sql_examples") {
    return "askdata.sql_examples";
  }
  if (value === "python" || value === "askdata.python") return "askdata.python";
  if (value === "deck" || value === "presentation.deck")
    return "presentation.deck";
  if (value.startsWith("superset.")) return value;
  throw new Error(`Unknown tool: ${name}`);
}

function getBearerToken(req) {
  const authorization = String(req.headers.authorization || "");
  return authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : "";
}

function assertToken(req) {
  if (!internalToken) return;
  if (getBearerToken(req) !== internalToken) {
    const error = new Error("MCP token invalid");
    error.statusCode = 401;
    throw error;
  }
}

function jsonRpc(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function sanitizePathSegment(value) {
  return String(value || "unknown")
    .replace(/[^a-zA-Z0-9_.-]/g, "-")
    .replace(/^\.+-?/, "")
    .slice(0, 120);
}

async function ensureWorkspaceDirectory({ cwd, sessionId, skills } = {}) {
  const root = path.resolve(workspaceRoot);
  const requested = cwd
    ? path.resolve(String(cwd))
    : path.join(root, "sessions", sanitizePathSegment(sessionId || "session"));
  if (requested !== root && !requested.startsWith(`${root}${path.sep}`)) {
    const error = new Error(
      "workspace cwd must stay under ASKDATA_WORKSPACE_ROOT",
    );
    error.statusCode = 400;
    throw error;
  }
  await fs.mkdir(requested, { recursive: true });
  if (sessionId) {
    await fs.mkdir(path.join(artifactsRoot, sanitizePathSegment(sessionId)), {
      recursive: true,
    });
  }
  const skillCount = Array.isArray(skills)
    ? await syncWorkspaceSkills(requested, skills)
    : undefined;
  return {
    cwd: requested,
    ...(skillCount === undefined ? {} : { skillCount }),
  };
}

function resolveChildPath(rootValue, ...segments) {
  const root = path.resolve(rootValue);
  const resolved = path.resolve(root, ...segments);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    const error = new Error("resolved path must stay under root");
    error.statusCode = 400;
    throw error;
  }
  return resolved;
}

function sanitizeSkillName(value) {
  return String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_.:-]/g, "-")
    .replace(/^[.:-]+/, "")
    .slice(0, 120);
}

function compactSkillText(value, maxBytes = 32000) {
  const text = String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  return Buffer.byteLength(text, "utf8") > maxBytes
    ? text.slice(0, maxBytes)
    : text;
}

async function readCatalogSkill(skillName) {
  const skillFile = resolveChildPath(
    skillCatalogRoot,
    sanitizePathSegment(skillName),
    "SKILL.md",
  );
  return fs.readFile(skillFile, "utf8");
}

async function syncWorkspaceSkills(cwd, skills) {
  const workspaceSkillsRoot = resolveChildPath(cwd, ".agents", "skills");
  await fs.rm(workspaceSkillsRoot, { recursive: true, force: true });
  await fs.mkdir(workspaceSkillsRoot, { recursive: true });

  let count = 0;
  const seen = new Set();
  for (const skill of skills) {
    const name = sanitizeSkillName(skill?.name);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const targetDir = resolveChildPath(
      workspaceSkillsRoot,
      sanitizePathSegment(name),
    );
    const rawContent = skill?.content
      ? String(skill.content)
      : await readCatalogSkill(name);
    const content = compactSkillText(rawContent).trim();
    if (!content) continue;
    await fs.mkdir(targetDir, { recursive: true });
    await fs.writeFile(path.join(targetDir, "SKILL.md"), `${content}\n`);
    count += 1;
  }
  return count;
}

function resolveWorkspaceDownloadPath({
  workspaceRoot: rootValue = workspaceRoot,
  cwd,
  sessionId,
  artifactId,
  filename,
} = {}) {
  const root = path.resolve(rootValue);
  const requested = cwd
    ? path.resolve(String(cwd))
    : path.join(root, "sessions", sanitizePathSegment(sessionId || "session"));
  if (requested !== root && !requested.startsWith(`${root}${path.sep}`)) {
    const error = new Error(
      "workspace cwd must stay under ASKDATA_WORKSPACE_ROOT",
    );
    error.statusCode = 400;
    throw error;
  }
  const ext = path.extname(String(filename || "")).slice(0, 20);
  const base = sanitizePathSegment(artifactId || path.basename(filename || ""));
  const directory = path.join(requested, ".askone-attachments");
  const target = path.join(directory, `${base || "artifact"}${ext}`);
  return { directory, path: target };
}

function normalizeTraceHeader(value) {
  return normalizeTraceId(value);
}

function readHeaderValue(headers, name) {
  const found = Object.entries(headers || {}).find(
    ([key]) => key.toLowerCase() === name.toLowerCase(),
  );
  return found ? found[1] : "";
}

function readCorrelationHeaders(headers = {}) {
  const correlationId = normalizeTraceHeader(
    readHeaderValue(headers, "x-correlation-id"),
  );
  const requestId = normalizeTraceHeader(
    readHeaderValue(headers, "x-request-id"),
  );
  return {
    ...(correlationId ? { correlationId } : {}),
    ...(requestId ? { requestId } : {}),
  };
}

function normalizeMimeType(value) {
  return String(value || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}

function bufferStartsWith(buffer, bytes) {
  if (!Buffer.isBuffer(buffer) || buffer.length < bytes.length) return false;
  return bytes.every((byte, index) => buffer[index] === byte);
}

function bufferLooksLikeHtml(buffer) {
  const sample = buffer
    .toString("utf8", 0, Math.min(buffer.length, 512))
    .trim();
  return /^<!doctype\s+html/i.test(sample) || /^<html[\s>]/i.test(sample);
}

function validateDownloadedArtifact({
  buffer,
  filename,
  mimeType,
  responseContentType,
}) {
  const expectedMimeType = normalizeMimeType(
    mimeType || guessMimeType(filename),
  );
  const responseMimeType = normalizeMimeType(responseContentType);
  const returnedHtml =
    responseMimeType === "text/html" || bufferLooksLikeHtml(buffer);

  if (returnedHtml && expectedMimeType !== "text/html") {
    const error = new Error(
      `artifact download returned HTML instead of ${expectedMimeType || "file"}`,
    );
    error.statusCode = 502;
    throw error;
  }

  const signatureChecks = {
    "image/png": () =>
      bufferStartsWith(
        buffer,
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      ),
    "image/jpeg": () => bufferStartsWith(buffer, [0xff, 0xd8, 0xff]),
    "image/gif": () =>
      bufferStartsWith(buffer, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
      bufferStartsWith(buffer, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
    "application/pdf": () => bufferStartsWith(buffer, [0x25, 0x50, 0x44, 0x46]),
    "application/msword": () =>
      bufferStartsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0]),
    "application/vnd.ms-excel": () =>
      bufferStartsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0]),
    "application/vnd.ms-powerpoint": () =>
      bufferStartsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0]),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": () =>
      bufferStartsWith(buffer, [0x50, 0x4b, 0x03, 0x04]),
    "application/vnd.ms-excel.sheet.macroenabled.12": () =>
      bufferStartsWith(buffer, [0x50, 0x4b, 0x03, 0x04]),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      () => bufferStartsWith(buffer, [0x50, 0x4b, 0x03, 0x04]),
    "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      () => bufferStartsWith(buffer, [0x50, 0x4b, 0x03, 0x04]),
  };

  const check = signatureChecks[expectedMimeType];
  if (check && !check()) {
    const error = new Error(
      `artifact download did not match expected ${expectedMimeType}`,
    );
    error.statusCode = 502;
    throw error;
  }
}

async function downloadWorkspaceArtifact({
  cwd,
  sessionId,
  artifactId,
  filename,
  mimeType,
  artifactDownloadUrl,
  artifactDownloadHeaders,
} = {}) {
  const url = String(artifactDownloadUrl || "").trim();
  if (!url) {
    const error = new Error("artifactDownloadUrl is required");
    error.statusCode = 400;
    throw error;
  }
  const target = resolveWorkspaceDownloadPath({
    cwd,
    sessionId,
    artifactId,
    filename,
  });
  await fs.mkdir(target.directory, { recursive: true });
  const headers =
    artifactDownloadHeaders && typeof artifactDownloadHeaders === "object"
      ? Object.fromEntries(
          Object.entries(artifactDownloadHeaders).map(([key, value]) => [
            key,
            String(value),
          ]),
        )
      : {};
  const trace = readCorrelationHeaders(headers);
  const response = await fetchWithTimeout(
    url,
    { method: "GET", headers },
    Number(
      process.env.ASKDATA_ARTIFACT_DOWNLOAD_TIMEOUT_MS ||
        DEFAULT_TOOL_TIMEOUT_MS,
    ),
  );
  if (!response.ok) {
    const error = new Error(`artifact download HTTP ${response.status}`);
    error.statusCode = response.status;
    throw error;
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  validateDownloadedArtifact({
    buffer,
    filename,
    mimeType,
    responseContentType: response.headers.get("content-type"),
  });
  await fs.writeFile(target.path, buffer);
  return {
    path: target.path,
    directory: target.directory,
    size: buffer.length,
    mimeType: mimeType || guessMimeType(filename || target.path),
    ...trace,
  };
}

function guessMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".csv") return "text/csv";
  if (ext === ".tsv") return "text/tab-separated-values";
  if (ext === ".xls") return "application/vnd.ms-excel";
  if (ext === ".xlsx") {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  if (ext === ".xlsm") {
    return "application/vnd.ms-excel.sheet.macroEnabled.12";
  }
  if (ext === ".ppt") return "application/vnd.ms-powerpoint";
  if (ext === ".pptx") {
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  }
  if (ext === ".doc") return "application/msword";
  if (ext === ".docx") {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".html") return "text/html";
  if (ext === ".json") return "application/json";
  return "application/octet-stream";
}

function inferArtifactKind(filename) {
  const ext = path.extname(filename).toLowerCase().replace(".", "");
  if (["png", "jpg", "jpeg", "svg"].includes(ext)) return "image";
  if (["csv", "tsv"].includes(ext)) return ext;
  if (["xls", "xlsx", "xlsm"].includes(ext)) return ext;
  if (["ppt", "pptx"].includes(ext)) return ext;
  if (["doc", "docx"].includes(ext)) return ext;
  if (ext === "html") return "html";
  return "file";
}

function formatError(error) {
  return error?.message || String(error || "unknown error");
}

if (process.env.ASKONE_MCP_NO_LISTEN !== "1") {
  app.listen(port, () => {
    logger.info("server.started", { port });
  });
}

export {
  assertDeckSourceText,
  assertSafePythonCode,
  buildDeckPythonCode,
  buildPythonExecutionCode,
  downloadWorkspaceArtifact,
  ensureWorkspaceDirectory,
  execPython,
  guessMimeType,
  inferArtifactKind,
  normalizePythonOutputPaths,
  readCorrelationHeaders,
  resolveWorkspaceDownloadPath,
  tools,
};
