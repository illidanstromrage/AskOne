# Ask+ Enterprise Capability And UI Unification Design

Date: 2026-05-30

## 1. Scope

Phase one focuses on two outcomes:

1. Make Ask+ feel capable enough for enterprise deep analysis.
2. Make the main product surfaces look and behave like one enterprise application.

This phase deliberately does not replace the full UI library, rebuild all Ask / Ask+ data models, or move production runtime orchestration to Kubernetes. Those are later platform tracks.

## 2. Product Goal

AskOne should present one coherent workbench where users can ask a business question, choose or upgrade to deep analysis, generate usable artifacts, inspect provenance, and publish results. The product should stop feeling like separate experimental pages and start feeling like a governed enterprise analysis tool.

The first release must prove that Ask+ can complete these tasks end to end:

- Analyze project metadata and query data through governed MCP tools.
- Generate and register Excel files.
- Generate and register Word documents.
- Generate and register PPTX files.
- Generate chart or diagram image artifacts.
- Run a small Python machine-learning workflow and return a result artifact.
- Show runtime, tool, audit, and artifact evidence in the UI.

## 3. Existing Baseline

The repository already has a viable pilot baseline:

- `apps/web/scripts/ask-mainline-smoke.js` covers login, shell pages, config center checks, internal MCP policy/query, Ask SQL preview, Ask+ fixture result previews, execution trace, and permissions-adjacent checks.
- `apps/askone-mcp-server/src/server.js` exposes project-scoped `metadata`, `query`, `business_terms`, `sql_examples`, and `python` tools.
- The Python MCP tool already supports output files under `ASKDATA_OUTPUT_DIR` and registers artifacts through Web.
- `apps/web/src/server/artifacts.ts` stores artifacts and exposes download references.
- `apps/web/src/server/askPlus/runtimeCorrelation.ts` links messages, executions, tool logs, artifacts, and runtime events.
- The UI uses Next.js, React, Ant Design 4, styled-components, and Less tokens.

The main gap is not that no chain exists. The gap is that Ask+ deep-analysis capability is not yet represented as a repeatable acceptance suite and the UI still feels assembled from separate product eras.

## 4. Ask+ Enterprise Acceptance Matrix

Each scenario must run as an automated or semi-automated acceptance case against the local production-like stack. The smoke should validate both user-visible results and backend evidence.

| Scenario | User Prompt | Required Evidence |
| --- | --- | --- |
| Metadata analysis | "帮我分析当前项目有哪些可用指标和分析方向" | Ask+ message finishes; `ask_execution` row exists; at least one `askdata.metadata` or related MCP call is recorded; UI shows result and trace. |
| SQL data analysis | "查询最近 30 天销售趋势并解释变化" | `askdata.query` is allowed by policy; read-only SQL executes; output includes SQL, data preview, and data access trace. |
| Excel artifact | "生成一份 Excel，包含明细、汇总和图表数据表" | Python tool creates `.xlsx`; artifact row has `kind=xlsx` or spreadsheet MIME; UI file tab exposes download. |
| Word report | "生成一份 Word 分析报告，包含结论、口径和建议" | Python tool creates `.docx`; artifact is registered and downloadable; trace links artifact to message and execution. |
| PPT deck | "生成一份经营分析 PPT，包含封面、结论和图表页" | PPT engine path is visible; `.pptx` artifact is registered; failure message distinguishes `ppt-master` vs `python-pptx` errors. |
| Chart / diagram | "画出收入变化图并输出图片" | Image artifact or chart result appears; UI renders preview or file card; artifact MIME is image or chart metadata. |
| ML sandbox | "用样例数据训练一个简单预测模型并输出评估结果" | Python tool runs bounded code, produces metrics and optional CSV/PNG artifact; execution timeout and safety checks remain enforced. |
| Failure recovery | "生成一个超时或缺依赖的产物" | User sees classified error; no raw `[object Object]`; trace includes failed tool call and governance snapshot. |

## 5. Ask+ Capability Changes

### 5.1 Acceptance Harness

Extend the existing smoke approach instead of creating a separate test island.

Create an Ask+ deep-analysis smoke that can:

- Login as the seeded admin.
- Ensure project MCP policy allows `askdata.metadata`, `askdata.query`, and `askdata.python`.
- Call the MCP server directly for deterministic artifact generation.
- Insert or trigger Ask+ session/message/execution records where model nondeterminism would make a browser-only test brittle.
- Verify artifacts through Web APIs and database records.
- Verify runtime correlation summary includes messages, executions, tool logs, artifacts, and runtime events.

