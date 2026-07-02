# Platform UX Followups Design

## Scope

First delivery covers three user-visible fixes:

- Top navigation and Ask+ session continuity.
- Data source setup wizard redesign and Chinese copy.
- MCP / Skill table readability.

This branch also starts the second delivery for cross-machine artifact transfer,
vision parsing wording, Goose Python/runtime capabilities, and quick-ask model
tags. Ask+ now adds a user-visible auditable reasoning trace that summarizes
route decisions, model scope, tool progress, outputs, and timing without
exposing hidden model reasoning text.

## Navigation And Session Continuity

Top navigation should feel like switching modules inside the same product shell.
The header stays mounted, route transitions use Next client navigation, and each
module restores the most useful last working state.

Ask+ keeps two separate actions:

- Stop current run: cancel running messages/executions and stop the runtime, but
  keep the session visible and reload the same session page.
- Delete session: close the session from the sidebar and remove it from the
  active list.

The `/home/ask-plus` landing route restores `askPlus:lastSessionId` when present
and fresh. Explicit new-session links keep using `?new=...` to bypass restore.

## Data Source Setup Wizard

The existing setup pages are kept as the implementation surface, but the view is
redesigned to match current configuration-center panels:

- Chinese step labels: 连接数据源、选择数据表、定义关系.
- Clear page headers and concise helper text.
- Compact panels instead of a legacy onboarding card.
- Primary action copy: 下一步、上一步、完成配置、跳过关系.
- Completion guidance explains that users can return to 数据模型 and click 新建
  or refresh data source schema to add more models later.

The Figma target is a single design file containing three desktop frames:

- Connect datasource.
- Select models.
- Define relationships / completion guidance.

Figma handoff is currently blocked by the local Figma MCP transport closing
during startup. The implemented UI follows the same panel and copy direction in
code so it can be pushed once the connector is healthy. A local handoff mock is
available at `docs/design/datasource-wizard-figma-handoff.html` with three
desktop frames, design tokens, copy, and interaction notes that can be moved into
Figma when the MCP connection is restored.

## Cross-Machine Attachments

Attachment registration stays on the Web node, while Goose runtime and the
vision parser may run on a different machine. Shared volumes are still the
fastest path, but parsers can no longer assume the local file exists.

The platform now sends every vision-parse request with:

- `artifactDownloadUrl`: an internal Web API URL for the registered artifact.
- `artifactDownloadHeaders.authorization`: the internal bearer token when one is
  configured.

The vision parser resolves an artifact in this order:

- Use the shared-volume `storageKey` path when it exists locally.
- Otherwise download the artifact from Web into an internal parser download
  cache and parse that local copy.

This makes the two-node and future three-node deployment work without mounting
the upload volume everywhere. The internal artifact API validates the internal
bearer token before bypassing browser-session access checks.

Data-analysis attachments now use the same cross-machine principle for Goose:

- Web registers the attachment artifact as before.
- Before sending the Goose ACP prompt, Web calls the runtime-local execution MCP
  `/artifacts/download` endpoint.
- The runtime downloads the artifact from Web's internal artifact API into the
  session workspace under `.askone-attachments`.
- The attachment prompt uses that runtime-local path as `localPath`.

If the download fails, the prompt keeps the shared-volume path when present and
adds a warning so the assistant can explain that the file is not yet readable
inside the runtime.

## Goose Runtime Attachments

The user-facing upload modes are:

- 数据分析: CSV, Excel, JSON, text, and analysis-oriented files handled in the
  Goose project container.
- 视觉解析: PDF, PPT, Word, image, layout, table, and OCR extraction handled by
  the vision parser.

Goose already had pandas, numpy, scipy, scikit-learn, statsmodels, matplotlib,
plotly, seaborn, pillow, openpyxl, python-docx, and pypdfium2. The runtime image
now also installs system PDF/OCR/image helpers such as poppler and Tesseract
Chinese/English data. Optional Python packages `pdfplumber`,
`opencv-python-headless`, and `tesserocr` are installed only when matching
offline wheels are bundled, so offline image builds do not fail if the local
source trees have not yet been converted to wheels.

The four local source packages under `/Users/lap/Workspace/2_OpenSource/包`
should be converted to Linux wheels before a fully offline production image:

- Pillow is already covered by the existing bundled wheel.
- pdfplumber needs its Python dependency wheels, not just the source checkout.
- opencv-python should be provided as a headless Linux wheel for container use.
- tesserocr needs a wheel built against the same Tesseract/leptonica runtime
  libraries as the image.

`scripts/build_goose_optional_wheels.sh` provides the repeatable path: it runs
inside a Linux Python 3.11 Docker image, writes wheels into
`apps/goose-runtime/vendor/python-wheels`, downloads binary dependencies, builds
`pdfplumber` and `tesserocr` from the local source trees, and leaves the slow
OpenCV source build opt-in via `BUILD_OPENCV_FROM_SOURCE=1`.

## Quick Ask Model Tags

Current quick ask flow:

- `/home/[id]` is the fast quick-ask page.
- GraphQL task creation calls the Goose-lite Ask service with scoped model
  context, business instructions, and historical SQL observations.
- Summary generation is a separate text-based-answer step.
- Deep analysis `/home/ask-plus/[id]` uses the AskOne MCP metadata/query tools
  and Goose runtime instead.

Product positioning:

- Quick ask should be the fast path.
- It should prefer a small, curated set of models instead of searching every
  deployed model.
- Deep analysis remains the richer multi-tool mode for files, Python, PPT, and
  long-running analysis.

Implemented management behavior:

- Model metadata now has a `quickAsk` tag stored in model `properties`.
- The model metadata drawer exposes a 快速问数 switch.
- Tagged models automatically appear under the left-side 快速问数 folder in the
  model tree.
- Search recognizes the 快速问数 tag folder.
- The quick-ask task creation path scopes model grounding to tagged models when
  any quick-ask tag exists.
- The Wren AI ask request receives the tagged model `tables` whitelist and a
  custom instruction that forbids untagged models for fast mode.
- Basic SQL/query endpoints (`/api/v1/generate_sql`, `/api/v1/run_sql`, and
  `/api/v1/stream/generate_sql`) remain available for foundational execution
  workflows.
- Those endpoints record compact `quickAsk` audit metadata in API history:
  whether model scoping was active, how many models were eligible, and the
  `tables` whitelist sent to Wren AI.
- GraphQL quick-ask task tracking stores the same `quickAsk` metadata in the
  asking task detail and fast-ask execution `outputArtifacts`, so the result
  audit panel can show the exact fast-mode model scope.

## Deep Analysis Thinking And Timing

The useful implementation point is not to expose raw hidden model reasoning. The
product exposes an execution trace with inputs, tool calls, SQL, artifact
generation, and latency per step. Ask+ result cards now include a collapsible
"思路链路" section for product-level reasoning and a lower-level "详细过程"
section for execution evidence. The reasoning trace includes:

- Problem understanding and route summary.
- Runtime/session context, MCP server count, and PPT engine when available.
- Tagged quick-ask model scope or retrieved models.
- SQL generation rationale, generated SQL, and persistence recommendation.
- Tool call count, failed tools, slowest tool, sanitized inputs/outputs, and
  errors.
- Result artifacts and chart/answer status.
- Stage progress and accumulated latency.

The detailed process section consistently includes:

- Stage and tool status with elapsed time.
- Tool start/end timestamps when available.
- Sanitized input summaries, output summaries, artifact ids, and errors.
- Redaction for tokens, credentials, authorization values, and base64 payloads.
- Explicit copy that this is an audit trace, not raw hidden reasoning.

## Container Logs And Observability

Container management shows two levels:

- Fleet view: runtime name, project/session, image, status, health, age, last
  heartbeat, and last error.
- Detail drawer: lifecycle events, Goose Manager request/response, runtime
  inspect result, recent container logs, and registered artifacts.

The detail drawer now also includes "详细步骤日志", a merged chronological view of:

- Container log events.
- Ask+ correlation timeline events.
- Active runtime processes.

System-wide observability should standardize these fields across Web,
goose-manager, dynamic Goose containers, docling-parser, askone-mcp-server, AI
service, metadata service, and query services:

- `correlationId`, `projectId`, `sessionId`, `messageId`, `artifactId`,
  `runtimeKey`, `containerName`, `toolId`, and `userEmail`.
- Structured JSON logs in services.
- Metrics for queue time, runtime start time, parser download time, parse time,
  SQL latency, tool latency, token usage, error count, and artifact size.
- Health and readiness endpoints for each runtime-facing service.

Web API observability now has a common entry point:

- `withApiRequestContext` reads incoming `x-correlation-id` / `x-request-id` or
  generates a bounded `req_*` correlation id.
- The same ids are written back to response headers.
- The ids are stored in request AsyncLocalStorage alongside project/user
  context.
- `respondWith` and `respondWithSimple` merge those ids into `apiHistory`
  headers, so successful and failed API calls can be joined to downstream logs.
- Cross-machine attachment requests propagate the same ids through
  `artifactDownloadHeaders`: Web to the vision parser, Web to the Goose runtime
  `/artifacts/download` endpoint, and the runtime back to Web's internal
  artifact API. The runtime download response also echoes normalized
  `correlationId` / `requestId`.

## MCP / Skill Table

The table receives explicit width constraints, horizontal scroll, and ellipsis
for long endpoint, description, tool, and skill values. Expanded rows remain the
place for full validation and runtime JSON.

## Verification

Behavior changes are covered with focused Jest tests for Ask+ status helpers.
UI copy and table changes are verified with type checking and targeted visual
inspection when the local app is running.

Additional verification added in this branch:

- Artifact parser requests include internal download URL and bearer headers.
- Vision parser downloads artifacts when the shared volume path is missing.
- Quick-ask model tag helpers recognize tagged models and route them into the
  快速问数 folder.
- Detailed execution helper redacts sensitive values and computes per-step
  timing.
- Runtime step log helper merges container, Ask+ timeline, and process signals.
