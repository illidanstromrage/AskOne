# AskOne Enterprise Figma Generation Brief

Date: 2026-05-30

## Purpose

Use this brief to generate a complete Figma design direction for AskOne's enterprise UI refresh.

The design should cover the first enterprise phase:

1. Ask+ deep-analysis capability: Excel, Word, PPT, charts, image artifacts, Python/ML results, tool calls, runtime state, audit evidence.
2. Unified enterprise UI: global shell, workbench, Ask+ session page, result surfaces, artifact cards, evidence panel, settings overview, runtime/tool governance.

Do not generate a marketing website or landing page. This is a production SaaS application.

## Figma Master Prompt

```text
Create a complete editable Figma UI design system and screen set for AskOne, an enterprise intelligent data-analysis and natural-language BI platform.

Product name:
AskOne

Product positioning:
AskOne is an enterprise data-analysis workbench. Users can ask business questions in natural language, generate SQL, preview data, create charts, save dashboard cards, and use Ask+ Analysis Assistant for deep multi-step analysis. Ask+ can call governed tools, run Python, generate Excel, Word, PPT, CSV, JSON, image/chart artifacts, and expose execution evidence such as runtime status, tool calls, trace id, execution id, permissions, and audit history.

Do not create a marketing landing page.
Do not create a conceptual hero page.
Create real product screens for a SaaS web app.

Design style:
- Enterprise SaaS backend.
- Data analytics platform.
- AI analysis workbench.
- Professional, restrained, dense, clear.
- Light neutral gray-blue app background.
- White content panels.
- Clear borders and spacing.
- Compact headers and toolbars.
- 8px panel radius.
- 6px control radius.
- Minimal shadows.
- No decorative gradient blobs.
- No large illustrations.
- No nested decorative cards.
- No oversized hero sections.
- UI must support long working sessions, quick scanning, status comparison, repeated actions, and enterprise governance review.

Recommended tokens:
- App background: #F5F7FB
- Sidebar background: #FFFFFF
- Panel background: #FFFFFF
- Subtle panel: #F8FAFC
- Text primary: #1F2937
- Text secondary: #4B5563
- Text muted: #6B7280
- Border subtle: #E8EDF5
- Border default: #D9E2EF
- Accent blue: #2454D6
- Info: #0E7BFF
- Success: #1F9D55
- Warning: #C47F00
- Danger: #C2413B

Typography:
- Page title: 20px semibold
- Section title: 16px semibold
- Body: 14px regular
- Caption: 12px regular
- Code: 12px monospace

Global layout:
- Desktop first: 1440x1024 frames.
- Left sidebar: 280px.
- Top bar: 56px.
- Optional right inspector: 320px.
- Main content background: #F5F7FB.
- Sidebar background: #FFFFFF.
- 1024px responsive frames should collapse the right inspector into a drawer.

Navigation:
Sidebar items:
- Workbench
- Dashboards
- Knowledge
- Modeling
- Data Sources
- Runtime
- Governance
- Settings

Top bar:
- Project selector: Retail Analytics
- Global search
- Runtime status: READY
- Notifications
- User avatar/menu

Core concept:
Users should see one unified AskOne Workbench with two modes:
- Quick Ask: fast SQL, data preview, chart, conclusion, dashboard card.
- Analysis Assistant: multi-step analysis, files, PPT, Excel, Word, Python, ML, tool calls, audit evidence.

Enterprise UI priority:
The UI must highlight provenance, evidence, and governance:
- What data was used?
- What SQL was run?
- What tools were called?
- Was access policy enforced?
- What runtime handled the job?
- What artifacts were generated?
- What failed, if anything?
```

## Required Figma Pages And Frames

### Page 1: Design Tokens

Create these frames:

#### Frame 1.1 Color Tokens

Show every color as a swatch with token name and hex value:

- `app/background` #F5F7FB
- `sidebar/background` #FFFFFF
- `panel/background` #FFFFFF
- `panel/subtle` #F8FAFC
- `text/primary` #1F2937
- `text/secondary` #4B5563
- `text/muted` #6B7280
- `border/subtle` #E8EDF5
- `border/default` #D9E2EF
- `accent/blue` #2454D6
- `state/info` #0E7BFF
- `state/success` #1F9D55
- `state/warning` #C47F00
- `state/danger` #C2413B

#### Frame 1.2 Typography Tokens

Show:

- Page title: 20px semibold
- Section title: 16px semibold
- Body: 14px regular
- Caption: 12px regular
- Code: 12px monospace

#### Frame 1.3 Spacing, Radius, Shadow

Show:

- Spacing: 4, 8, 12, 16, 20, 24.
- Radius: control 6px, panel 8px, modal 8px.
- Shadow: one subtle panel shadow only.

### Page 2: Components

#### Frame 2.1 Global Shell Components

