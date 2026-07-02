# AskOne Stitch Design Prompts

本文档用于把 AskOne 的关键页面交给 Google Stitch 做视觉探索。Stitch 产出请优先导出截图、Figma 或静态 HTML 作为参考，不建议直接把生成代码合入项目。最终落地仍应遵循当前工程：Next.js、Ant Design、styled-components、项目级权限、配置中心与问数工作台的业务逻辑。

## 总体设计方向

AskOne 是企业级智能问数与分析平台，不是营销官网。界面应克制、清晰、专业，服务企业用户的高频工作流：接入数据、维护知识、快速问数、升级分析助手、查看执行记录、管理工具和运行容器。

设计目标：

- 页面必须像一个成熟的企业 SaaS 产品，而不是把很多卡片和说明文字堆在一起。
- 信息架构要清楚：系统级、项目级、知识资产、运行观测、执行验收分别有明确区域。
- 关键操作要集约：减少重复按钮，主操作只有一个，次级操作进入更多菜单或上下文区域。
- 页面文字要少而准，避免长段落说明；用状态、标签、短描述、空态引导承载信息。
- 视觉要安静、可信、适合数据平台：浅色背景、清晰分区、低噪声边框、合理留白、表格和列表可扫描。
- 不要做大面积渐变、装饰球、营销 hero、过度圆角卡片、纯炫技视觉。
- 不要把所有东西做成卡片套卡片；页面区域可以是全宽布局，重复对象才用卡片。
- 使用 AskOne 品牌，图标方向参考 D04：深蓝底、白色与亮蓝几何标志。
- 模式命名使用“快速问数”和“分析助手”，不要出现 Ask+。

建议视觉系统：

- 主色：深海军蓝 `#002B6B`，强调蓝 `#0089D6`，辅助金色 `#E8CDAA`。
- 背景：`#F7F8FA` 或接近白的冷灰，不要米色或大面积紫蓝渐变。
- 字体层级：页面标题 20-24px，模块标题 15-18px，表格/列表正文 13-14px。
- 圆角：常规 6-8px，输入框/按钮遵循企业产品风格，不要过度圆润。
- 密度：后台管理页偏紧凑，问数页输入区更舒展。

## Prompt 1: 配置中心总览

```text
Design a professional enterprise SaaS configuration center for a product named AskOne.

AskOne is an enterprise intelligent data Q&A and analytics platform. The current configuration center feels messy, text-heavy, and like a storage room. Redesign it into a clear control center with strong information architecture.

Page goal:
Help admins understand system readiness, project readiness, execution acceptance status, MCP/tool status, data source status, LLM profile status, and runtime health without reading long paragraphs.

Information architecture:
1. Left navigation with two groups:
   - System level: System Overview, LLM Profiles, Data Sources, Runtime Tools, Security & Audit
   - Project level: Project Overview, Project Bindings, Project MCP, Knowledge Assets, Execution Records
2. Main content should start with a compact header:
   - Title: Configuration Center
   - Subtitle: System-level and project-level operations are separated clearly.
   - Project selector or current project badge
   - Primary action: Run Health Check
3. Top summary strip with 4-5 status tiles:
   - System Ready
   - Current Project
   - LLM Profile
   - MCP Tools
   - Last Acceptance Run
4. Readiness checklist section:
   - Data source connected
   - Data model available
   - Knowledge assets configured
   - Quick Ask execution exists
   - Analyst execution exists
   - Artifact generated
   Each item should have state, last update, owner/scope, and one contextual action.
5. Operational sections:
   - Runtime tools registry: tool name, provider, version, enabled state, last health check
   - Recent executions: mode, status, trace id, latency, artifact count
   - Project MCP list: metadata, business terms, SQL examples, datasource query

Design rules:
- No long explanatory paragraphs. Replace long text with short labels, state chips, and concise helper text.
- No nested cards. Use sections, tables, status rows, and compact panels.
- Make system-level vs project-level unmistakable through navigation labels and scope badges.
- Use a restrained enterprise palette: deep navy, clear blue accents, neutral gray surfaces, small gold accent only for warnings/highlights.
- Use icons for status and actions, but keep the interface serious.
- Include empty, warning, and healthy states.
- Buttons should be consolidated: one primary action per section, secondary actions as icon buttons or kebab menu.
- The layout should work at desktop 1440px and tablet width.

Deliver a high-fidelity UI mockup. Do not create a marketing landing page.
```

