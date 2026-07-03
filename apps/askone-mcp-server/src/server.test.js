import assert from "node:assert/strict";
import { execFile as execFileCallback } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

process.env.ASKONE_MCP_NO_LISTEN = "1";
const workspaceRootForTests = await fs.mkdtemp(
  path.join(os.tmpdir(), "askone-workspace-"),
);
const artifactsRootForTests = await fs.mkdtemp(
  path.join(os.tmpdir(), "askone-artifacts-"),
);
const skillCatalogRootForTests = await fs.mkdtemp(
  path.join(os.tmpdir(), "askone-skill-catalog-"),
);
process.env.ASKDATA_WORKSPACE_ROOT = workspaceRootForTests;
process.env.ASKDATA_ARTIFACTS_DIR = artifactsRootForTests;
process.env.ASKONE_SKILL_CATALOG_DIR = skillCatalogRootForTests;

const execFileAsync = promisify(execFileCallback);

const {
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
  tools,
  readCorrelationHeaders,
  resolveWorkspaceDownloadPath,
} = await import("./server.js");

test("python tool description gives tesserocr priority with pytesseract fallback", () => {
  const pythonTool = tools.find((tool) => tool.name === "python");

  assert.ok(pythonTool);
  assert.match(pythonTool.description, /tesserocr/);
  assert.match(pythonTool.description, /pytesseract/);
  assert.match(pythonTool.description, /prefer tesserocr/i);
  assert.match(pythonTool.description, /fallback/i);
});

test("python tool description requires complete scripts and routes PPT to deck", () => {
  const pythonTool = tools.find((tool) => tool.name === "python");

  assert.ok(pythonTool);
  assert.match(pythonTool.description, /complete, self-contained script/i);
  assert.match(pythonTool.description, /do not send partial patches/i);
  assert.match(pythonTool.description, /pd, np, plt, sns, json, os, and Path/);
  assert.match(pythonTool.description, /retry at most once/i);
  assert.match(
    pythonTool.description,
    /PPT generation must use the registered presentation\.deck tool/i,
  );
  assert.match(pythonTool.description, /do not import python-pptx/i);
});

test("query tool description prevents guessed field probing", () => {
  const queryTool = tools.find((tool) => tool.name === "query");

  assert.ok(queryTool);
  assert.match(queryTool.description, /verified model and field identifiers/i);
  assert.match(queryTool.description, /Do not probe guessed columns/i);
  assert.match(queryTool.description, /\*_symbol/);
});

test("superset tools expose the report creation chain", () => {
  const names = tools.map((tool) => tool.name);

  assert.deepEqual(
    [
      "superset.auth.exchange",
      "superset.dataset.resolve",
      "superset.sql.validate",
      "superset.chart.create",
      "superset.dashboard.create",
      "superset.dashboard.add_chart",
      "superset.dashboard.get",
    ].filter((name) => names.includes(name)),
    [
      "superset.auth.exchange",
      "superset.dataset.resolve",
      "superset.sql.validate",
      "superset.chart.create",
      "superset.dashboard.create",
      "superset.dashboard.add_chart",
      "superset.dashboard.get",
    ],
  );
  const chartTool = tools.find((tool) => tool.name === "superset.chart.create");
  assert.ok(chartTool);
  assert.deepEqual(chartTool.inputSchema.required, [
    "sql",
    "chartType",
    "chartTitle",
  ]);
});

test("deck tool description requires verified evidence beyond schema summaries", () => {
  const deckTool = tools.find((tool) => tool.name === "deck");

  assert.ok(deckTool);
  assert.match(deckTool.description, /sample rows or actual values/i);
  assert.match(deckTool.description, /source field identifiers/i);
  assert.match(deckTool.description, /sourceArtifacts/i);
  assert.match(
    deckTool.description,
    /user-required business keys\/metrics\/dates/i,
  );
  assert.match(deckTool.description, /schema-only summaries/i);
});