Include:

- Sidebar nav item: default, hover, active, disabled.
- Project selector.
- Runtime status pill: READY, RUNNING, DEGRADED, FAILED.
- Search input.
- User menu trigger.

#### Frame 2.2 Mode Switch

Create a segmented control:

- Quick Ask
  - Description: Fast SQL, charts, conclusions, dashboard cards.
- Analysis Assistant
  - Description: Deep analysis, files, PPT, Excel, ML, governed tools.

States:

- Quick Ask active.
- Analysis Assistant active.

#### Frame 2.3 Status Tags

Create compact tags:

- READY
- RUNNING
- SUCCEEDED
- FAILED
- BLOCKED
- WARNING
- POLICY DENIED
- RUNTIME NOT READY

#### Frame 2.4 Artifact Cards

Create 7 artifact card variants:

- XLSX: `analysis.xlsx`
- DOCX: `report.docx`
- PPTX: `executive-review.pptx`
- CSV: `forecast.csv`
- JSON: `metrics.json`
- IMAGE: `trend-chart.png`
- FAILED: `failed-output`

Each card contains:

- File type tag.
- Filename.
- MIME type.
- Size.
- Source tool: `askdata.python`.
- Download action.
- Preview action when applicable.

Failed card contains:

- Error state.
- Retry action.
- Copy error action.

#### Frame 2.5 Evidence Panel

Create two states.

Normal:

- Runtime status: READY.
- Runtime key: `runtime-user-23`.
- Execution ID: `aex_123`.
- Trace ID: `trace_789`.
- Tool calls: 4.
- Failed tools: 0.
- Artifacts: XLSX, PPTX, IMAGE.
- Governance risk: L2.

Failure:

- Runtime status: DEGRADED.
- Failed tools: 1.
- Error: Python execution timeout.
- Retry action.
- View trace action.

#### Frame 2.6 Tool Call Row

Create rows:

- `askdata.metadata` / SUCCEEDED.
- `askdata.query` / SUCCEEDED.
- `askdata.python` / RUNNING.
- `askdata.python` / FAILED.

Each row contains:

- Tool name.
- Status tag.
- Provider.
- Latency.
- Artifact count.
- Copy input action.
- Copy result action.
- Expand details action.

#### Frame 2.7 Result Tabs

Tabs:

- Answer
- SQL
- Data
- Chart
- Files
- Audit

Show active and default states.

### Page 3: Main Screens

#### Frame 3.1 AskOne Workbench Home - Desktop

Size: 1440x1024.

Layout:

- Left sidebar: 280px.
- Top bar: 56px.
- Main content area.

Main content:

1. Compact page header:
   - Title: `问数工作台`
   - Description: `快速问数与深度分析共用同一个工作台`
   - Right action: `New analysis`

2. Mode switch:
   - Quick Ask
   - Analysis Assistant

3. Prompt area:
   - Placeholder: `输入业务问题，例如“分析本月销售额下降原因”`
   - Attach button.
   - Send button.

4. Project readiness row:
   - Data source: Ready.
   - Semantic model: Ready.
   - MCP tools: 5 enabled.
   - Runtime: Ready.
   - Permissions: Enforced.

5. Recommended questions:
   - `最近 30 天销售趋势如何？`
   - `哪些地区收入下降最明显？`
   - `帮我生成一份经营分析 PPT`
   - `用当前数据预测下月收入`

6. Recent sessions:
   Columns:
   - Title
   - Mode
   - Last updated
   - Artifact count
   - Status

#### Frame 3.2 Ask+ Analysis Session - Desktop

Size: 1440x1024.

Layout:

- Left sidebar: 280px.
- Top bar: 56px.
- Main conversation area.
- Right inspector: 320px.

Header:

- Title: `Analysis Assistant`
- Runtime status: READY.
- Enabled tools: metadata, query, python.
- PPT engine selector: python-pptx / ppt-master.

Conversation:

User message:

```text
请分析本月收入下滑原因，并生成 Excel 和 PPT
```

Assistant structured result:

- Summary:
  - `本月收入下降主要来自华东地区，核心原因是客单价下降和退款率上升。`
- Analysis Plan:
  1. Read project metrics and fields.
  2. Query revenue trend.
  3. Compare regions and product categories.
  4. Generate Excel detail workbook.
  5. Generate PPT executive summary.
- Result tabs:
  - Answer
  - SQL
  - Data
  - Chart
  - Files
  - Audit

Files tab:

- `revenue-analysis.xlsx`
- `executive-summary.pptx`
- `trend-chart.png`

Bottom prompt bar:

- Text input.
- Attach action.
- Tool/model indicator.
- Send button.

Right inspector:

- Evidence Panel.
- Tool Calls:
  - `askdata.metadata` succeeded.
  - `askdata.query` succeeded.
  - `askdata.python` succeeded.