## Prompt 2: 配置中心项目 MCP 与工具管理

```text
Design the Project MCP and Runtime Tools management page for AskOne, an enterprise intelligent data Q&A platform.

Business context:
Each project has its own accessible context and tools. The analyst mode loads project-scoped MCP tools such as metadata, business terms, SQL examples, and controlled datasource query. Runtime tools can include document, spreadsheet, image, and presentation generators. Tools have providers, versions, health status, and permissions.

Main user:
Platform admin or project admin who needs to see what the analyst can access and whether tools are safe and ready.

Page structure:
1. Header:
   - Title: Project MCP & Tools
   - Current project badge
   - Scope explanation in one short sentence
   - Primary action: Test Tool Access
2. Left or top segmented control:
   - Project MCP
   - Runtime Tools
   - Permissions
   - Logs
3. Project MCP tab:
   - Four MCP capability rows: Data Model Metadata, Business Terms, SQL Examples, Read-only Datasource Query
   - Each row shows status, exposed tool names, resource count, permission scope, last sync time
   - Each row has actions: View Details, Test
4. Runtime Tools tab:
   - Registry table with columns: Tool, Provider, Version, Enabled, Scope, Health, Last Used, Actions
   - Show example provider for presentation generation: ppt-master
   - Version management should feel deliberate, not hidden
5. Logs tab:
   - Tool call logs with execution id, user, project, tool, status, latency, artifact link

Design requirements:
- Make this feel like a governed enterprise tool registry, not a random list.
- Use compact tables and structured rows rather than verbose cards.
- Show clear distinction between "configured", "available to analyst", and "actually used".
- Avoid overusing text descriptions. Use badges, timestamps, small helper text.
- Use AskOne brand: deep navy and bright blue.
- Include a right-side detail drawer pattern for selected tool/MCP details.
- Include health states: ready, missing config, disabled, failed check.
```

## Prompt 3: AskOne 快速问数页面

```text
Design the Quick Ask page for AskOne, an enterprise intelligent data Q&A and analytics platform.

Problem:
The current ask page feels plain and operationally unclear. It has duplicate actions, weak hierarchy, and the user cannot immediately understand when to use Quick Ask vs Analyst Mode.

Page goal:
Let a business user ask a natural language data question, see generated SQL/answer/chart, and upgrade to Analyst Mode when the question needs deeper multi-step analysis or tool usage.

Core layout:
1. Top mode bar:
   - Product/page title: AskOne
   - Segmented control: Quick Ask / Analyst Mode
   - Runtime and execution status chips only when relevant
   - One contextual upgrade button: Switch to Analyst Mode
2. Main conversation/result area:
   - Current question shown as a compact message row
   - Answer summary area
   - Result tabs: Answer, Data Preview, Chart, SQL, Reasoning
   - SQL should be visible but not dominate the page
3. Bottom input composer:
   - Large but compact question input
   - Attachment button only if supported
   - Submit icon button
   - Stop button only while running
4. Suggested questions:
   - Display as compact chips or a small list below the input when empty
   - Do not create a large marketing-style hero section
5. Upgrade logic:
   - When an answer is incomplete or a user needs file/report/dashboard generation, show a subtle upgrade recommendation
   - Analyst Mode should inherit current conversation context

Design requirements:
- Serious enterprise analytics feel, not a chatbot toy.
- Avoid duplicated buttons: do not show multiple "Ask", "Generate", "Run" actions competing.
- Use consistent action placement.
- The input composer should be visually strong but not oversized.
- Preserve dense data readability.
- Desktop-first, but responsive to 1024px width.
- Include loading, success, error, and empty states.
- Use AskOne D04-style icon in the top bar.
```

## Prompt 4: AskOne 分析助手页面