test("deck generation uses the external runner without a legacy inline PPT template", async () => {
  const serverSource = await fs.readFile(
    new URL("./server.js", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(serverSource, /buildLegacyDeckPythonCode/);
  assert.match(buildDeckPythonCode(), /ppt-master-project/);
});

test("workspace ensure creates per-session directories under the runtime workspace", async () => {
  const ensured = await ensureWorkspaceDirectory({
    sessionId: "apx_session_1",
  });

  assert.equal(
    ensured.cwd,
    path.join(workspaceRootForTests, "sessions", "apx_session_1"),
  );
  assert.equal(
    await fs
      .stat(path.join(workspaceRootForTests, "sessions", "apx_session_1"))
      .then((stat) => stat.isDirectory()),
    true,
  );
  assert.equal(
    await fs
      .stat(path.join(artifactsRootForTests, "apx_session_1"))
      .then((stat) => stat.isDirectory()),
    true,
  );
});

test("workspace ensure materializes enabled skills into the session scope", async () => {
  const catalogSkillDir = path.join(
    skillCatalogRootForTests,
    "askone-data-analyst",
  );
  await fs.mkdir(catalogSkillDir, { recursive: true });
  await fs.writeFile(
    path.join(catalogSkillDir, "SKILL.md"),
    [
      "---",
      "name: askone-data-analyst",
      "description: Use when AskOne analyzes project data.",
      "---",
      "",
      "# Data Analyst",
    ].join("\n"),
  );
  const cwd = path.join(workspaceRootForTests, "sessions", "skill_scope");

  const ensured = await ensureWorkspaceDirectory({
    cwd,
    sessionId: "skill_scope",
    skills: [
      { name: "askone-data-analyst", source: "catalog" },
      {
        name: "custom-risk-review",
        description: "Use when the project asks for custom risk review.",
        content: [
          "---",
          "name: custom-risk-review",
          "description: Use when the project asks for custom risk review.",
          "---",
          "",
          "# Custom Risk Review",
          "",
          "Always call out risk assumptions.",
        ].join("\n"),
      },
    ],
  });

  assert.equal(ensured.skillCount, 2);
  assert.match(
    await fs.readFile(
      path.join(cwd, ".agents", "skills", "askone-data-analyst", "SKILL.md"),
      "utf8",
    ),
    /# Data Analyst/,
  );
  assert.match(
    await fs.readFile(
      path.join(cwd, ".agents", "skills", "custom-risk-review", "SKILL.md"),
      "utf8",
    ),
    /Always call out risk assumptions/,
  );
});

test("workspace ensure removes stale session skills before syncing current config", async () => {
  const cwd = path.join(workspaceRootForTests, "sessions", "skill_scope_clean");
  await ensureWorkspaceDirectory({
    cwd,
    sessionId: "skill_scope_clean",
    skills: [
      {
        name: "custom-old",
        description: "Use when old rules apply.",
        content:
          "---\nname: custom-old\ndescription: Use when old rules apply.\n---\n\n# Old",
      },
    ],
  });

  const ensured = await ensureWorkspaceDirectory({
    cwd,
    sessionId: "skill_scope_clean",
    skills: [
      {
        name: "custom-new",
        description: "Use when new rules apply.",
        content:
          "---\nname: custom-new\ndescription: Use when new rules apply.\n---\n\n# New",
      },
    ],
  });

  assert.equal(ensured.skillCount, 1);
  await assert.rejects(
    () =>
      fs.stat(path.join(cwd, ".agents", "skills", "custom-old", "SKILL.md")),
    /ENOENT/,
  );
  assert.equal(
    await fs
      .stat(path.join(cwd, ".agents", "skills", "custom-new", "SKILL.md"))
      .then((stat) => stat.isFile()),
    true,
  );
});

test("workspace ensure rejects paths outside the runtime workspace", async () => {
  await assert.rejects(
    () => ensureWorkspaceDirectory({ cwd: "/tmp/outside-askone" }),
    /workspace cwd must stay under/,
  );
});

test("resolveWorkspaceDownloadPath keeps downloads under the workspace cwd", () => {
  const cwd = path.join(workspaceRootForTests, "sessions", "s1");

  const result = resolveWorkspaceDownloadPath({
    workspaceRoot: workspaceRootForTests,
    cwd,
    artifactId: "../artifact/with/slash",
    filename: "../../unsafe.csv",
  });

  assert.equal(result.directory, path.join(cwd, ".askone-attachments"));
  assert.equal(
    result.path,
    path.join(cwd, ".askone-attachments", "artifact-with-slash.csv"),
  );
});

test("resolveWorkspaceDownloadPath rejects cwd outside workspace root", () => {
  assert.throws(
    () =>
      resolveWorkspaceDownloadPath({
        workspaceRoot: workspaceRootForTests,
        cwd: "/tmp/outside",
        artifactId: "art_1",
        filename: "data.csv",
      }),
    /workspace cwd must stay under ASKDATA_WORKSPACE_ROOT/,
  );
});

test("readCorrelationHeaders normalizes artifact download trace headers", () => {
  assert.deepEqual(
    readCorrelationHeaders({
      "x-correlation-id": " trace-runtime-1 ",
      "X-Request-Id": " req-runtime-1 ",
      authorization: "Bearer secret",
    }),
    {
      correlationId: "trace-runtime-1",
      requestId: "req-runtime-1",
    },
  );
});

test("artifact download rejects HTML for non-HTML artifacts", async () => {
  const originalFetch = globalThis.fetch;
  const cwd = await fs.mkdtemp(path.join(workspaceRootForTests, "sessions-"));
  globalThis.fetch = async () =>
    new Response("<!doctype html><html><body>login</body></html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });

  try {
    for (const item of [
      {
        artifactId: "art_png_html",
        filename: "chart.png",
        mimeType: "image/png",
      },
      {
        artifactId: "art_csv_html",
        filename: "data.csv",
        mimeType: "text/csv",
      },
      {
        artifactId: "art_file_html",
        filename: "upload.bin",
        mimeType: "application/octet-stream",
      },
    ]) {
      await assert.rejects(
        () =>
          downloadWorkspaceArtifact({
            cwd,
            sessionId: "s-html",
            ...item,
            artifactDownloadUrl: `http://web.local/api/artifacts/${item.artifactId}`,
          }),
        /returned HTML instead of/,
      );
      await assert.rejects(
        () =>
          fs.stat(
            path.join(
              cwd,
              ".askone-attachments",
              `${item.artifactId}${path.extname(item.filename)}`,
            ),
          ),
        /ENOENT/,
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("execPython passes PPT engine without relying on request scope", async () => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "askone-python-"));
  const scriptPath = path.join(outputDir, "script.py");
  const inputPath = path.join(outputDir, "input.json");
  await fs.writeFile(
    scriptPath,
    "import os\nprint(os.environ.get('ASKDATA_PPT_ENGINE'))\n",
  );
  await fs.writeFile(inputPath, "{}");

  const result = await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: 5000,
    pptEngine: "acme-deck-renderer",
  });

  assert.equal(result.stdout.trim(), "acme-deck-renderer");
});

test("python execution bootstrap configures Chinese-friendly matplotlib defaults", async (t) => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "askone-fonts-"));
  const scriptPath = path.join(outputDir, "script.py");
  const inputPath = path.join(outputDir, "input.json");
  const code = buildPythonExecutionCode(
    [
      "import json, os",
      "print(json.dumps({",
      "    'mpl_backend': os.environ.get('MPLBACKEND'),",
      "    'mpl_config_dir': os.environ.get('MPLCONFIGDIR'),",
      "}, ensure_ascii=False))",
    ].join("\n"),
  );
  assert.match(code, /Noto Sans CJK SC/);
  assert.match(code, /NotoSansCJK-Regular\.ttc/);
  assert.match(code, /_askone_pyplot_savefig/);
  assert.match(code, /_askone_figure_savefig/);
  assert.match(code, /axes\.unicode_minus/);
  try {
    await execFileAsync(
      process.env.ASKDATA_PYTHON_BIN || "python3",
      ["-c", "import matplotlib"],
      { timeout: 5000 },
    );
  } catch {
    t.skip("matplotlib is not installed in this local Python environment");
    return;
  }
  await fs.writeFile(scriptPath, code);
  await fs.writeFile(inputPath, "{}");

  const result = await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: 5000,
  });
  const config = JSON.parse(result.stdout.trim());

  assert.equal(config.mpl_backend, "Agg");
  assert.equal(config.mpl_config_dir, path.join(outputDir, ".matplotlib"));
});