- Governance:
  - Risk L2.
  - Project policy allowed.
  - Data access enforced.
- Runtime:
  - Runtime key.
  - Last active.
  - Health ready.

#### Frame 3.3 Ask+ Failure State

Size: 1440x1024.

Scenario:
User asks Ask+ to generate a PPT. Python execution times out or artifact registration fails.

Show:

- User readable error:
  - `PPT 生成超时，请缩小内容范围或切换快速模式。`
- Collapsible technical details:
  - `Python timed out after 120000ms`
- Evidence panel:
  - Failed tools: 1.
  - Runtime: READY.
  - Trace ID.
- Failed tool row.
- Actions:
  - Retry.
  - Switch to python-pptx.
  - Copy error.
  - View trace.

#### Frame 3.4 Settings Overview - Desktop

Size: 1440x1024.

Header:

- Title: `配置中心`
- Description: `管理项目级数据源、模型、MCP、权限和运行时`

Readiness summary cards:

- Data Source Ready.
- Semantic Model Ready.
- LLM Config Warning.
- MCP Tools Ready.
- Runtime Ready.
- Permissions Enforced.

Configuration sections:

- Data Sources.
- Semantic Models.
- LLM Providers.
- MCP Registry.
- Runtime Policy.
- Members & Roles.
- Audit Logs.

Each section contains:

- Title.
- Description.
- Status tag.
- Primary action.

Recent config changes table:

- Time.
- Actor.
- Namespace.
- Change summary.

#### Frame 3.5 Runtime And Tool Governance

Size: 1440x1024.

Runtime table columns:

- Runtime key.
- Project.
- User.
- Status.
- Health.
- Image version.
- Last active.
- Actions.

MCP server table columns:

- Server.
- Endpoint.
- Validation.
- Enabled tools.
- Secret ref.
- Status.

Tool policy table columns:

- Tool id.
- Provider.
- Risk.
- Confirmation.
- Timeout.
- Max artifact size.
- Enabled.

Right drawer details:

- Selected tool: `askdata.python`.
- Schema.
- Governance.
- Recent executions.
- Errors.

### Page 4: Responsive

#### Frame 4.1 Workbench Narrow

Size: 1024x900.

Requirements:

- Right inspector hidden.
- Prompt remains visible and does not overlap content.
- Sidebar can compress to 240-260px.
- Recent sessions remain readable.

#### Frame 4.2 Ask+ Session Narrow

Size: 1024x900.

Requirements:

- Right inspector collapses into a drawer.
- Artifact cards become 1 or 2 columns.
- Bottom prompt bar does not cover the last message.
- Tool call rows do not overflow horizontally.

## Interaction And State Requirements

Show visual states for:

- Loading.
- Empty.
- Ready.
- Running.
- Failed.
- Permission denied.
- Runtime not ready.
- Artifact generated.
- Artifact failed.

## Design Constraints

- Every screen must look like a real product screen, not a conceptual poster.
- All text must fit in its container.
- No incoherent overlaps.
- No decorative full-screen gradients.
- No card-inside-card composition for page sections.
- Avoid oversized cards.
- Use compact operational density.
- Keep actions clear and familiar.
- Use tags and tables for enterprise state instead of decorative banners.

## Business Context To Help Figma

Ask is fast question answering:

- Generate SQL.
- Preview data.
- Generate chart.
- Explain result.
- Save to dashboard or SQL Pair.

Ask+ is deep analysis:

- Multi-step reasoning.
- Tool calls.
- Python execution.
- Excel, Word, PPT, CSV, JSON, image artifacts.
- Runtime and MCP governance.
- Execution trace and audit.

Enterprise users care about:

- Data provenance.
- SQL transparency.
- Tool-call evidence.
- Permission enforcement.
- Runtime health.
- Artifact downloadability.
- Failure diagnosis.

Therefore the UI must highlight evidence and governance, not only chat bubbles.

## Recommended Generation Order

Use this order if Figma cannot generate everything well at once:

1. Generate Page 1 and Page 2 first: tokens and components.
2. Generate Frame 3.2 next: Ask+ Analysis Session.
3. Generate Frame 3.1 and Frame 3.4: Workbench and Settings.
4. Generate Frame 3.5: Runtime and Tool Governance.
5. Generate responsive frames last.

## Acceptance Checklist

The Figma output is acceptable when:

- It includes all required pages and frames.
- Ask+ session page has a clear main content area and evidence inspector.
- Artifact cards clearly distinguish XLSX, DOCX, PPTX, CSV, JSON, IMAGE, and FAILED states.
- Tool call rows are scannable and include status, provider, latency, and artifact count.
- Settings and runtime pages look like enterprise admin screens.
- The design avoids marketing-page composition.
- 1024px responsive frames do not overlap or clip important controls.