```text
Design the Analyst Mode page for AskOne.

Business context:
Analyst Mode is the deeper reasoning mode. It can use project-scoped MCP tools, current conversation history, uploaded files, runtime tools, and can generate artifacts such as reports, spreadsheets, presentations, and charts.

Page goal:
Make the analyst workflow transparent and trustworthy. The user should understand what context/tools are loaded, what the analyst is doing, and where generated artifacts can be downloaded.

Core layout:
1. Top mode bar:
   - AskOne
   - Segmented control: Quick Ask / Analyst Mode
   - Session title
   - Runtime status chip
   - Stop session action as secondary/destructive
2. Main conversation:
   - User messages and analyst responses
   - Analyst responses can include:
     - Answer summary
     - Tool calls
     - Generated artifacts
     - SQL snippets
     - Follow-up recommendations
3. Right side context panel:
   - Current project
   - Loaded MCP tools
   - Data model/knowledge context
   - Runtime container
   - Artifacts generated in this session
4. Progress indicator:
   - Preparing session
   - Reading context
   - Calling tools
   - Generating answer
   - Finalizing artifacts
5. Artifact area:
   - Show file cards or table rows with name, type, created time, download action

Design requirements:
- The page should feel like a professional analysis workspace, not a chat-only interface.
- Tool calls should be visible but not noisy. Use collapsible rows.
- Avoid long loading text. Use concise status steps.
- Include clear distinction between model reasoning, tool execution, and final answer.
- The right context panel should reduce uncertainty: users can see exactly what the analyst can access.
- Use restrained colors and compact density.
```

## Prompt 5: 知识资产页面

```text
Design the Knowledge Assets area for AskOne.

Business context:
Data models, SQL pairs, and business instructions are knowledge assets. They are project-scoped and may be maintained by multiple users in one project. They should not feel like random configuration forms.

Page goal:
Help project admins and analysts manage the knowledge that improves generated SQL and business answers.

Information architecture:
1. Header:
   - Title: Knowledge Assets
   - Current project
   - Summary: Models, SQL Examples, Business Instructions
2. Three tabs:
   - Data Models
   - SQL Examples
   - Business Instructions
3. Each tab should show:
   - Search/filter
   - Ownership and updated time
   - Status: draft, active, needs review
   - Usage count or matched count
   - Review/approve action if applicable
4. Include a governance detail:
   - Who created it
   - Who last edited it
   - Whether it is project-wide
   - Whether it is used by Quick Ask or Analyst Mode

Design requirements:
- Treat this as a managed knowledge base, not as settings.
- Avoid long explanations. Use structured metadata and clear empty states.
- Include bulk actions but keep them secondary.
- Use tables for dense data and detail drawer for editing/reviewing.
```

## Prompt 6: 执行记录与验收流页面

```text
Design the Execution Records and Acceptance Flow page for AskOne.

Business context:
AskOne must prove that the full workflow works:
Quick Ask -> switch to Analyst Mode -> call tools -> generate artifact -> download -> configuration center shows execution record and tool log.

Page goal:
Provide an enterprise-grade operations view for admins and QA users.

Core layout:
1. Header:
   - Title: Execution & Acceptance
   - Current project
   - Primary action: Run Acceptance Check
2. Acceptance flow tracker:
   - Five steps:
     1. Quick Ask execution
     2. Context upgrade
     3. Analyst execution
     4. Tool call and artifact
     5. Record and logs visible
   - Each step has status, latest record, timestamp, and next action
3. Execution table:
   - Mode: Quick Ask / Analyst
   - Status
   - Trace ID
   - User
   - Latency
   - Tool count
   - Artifact count
   - Created time
4. Detail drawer:
   - Input
   - SQL
   - Tool calls
   - Artifacts
   - Error details if failed

Design requirements:
- Make this feel like an observability and QA surface.
- Use timelines, compact status chips, and tables.
- Avoid verbose cards and repeated text.
- Failed states should be actionable.
- Include filters by mode, status, user, date range, project.
```

## 给 Stitch 的统一补充说明

每次生成时都附加以下约束：

```text
Do not create a landing page. Do not create marketing copy. This is an internal enterprise data product.
Avoid decorative gradients, large hero sections, nested cards, and excessive explanatory text.
Prefer structured controls: segmented controls for modes, icon buttons for tools, tabs for views, tables for dense records, drawers for details, status chips for state, and compact empty states.
All Chinese UI text should be concise and professional.
Use "AskOne" as the product name.
Use "快速问数" and "分析助手" as the two user-facing modes.
Do not use "Ask+" in the UI.
```