test("python execution bootstrap preloads common data analysis aliases", () => {
  const code = buildPythonExecutionCode("print('ready')\n");

  assert.match(code, /import json/);
  assert.match(code, /from pathlib import Path/);
  assert.match(code, /import numpy as np/);
  assert.match(code, /import pandas as pd/);
  assert.match(code, /import seaborn as sns/);
});

test("python safety allows writing artifacts to ASKDATA_OUTPUT_DIR", () => {
  assert.doesNotThrow(() =>
    assertSafePythonCode(
      [
        "import os",
        "output_dir = os.environ['ASKDATA_OUTPUT_DIR']",
        "with open(output_dir + '/chart.svg', 'w') as f:",
        "    f.write('<svg></svg>')",
      ].join("\n"),
    ),
  );
});

test("python safety allows read-only font discovery helpers", () => {
  assert.doesNotThrow(() =>
    assertSafePythonCode(
      [
        "import shutil",
        "from matplotlib import font_manager",
        "print(shutil.which('fc-list'))",
        "print(len(font_manager.fontManager.ttflist))",
      ].join("\n"),
    ),
  );
});

test("python safety still blocks shell execution", () => {
  assert.throws(
    () => assertSafePythonCode("import os\nos.system('whoami')"),
    /安全检查未通过/,
  );
  assert.throws(
    () => assertSafePythonCode("import subprocess\nsubprocess.run(['whoami'])"),
    /安全检查未通过/,
  );
  assert.throws(
    () => assertSafePythonCode("import shutil\nshutil.rmtree('/tmp/x')"),
    /安全检查未通过/,
  );
});