### 5.2 Artifact Quality Contract

Every generated artifact must include:

- `artifactId`
- `filename`
- `mimeType`
- `kind`
- `size`
- `downloadUrl`
- source metadata containing tool name, run id, session id, and artifact index

The UI should not treat files as opaque JSON inside a message. It should display them as first-class result cards.

### 5.3 Tool And Runtime Evidence

Ask+ responses should expose enough evidence for enterprise review:

- Tool name and status.
- Governance tags and risk level.
- Runtime key, runtime status, and last readiness snapshot when available.
- Execution id and trace id.
- Artifact count and downloadable artifact list.

This information should be visible in a compact inspector, not scattered across raw collapses.

### 5.4 Failure Classification

Ask+ should classify common failures:

- MCP policy denied.
- SQL safety blocked.
- Python safety blocked.
- Python timeout.
- Artifact registration failed.
- Runtime not ready.
- LLM/provider failure.

The UI should show a concise human message plus an expandable technical detail.

## 6. UI Unification Design

### 6.1 Visual Direction

The product should look like a dense, governed SaaS analytics workspace:

- Quiet neutral shell.
- Compact headers and toolbars.
- Strong hierarchy through spacing, borders, and typography rather than decorative gradients.
- Consistent 8px or smaller radius for cards and panels unless Ant Design defaults require otherwise.
- Clear status chips for runtime, governance, execution, and data readiness.
- Fewer isolated hero-like panels inside operational pages.

### 6.2 Design Tokens

Introduce a small set of app-level tokens in Less/CSS variables:

- Background: app canvas, sidebar, panel, elevated panel.
- Text: primary, secondary, muted, inverse.
- Border: default, subtle, strong.
- Accent: primary, success, warning, danger, info.
- Radius: control, panel, modal.
- Shadow: subtle panel shadow only where elevation matters.
- Spacing: 4, 8, 12, 16, 20, 24.

These tokens should map to the existing Ant Design theme where possible. Phase one should not introduce a second styling system.

### 6.3 Page Surfaces

Phase one updates these surfaces:

1. Global shell: `SimpleLayout`, `SiderLayout`, sidebar, top header.
2. Workbench landing: `/home`.
3. Ask+ session page: `/home/ask-plus/[id]`.
4. Shared result surface: result tabs, file tab, SQL/data/chart panels.
5. Settings overview: high-level layout and status cards only.

The priority is consistency and usability, not complete redesign of every nested drawer.

### 6.4 Workbench Model

The workbench should communicate two modes without making users learn implementation history:

- Quick Ask: fast semantic SQL and chart result.
- Analysis Assistant: deep multi-step tool and artifact workflow.

Both modes should share:

- One shell.
- Similar prompt input affordances.
- Similar result tabs.
- Similar trace and artifact inspector.

## 7. Figma Workflow

Figma is used as the visual reference and review surface for UI unification.

If an existing Figma file is available, inspect it first and reuse its components/tokens. If no file exists, create a working Figma design file for:

- Workbench shell.
- Ask+ session page.
- Result/artifact card components.
- Settings overview.

The Figma design should stay pragmatic: it documents layout, tokens, and component behavior. Code remains the source of runtime behavior.

### 7.1 Figma Generation Brief

Use this brief when asking Figma to generate or refine the AskOne UI.