test("python output path normalizer redirects common absolute output alias", async () => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "askone-output-"));
  const scriptPath = path.join(outputDir, "script.py");
  const inputPath = path.join(outputDir, "input.json");
  const code = normalizePythonOutputPaths(
    "with open('/var/askone/output/report.txt', 'w') as f:\n    f.write('ok')\n",
  );
  await fs.writeFile(scriptPath, code);
  await fs.writeFile(inputPath, "{}");

  await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: 5000,
  });

  assert.equal(
    await fs.readFile(path.join(outputDir, "report.txt"), "utf8"),
    "ok",
  );
});

test("python output path normalizer redirects session artifact files", async () => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "askone-docx-"));
  const scriptPath = path.join(outputDir, "script.py");
  const inputPath = path.join(outputDir, "input.json");
  const code = normalizePythonOutputPaths(
    "open('/workspace/sessions/apx_123/report.docx', 'w').write('AAPL MSFT')\n",
  );
  await fs.writeFile(scriptPath, code);
  await fs.writeFile(inputPath, "{}");

  await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: 5000,
  });

  assert.equal(
    await fs
      .stat(path.join(outputDir, "report.docx"))
      .then((stat) => stat.isFile()),
    true,
  );
});

test("python output path normalizer redirects legacy Office and delimited artifact files", () => {
  for (const filename of [
    "legacy.xls",
    "macro.xlsm",
    "legacy.doc",
    "legacy.ppt",
    "sample.tsv",
  ]) {
    const code = normalizePythonOutputPaths(
      `open('/workspace/sessions/apx_123/${filename}', 'w').write('ok')\n`,
    );

    assert.match(code, new RegExp(`ASKDATA_OUTPUT_DIR.*${filename}`));
  }
});

test("python output path normalizer redirects direct tmp artifact files", async () => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "askone-tmp-png-"));
  const scriptPath = path.join(outputDir, "script.py");
  const inputPath = path.join(outputDir, "input.json");
  const code = normalizePythonOutputPaths(
    "open('/tmp/close_price_trend.png', 'w').write('ok')\n",
  );
  await fs.writeFile(scriptPath, code);
  await fs.writeFile(inputPath, "{}");

  await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: 5000,
  });

  assert.equal(
    await fs
      .stat(path.join(outputDir, "close_price_trend.png"))
      .then((stat) => stat.isFile()),
    true,
  );
});

test("execPython runs scripts from ASKDATA_OUTPUT_DIR for relative artifacts", async () => {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "askone-cwd-"));
  const scriptPath = path.join(outputDir, "script.py");
  const inputPath = path.join(outputDir, "input.json");
  await fs.writeFile(
    scriptPath,
    "open('relative-artifact.txt', 'w').write('ok')\n",
  );
  await fs.writeFile(inputPath, "{}");

  await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: 5000,
  });

  assert.equal(
    await fs.readFile(path.join(outputDir, "relative-artifact.txt"), "utf8"),
    "ok",
  );
});

test("classifies SVG chart artifacts as images", () => {
  assert.equal(guessMimeType("daily_prices.svg"), "image/svg+xml");
  assert.equal(inferArtifactKind("daily_prices.svg"), "image");
});

test("classifies common legacy Office artifacts for runtime attachment analysis", () => {
  assert.equal(guessMimeType("legacy-sales.xls"), "application/vnd.ms-excel");
  assert.equal(guessMimeType("sample.tsv"), "text/tab-separated-values");
  assert.equal(
    guessMimeType("macro-report.xlsm"),
    "application/vnd.ms-excel.sheet.macroEnabled.12",
  );
  assert.equal(guessMimeType("legacy-report.doc"), "application/msword");
  assert.equal(
    guessMimeType("legacy-deck.ppt"),
    "application/vnd.ms-powerpoint",
  );

  assert.equal(inferArtifactKind("legacy-sales.xls"), "xls");
  assert.equal(inferArtifactKind("sample.tsv"), "tsv");
  assert.equal(inferArtifactKind("macro-report.xlsm"), "xlsm");
  assert.equal(inferArtifactKind("legacy-report.doc"), "doc");
  assert.equal(inferArtifactKind("legacy-deck.ppt"), "ppt");
});

test("deck generator preserves model-authored intent context data and conclusions", async (t) => {
  try {
    await execFileAsync(
      process.env.ASKDATA_PYTHON_BIN || "python3",
      ["-c", "import pptx"],
      { timeout: 5000 },
    );
  } catch {
    t.skip("python-pptx is not installed in this local Python environment");
    return;
  }
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "askone-deck-"));
  const scriptPath = path.join(outputDir, "deck.py");
  const inputPath = path.join(outputDir, "input.json");
  const sourceText = [
    "# 意图上下文包",
    "用户要求：根据当前会话内容和数据同时生成 Word 报告和 PPT。",
    "数据来源：askdata_pg.stock_demo.daily_prices 与 askdata_pg.stock_demo.sectors。",
    "SQL 口径：按 ticker 取最新 trade_date 的 close_price，并关联行业名称。",
    "",
    "## 查询结果样例",
    "| ticker | stock_name | sector_name | trade_date | close_price |",
    "| --- | --- | --- | --- | --- |",
    "| AAPL | Apple Inc. | Technology | 2026-05-08 | 185.60 |",
    "| MSFT | Microsoft Corp. | Technology | 2026-05-08 | 432.50 |",
    "",
    "## 关键结论",
    "- AAPL 最新收盘价 185.60，处于样例股票中的第二梯队。",
    "- MSFT 最新收盘价 432.50，显著高于样例平均水平。",
    "- Word 与 PPT 必须共享上述数据口径、样例表格和结论。",
    "",
    "## 输出结构",
    "- 背景与目标",
    "- 数据口径与查询结果",
    "- 关键发现",
    "- 管理建议",
  ].join("\n");

  await fs.writeFile(scriptPath, buildDeckPythonCode());
  await fs.writeFile(
    inputPath,
    JSON.stringify({ title: "股票最新收盘价分析", sourceText }),
  );

  const result = await execPython({
    scriptPath,
    outputDir,
    inputPath,
    timeoutMs: 30000,
    pptEngine: "presentation.deck",
  });
  const parsed = JSON.parse(result.stdout.trim());
  assert.equal(parsed.runner, "ppt-master-svg-runner");
  assert.ok(parsed.slides >= 6);

  const pptText = await extractPptText(parsed.pptx);
  assert.match(pptText, /askdata_pg\.stock_demo\.daily_prices/);
  assert.match(pptText, /askdata_pg\.stock_demo\.sectors/);
  assert.match(pptText, /AAPL/);
  assert.match(pptText, /185\.60/);
  assert.match(pptText, /MSFT/);
  assert.match(pptText, /432\.50/);
  assert.match(pptText, /关键结论/);
  assert.match(pptText, /查询结果样例/);
});