```text
Design a high-fidelity enterprise SaaS analytics workspace for AskOne.

AskOne has two user-facing modes:
1. 快速问数: fast semantic SQL, chart, conclusion, and saveable report cards.
2. 分析助手: deep multi-step analysis with project MCP tools, files, Excel, Word, PPT, charts, Python/ML-style computation, runtime evidence, and downloadable artifacts.

The UI must not feel like a marketing page. It should feel like a professional workbench for enterprise analysts and data teams: dense, calm, operational, easy to scan, and trustworthy.

Core screens to design:
- Left sidebar with project, new conversation, search, mode/history groups, settings.
- Quick Ask conversation page.
- Analysis Assistant conversation page.
- Shared bottom composer.
- Capability "+" menu.
- Result tabs for answer, SQL, data preview, chart, files, evidence, and audit.
- Downloadable artifact cards for pptx, xlsx, docx, images, csv.
- Runtime status and governance indicators.
- Settings / project tool management overview.

Visual direction:
- Neutral background, white elevated panels, subtle borders, restrained shadows.
- Use blue as the primary accent only for active mode, focused controls, and important status.
- Do not use decorative gradient hero sections, floating marketing cards, or oversized empty-state illustrations.
- Typography should be compact and legible, with clear hierarchy.
- Cards and panels should use 8px radius or less; controls can be slightly softer where needed.
- Avoid visual noise in the composer and tool menu.

Composer:
- Match the interaction model of Codex-style chat input.
- One shared bottom composer for both 快速问数 and 分析助手.
- Left side has a square "+" icon button.
- The "+" menu contains: 上传附件, PPT, Excel, Word, 图表, Python/机器学习, 外部 MCP.
- For 分析助手, PPT is a single user-facing option. Do not expose python-pptx or ppt-master as two choices.
- Sending is a clear icon button on the right.
- Generated files must appear as downloadable artifact cards, not as local filesystem paths.

Quick Ask:
- Keep the flow simple: question, generated SQL, chart, conclusion, save/report actions.
- Do not show deep tool capability choices here.
- It should visually match 分析助手 in shell, conversation rhythm, typography, and result tabs.

Analysis Assistant:
- Show it can do deeper work without exposing internal engine names.
- Display runtime status, tool trace, evidence, governance, and artifact output in collapsible or tabbed surfaces.
- Support multiple messages and concurrent sessions in a way that feels stable and enterprise-grade.

Output requirements:
- Provide desktop and narrow responsive variants.
- Use Chinese UI text.
- Use "AskOne", "快速问数", and "分析助手"; avoid showing "Ask+" as a product label.
- Keep component names/tokens explicit enough for implementation in React + Ant Design + styled-components.
```

### 7.2 Current Figma Connector Status

The local Figma connector is available but can be intermittently affected by ChatGPT backend app endpoint connectivity. On 2026-05-30, Codex verified both create and edit permissions by creating and writing to a Figma design file.

Current working Figma file:

- [AskOne Permission Check / Enterprise UI Redesign](https://www.figma.com/design/3sUpCzaXzRpX1RXg3Kh3bi)

The file currently contains:

- A design-system page for tokens, shell, composer, menu, tabs, status chips, artifact cards, and result panels.
- A page for 快速问数 desktop and narrow layouts.
- A page for 分析助手 desktop and narrow layouts.
- A page for settings/tool management.

Implementation status:

- Shared Ask / Ask+ composer has been updated in `apps/web/src/components/pages/home/prompt/Input.tsx`.
- The Ask+ `+` menu exposes a single user-facing PPT option backed by `presentation.deck`.
- Shared workbench mode bar has been updated in `apps/web/src/components/pages/home/askingWorkbench/ModeBar.tsx`.
- Remaining UI work should continue with sidebar/history polish, result/artifact cards, evidence panels, and settings/tool-management overview.

## 8. Testing Strategy

### 8.1 Unit Tests

Add or extend tests for:

- Artifact kind/MIME inference.
- Runtime correlation with multiple artifact types.
- Tool execution log artifact ids.
- Failure classification helpers.
- Result UI artifact normalization.

### 8.2 Smoke Tests

Add `ask-plus-enterprise-smoke` coverage for:

- MCP direct artifact generation.
- Artifact registration and download URL availability.
- Runtime/tool/artifact correlation.
- Policy denial and safety-blocked failure shape.

### 8.3 Browser Verification

For UI changes, run the local Next app and verify:

- Desktop workbench layout.
- Ask+ session with mixed text, SQL, chart, and file artifacts.
- Settings overview.
- Narrow viewport does not overlap prompt, sidebar, or result panels.

Capture screenshots for review.

## 9. Out Of Scope For Phase One

- Full Ant Design replacement.
- Full conversation/executor database rewrite.
- Kubernetes runtime orchestration.
- Object storage backend migration.
- External customer SSO.
- Full approval workflow for every tool.
- Complete Helm production deployment.

## 10. Acceptance Criteria

Phase one is complete when:

- Ask+ deep-analysis smoke verifies Excel, Word, PPT, chart/image, and ML-style Python outputs.
- Artifacts are persisted, linked to session/execution/message context, and downloadable.
- Failure cases return classified, user-readable errors.
- Ask+ session UI presents artifacts, SQL/data/chart results, runtime status, and audit evidence consistently.
- The global shell, workbench, Ask+ page, result surface, and settings overview share a coherent visual language.
- Type checks and relevant Jest tests pass.
- Browser screenshots show no major overlap or broken layout on desktop and narrow viewports.