test("deck generator embeds generic source image artifacts into SVG slides", async () => {
  const outputDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "askone-deck-artifact-"),
  );
  const scriptPath = path.join(outputDir, "deck.py");
  const inputPath = path.join(outputDir, "input.json");
  const fakeRunnerPath = path.join(outputDir, "fake_svg_to_pptx.py");
  const imagePath = path.join(outputDir, "source-chart.png");
  const sourceText = [
    "# 意图上下文包",
    "用户要求：根据当前会话中已经生成的图表和数据口径生成演示文稿。",
    "数据来源：已核验查询结果和已登记图表产物。",
    "SQL 口径：按用户指定维度和指标聚合，保留源字段名和用户可读标签。",
    "关键结论：图表展示核心变化趋势，PPT 需要复用这张图而不是重新绘制。",
    "输出结构：背景、数据口径、图表页、结论和下一步建议。",
  ].join("\n");

  await fs.writeFile(scriptPath, buildDeckPythonCode());
  await fs.writeFile(
    fakeRunnerPath,
    [
      "import sys",
      "from pathlib import Path",
      "out = Path(sys.argv[sys.argv.index('-o') + 1])",
      "out.write_bytes(b'fake-pptx')",
    ].join("\n"),
  );
  await fs.writeFile(
    imagePath,
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lvZ8WQAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
  await fs.writeFile(
    inputPath,
    JSON.stringify({
      title: "通用图表复用演示",
      sourceText,
      sourceArtifacts: [
        {
          artifactId: "art_chart",
          filename: "chart.png",
          mimeType: "image/png",
          localPath: imagePath,
          role: "核心图表",
        },
      ],
    }),
  );

  const result = await execFileAsync(process.env.ASKDATA_PYTHON_BIN || "python3", [
    scriptPath,
  ], {
    cwd: outputDir,
    env: {
      ...process.env,
      ASKDATA_OUTPUT_DIR: outputDir,
      ASKDATA_INPUT_JSON: inputPath,
      ASKDATA_PPT_MASTER_RUNNER: fakeRunnerPath,
    },
    timeout: 10000,
  });
  const parsed = JSON.parse(result.stdout.trim());
  assert.equal(parsed.runner, "ppt-master-svg-runner");

  const svgDir = path.join(outputDir, "ppt-master-project", "svg_output");
  const svgFiles = await fs.readdir(svgDir);
  const artifactSvgFile = svgFiles.find((file) =>
    file.includes("source_artifact"),
  );
  assert.ok(artifactSvgFile);
  const artifactSvg = await fs.readFile(path.join(svgDir, artifactSvgFile), {
    encoding: "utf8",
  });
  assert.match(artifactSvg, /<image /);
  assert.match(artifactSvg, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(artifactSvg, /\.\.\/assets\/01_chart\.png/);
});

test("deck source text rejects thin title-only prompts", () => {
  assert.throws(() => assertDeckSourceText("只做一个PPT"), /sourceText 过短/);
});

async function extractPptText(pptxPath) {
  const script = [
    "import re, sys, zipfile, xml.etree.ElementTree as ET",
    "texts = []",
    "with zipfile.ZipFile(sys.argv[1]) as z:",
    "    for name in sorted(z.namelist()):",
    "        if name.startswith('ppt/slides/slide') and name.endswith('.xml'):",
    "            root = ET.fromstring(z.read(name))",
    "            for node in root.iter():",
    "                if node.tag.endswith('}t') and node.text:",
    "                    texts.append(node.text)",
    "print('\\n'.join(texts))",
  ].join("\n");
  const { stdout } = await execFileAsync("python3", ["-c", script, pptxPath], {
    maxBuffer: 1024 * 1024,
  });
  return stdout;
}
