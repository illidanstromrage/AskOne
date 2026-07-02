# Zero-Fork Goose Platform Plan

更新时间：2026-06-27

## 1. 目标

在不改动 `goose-v1.39.0` 任何源码的前提下，把 Goose 的 Agent、ACP、MCP、skill、工具执行和会话能力接入 AskOne 问数平台，并支持多人、多项目、普通问数和深度分析。

最终形态：

- Goose 作为可替换的黑盒 runtime，只通过镜像、ACP、MCP 和环境变量接入。
- AskOne 平台负责用户、项目、权限、历史、产物、工具策略、审计和前端体验。
- Goose 升级只需要替换源码目录或 runtime 镜像，不影响 AskOne 的核心架构。
- 前端尽量贴近 Goose 原体验，但保留 AskOne 的 SQL、表格、结果卡片、看板和治理能力。

## 2. 不改 Goose 的边界

`goose-v1.39.0` 只做三件事：

1. 作为 runtime 镜像构建输入。
2. 作为 ACP/MCP 行为参考。
3. 作为 Goose 原 UI 的体验参考。

平台禁止做：

- 修改 `goose-v1.39.0/**`。
- 在平台代码中 import Goose Rust/React 内部模块。
- 依赖 Goose 本地 SQLite 作为业务历史源。
- 把项目权限、MCP、Skill、工具策略写进 Goose 全局配置。

平台允许做：

- 用 `apps/goose-runtime/Dockerfile` 编译 Goose CLI。
- 用 `goose serve` 暴露 ACP。
- 在 `session/new` 传入本轮 `mcpServers` 和 `_meta`。
- 通过 session/turn 上下文包注入平台侧事实、Manifest 和恢复信息。
- 用平台 MCP server 约束 `tools/list` 和 `tools/call`。
- 用环境变量关闭或限制 Goose 默认 builtins。

## 3. 总体架构

```mermaid
flowchart TD
  Browser["Browser / Web Client"] --> Web["apps/web: BFF + Orchestrator"]

  Web --> Auth["Auth / Project / Permission"]
  Web --> History["Platform History Store"]
  Web --> Artifacts["Artifact Store"]
  Web --> Audit["Audit / Tool Logs"]

  Web --> AskLite["Ask Lite Runtime: shared goose serve"]
  Web --> Manager["apps/goose-manager"]
  Manager --> DeepRuntime["Deep Analysis Runtime: userId + projectId container"]

  AskLite --> ACP1["Goose ACP /acp"]
  DeepRuntime --> ACP2["Goose ACP /acp"]

  ACP1 --> MCP["AskOne MCP Gateway"]
  ACP2 --> MCP
  MCP --> ToolPolicy["Project MCP + Runtime Tool Policy"]
  MCP --> Core["apps/core-api"]
  Core --> DataSource["Business Datasource"]

  MCP --> ExecMcp["Execution MCP inside deep runtime"]
  ExecMcp --> Artifacts
```

核心分层：

| 层 | 模块 | 职责 |
|---|---|---|
| Web/BFF | `apps/web` | 编排、会话、权限、上下文构建、结果保存、前端 API |
| Runtime Manager | `apps/goose-manager` | 创建、复用、回收 Deep Analysis 容器 |
| Runtime Image | `apps/goose-runtime` | 打包原生 Goose、AskOne skills、执行 MCP、Python 环境 |
| MCP Gateway | `apps/askone-mcp-server` 和 Web internal MCP | 项目工具暴露、策略检查、工具调用、产物注册 |
| Core/Data | `apps/core-api`、`metadata-service` | metadata、SQL 校验、只读执行 |
| Frontend | `apps/web/src/pages/home/*` | Goose-like 对话体验 + AskOne 结果组件 |

## 4. Runtime 模式

### 4.1 Ask Lite

用途：普通问数，高并发、轻工具、服务端化。

形态：

- 一个或少量常驻 `ask` Goose 服务。
- 禁用 execution MCP。
- 禁用 Goose 默认 builtins。
- 每个请求按 `projectId + userId + threadId/queryId` 创建或复用 Goose session。
- `session/new` 只挂载当前项目允许的问数 MCP：`metadata`、`business_terms`、`sql_examples`、`query`。

边界：

- 不支持附件、Python、PPT、Word、Excel、shell、本地文件和外部 MCP。
- 历史来自平台传入的 `histories` 和 Context Builder，不依赖 Goose 容器不被回收。
- 如果用户要求高级分析，前端引导切到 Deep Analysis。

### 4.2 Deep Analysis

用途：附件、Python、PPT、深度分析、长任务、多阶段产物。

形态：

- `goose-manager` 按 `runtimeKey` 创建或复用容器。
- 默认 `runtimeKey = user-{userId}-project-{projectId}`，也可显式配置成项目共享 `project-{projectId}` 或 session 级。
- 容器带 workspace、资源限制、idle timeout、只读 rootfs、tmpfs、只读 artifact volume。
- 容器内启动 `goose serve` 和 AskOne execution MCP。
- `session/new` 只挂载当前项目、本轮任务允许的 MCP server。

边界：

- Goose 容器只保存临时 runtime cache。
- 平台 DB 和 artifact store 是唯一业务事实源。
- 容器回收后，下次由 Context Builder 把历史摘要、最近消息、SQL、结果卡片和产物引用重新注入。

## 5. 会话与历史

### 5.1 事实源

平台保存：

- session：用户、项目、模式、runtimeKey、gooseSessionId、状态。
- messages：user/assistant 内容、结构化 artifacts、路由、错误。
- tool calls：工具名、参数摘要、状态、耗时、治理结果、错误。
- SQL/result：SQL、列、样例行、行数、图表 schema、结果卡片。
- artifacts：文件名、mime、大小、storageKey、visibility、owner、来源 message/tool/run。
- audit：谁在什么项目调用了什么工具，是否被阻断。

Goose 保存：

- 当前 runtime 内的 session conversation。
- 当前运行过程的通知和工具过程。
- 可丢弃、可重建、可随容器回收。

### 5.2 回收后的恢复

回收后不恢复 Goose 本地 DB，而是恢复业务上下文：

1. Web 从平台 DB 读取最近 N 轮消息。
2. 读取上一轮 SQL、结构化结果、图表 schema、artifact refs。
3. 生成 `conversationMemory` 和 `recoveryPackage`。
4. 新容器启动后，`session/new` 创建新 Goose session。
5. session 初始化上下文带入产品规则和 Manifest 边界。
6. turn 上下文带入历史种子、恢复包和本轮问题。

`recoveryPackage` 明确声明平台事实源：`ask_plus_message`、`artifact`、`ask_execution`、`tool_execution_log`。如果 `gooseSessionId` 仍可用，先尝试加载 Goose 原生 session；如果不可用，直接从平台历史、SQL、结果卡片和 artifact refs 重建上下文。这样动态沙箱回收不会丢历史，最多丢 Goose 内部未保存的临时推理上下文。

## 6. MCP 和工具治理

### 6.1 Goose 对齐原则

配置中心以 Goose 当前的能力模型为准：

- Goose 把外部能力加载为 extension，常见形态是 MCP server、built-in、platform extension 和 skill。
- Goose 的工具来自 MCP `tools/list`，不是平台上下文自己声明出来的工具。
- Goose extension config 里 `available_tools` 是工具 allowlist：空数组在 Goose 中表示该 extension 的全部工具可用，非空数组表示只开放这些工具。
- AskOne 不改 Goose 源码时，ACP `session/new` 只能动态传 `mcpServers`，不能直接传 Goose 内部 `available_tools` 字段。因此 AskOne 配置中心必须同时生成 Goose 视角的 `gooseExtensions` 预览，并由 AskOne MCP Gateway 的 `tools=list/call`、`tools=` 查询参数和 context token 实现等价 allowlist。
- 平台给 Goose 的会话上下文只表达通用运行规则和本轮 Manifest 边界，不写死 provider 名、工具实现名或项目专属工具名。

完整的配置中心、LLM、Skill、MCP、Runtime Profile、Provider、Result Product 和 Inspector 治理模型见 `docs/GOOSE_INSPIRED_PLATFORM_GOVERNANCE.md`。

### 6.2 工具加载原则

不让 Goose 启动时加载全部项目 MCP、全部 skill、全部工具。

正确方式：

- Goose runtime 启动保持最小能力。
- Orchestrator 每次 `session/new` 根据 `projectId + userId + taskType + toolPolicy` 生成 `mcpServers` 和平台侧 `gooseExtensions` Manifest。
- 平台先按 capability pack 过滤：`ask_lite` 只能使用 metadata/business_terms/sql_examples/query；`deep_analysis` 才允许 Python、PPT 和产物链路。
- MCP server 的 `tools/list` 只返回本轮允许的工具，对齐 Goose `available_tools` 的 allowlist 语义。
- MCP server 的 `tools/call` 再次校验权限、项目、工具策略和用户上下文。

### 6.3 工具分类

| 分类 | 例子 | Ask Lite | Deep Analysis |
|---|---|---:|---:|
| 元数据 | metadata、business_terms、sql_examples | 是 | 是 |
| 查询 | query | 是 | 是 |
| 结构化结果 | SQL、表格、结果卡片 | 是 | 是 |
| 代码执行 | python | 否 | 按项目策略 |
| 文件产物 | Excel、Word、图片、PDF | 否 | 按项目策略 |
| 演示文稿产物 | PPT/PPTX 生成 MCP 工具，provider 可替换 | 否 | 按项目策略 |
| 外部 MCP | 项目自定义 HTTP/SSE MCP | 否 | HTTP 默认 `ASK_PLUS_EXTERNAL_MCP_MODE=proxy` 走平台代理；`disabled` 关闭；`direct` 仅作明确兼容 |

### 6.4 Context Token 权限边界

当前内部 AskOne MCP 和 HTTP 外部 MCP proxy 都使用平台签发的短期 HMAC context token。旧的 `Authorization: Bearer INTERNAL_MCP_TOKEN` 继续保留，用于本地 execution MCP 和历史兼容，但不作为多人多项目权限的唯一边界。

- context token 包含 `projectId/userId/sessionId/allowedTools/allowedServers/expiresAt`。
- Ask Lite 和 Deep Analysis 在生成 `mcpServers` 时都会把本轮允许的工具、项目、用户和 session 写入 token。
- AskOne 内部 MCP 的 `tools/list` 会把请求工具和 token allowlist 求交集；`tools/call` 会在执行前再次校验 token、项目模块权限和项目工具策略。
- 外部 MCP proxy 的 `tools/list` 和 `tools/call` 都验签并与项目 MCP 清单求交集。
- 外部 MCP 必须由平台代理，避免 Goose 直接带全局凭据访问外部服务；HTTP MCP 已走 `/api/mcp/project-external/{serverKey}`，SSE/stdio 暂保持禁用或显式 `direct` 兼容。

## 7. 前端 Goose 原体验对齐

目标是重建 Goose-like 体验，不直接复用 Goose Desktop React 源码。

参考文件：

- `goose-v1.39.0/ui/desktop/src/components/BaseChat.tsx`
- `goose-v1.39.0/ui/desktop/src/components/ChatInput.tsx`
- `goose-v1.39.0/ui/desktop/src/components/GooseMessage.tsx`
- `goose-v1.39.0/ui/desktop/src/components/UserMessage.tsx`
- `goose-v1.39.0/ui/desktop/src/components/ToolCallWithResponse.tsx`
- `goose-v1.39.0/ui/desktop/src/components/ProgressiveMessageList.tsx`
- `goose-v1.39.0/ui/desktop/src/theme/theme-tokens.ts`

### 7.1 对齐范围

优先对齐：

- 左侧会话导航 + 中央对话流 + 底部 composer。
- 用户消息右侧窄气泡。
- 助手消息正文不包大卡片，保持阅读流。
- 工具调用展示为细边框、可展开、带状态点的条目。
- 正在执行时显示轻量 loading/status，而不是大段占位卡片。
- 输入框固定底部，支持停止、附件、发送、草稿。
- 消息列表渐进渲染和自动滚动。

AskOne 保留：

- SQL tab。
- 数据表格。
- 结果卡片/图表。
- 产物卡片。
- 工具审计和治理信息。
- 保存为视图、固定到看板、保存 SQL Pair。

暂不对齐：

- Goose Desktop 的 Electron、菜单、系统托盘、更新、全局快捷键。
- Goose 的 provider/extension 设置页。
- Goose 的 full MCP UI iframe 能力，除非 AskOne 后续明确需要。

### 7.2 前端组件拆分

建议新增一组 AskOne 自己的 Goose-like 组件：

```text
apps/web/src/components/pages/home/gooseLike/
  GooseLikeShell.tsx
  GooseLikeMessageList.tsx
  GooseLikeUserMessage.tsx
  GooseLikeAssistantMessage.tsx
  GooseLikeToolCall.tsx
  GooseLikeComposer.tsx
  GooseLikeRuntimeStatus.tsx
  tokens.ts
```

替换策略：

- 第一阶段只改 Ask+ 页面 `apps/web/src/pages/home/ask-plus/[id].tsx`。
- 普通 Ask 保持现状，等 Ask+ 验收后再抽公共 shell。
- 原 `AskOneResultTabs` 不重写，只嵌进 assistant message 下方。
- 工具过程先消费现有 `toolCalls/runtimeEvents/executionProgress`，不要求后端改协议。

### 7.3 视觉原则

- 页面是工作台，不做营销页。
- 8px 以内圆角为主，避免卡片套卡片。
- 中央正文宽度约 `min(960px, viewport - sidebar)`。
- 助手正文透明背景，工具和结果才使用轻量边框。
- 状态和治理信息默认折叠，用户结果优先。
- 颜色使用中性灰、细边框、少量蓝色强调，避免大面积单色主题。

## 8. 升级策略

### 8.1 Goose 升级流程

1. 新 Goose release 解压或 checkout 到 `goose-vX.Y.Z`。
2. 设置 `GOOSE_SOURCE_CONTEXT=../../goose-vX.Y.Z`。
3. 设置 `GOOSE_VERSION=X.Y.Z`。
4. 构建 `wren-askdata-goose:X.Y.Z-askone.N`。
5. 跑 ACP contract smoke：
   - 命令：`cd apps/web && GOOSE_ACP_SMOKE_URL=http://127.0.0.1:3100 yarn smoke:goose-contract`
   - 可选 MCP：`GOOSE_ACP_SMOKE_MCP_URL=http://127.0.0.1:3000/api/mcp/askone?projectId=23 GOOSE_ACP_SMOKE_MCP_TOKEN=$INTERNAL_MCP_TOKEN`
   - 覆盖：`/health`、ACP `initialize`、`session/new`、`session/load`、可选 `session/prompt`、`session/cancel`、`_goose/unstable/tools/list`、MCP `initialize/tools/list`。
   - 注意：`GOOSE_ACP_SMOKE_URL` 必须指向 AskOne 构建出来的 `goose serve` runtime。桌面版 `Goose.app` 的 `goosed agent` 也可能占用 `3100` 并通过 `/health`，但不一定暴露 AskOne 依赖的 Goose custom ACP methods，不能作为升级验收目标。
6. 跑 Ask Lite 和 Deep Analysis 端到端 smoke。
7. 灰度切换 `GOOSE_RUNTIME_IMAGE`。

### 8.2 兼容层

稳定接口只放在平台侧：

- `apps/web/src/server/askPlus/gooseAcpClient.ts`
- `apps/web/src/server/askPlus/runtime.ts`
- `apps/web/src/server/askNative/runtime.ts`
- `apps/goose-manager/src/server.js`
- `apps/askone-mcp-server/src/server.js`

如果 Goose ACP 有字段变化，只在兼容层适配，不把变化扩散到业务页面和工具实现。

## 9. 并行工作包

### Workstream A：Zero-Fork Runtime Baseline

范围：

- `apps/goose-runtime`
- `apps/goose-manager`
- `deploy/docker`
- `scripts/prepare_goose_cargo_vendor.sh`

目标：

- 默认从 `goose-v1.39.0` 构建。
- Goose builtins 显式由环境变量控制。
- Ask Lite 默认不开 builtins 和 execution MCP。
- Deep Analysis 默认只开 `skills`，工具能力通过 MCP 挂载。
- Runtime image label 标出 Goose version。

验收：

- `rg` 确认平台脚本不再默认依赖旧 `goose/`。
- `docker compose config` 能解析 `goose_source`。
- `goose-manager /health` 返回 runtime policy 和 builtin 策略。

### Workstream B：Orchestrator 和 Context Builder

范围：

- `apps/web/src/server/askPlus/runtime.ts`
- `apps/web/src/server/askNative/runtime.ts`
- `apps/web/src/server/askPlus/gooseAcpClient.ts`
- Ask+/Ask API handlers

目标：

- 把 Ask Lite 和 Deep Analysis 的上下文构建显式模块化。
- 明确 `taskType=ask_lite | deep_analysis`。
- 回收后用平台历史重建上下文。
- 保存 Goose session id 但不把它当事实源。
- 对 ACP 超时、取消、空输出、session load 失败有统一错误分类。

验收：

- 单测覆盖历史种子、跟进问题、容器回收后的新 session。
- smoke 覆盖 Ask Lite 多项目并发不串权限。
- smoke 覆盖 Deep Analysis 回收后继续会话。

### Workstream C：MCP 和工具治理

范围：

- `apps/web/src/server/projectMcpRegistry.ts`
- `apps/web/src/server/askPlus/runtimeMcpServers.ts`
- `apps/web/src/server/mcpExternalProxy.ts`
- `apps/web/src/pages/api/mcp/project-external/[serverKey].ts`
- `apps/web/src/server/runtimeTools/registry.ts`
- `apps/askone-mcp-server/src/server.js`
- `apps/web/src/pages/api/mcp/askone.ts`

目标：

- 统一工具白名单计算。
- `tools/list` 和 `tools/call` 双层策略一致。
- 普通 Ask 只能看到问数工具。
- Deep Analysis 根据项目工具策略暴露 Python/PPT/外部 MCP；HTTP 外部 MCP 默认只暴露平台代理 URL，不把外部 endpoint 和密钥交给 Goose。
- Ask Lite、Deep Analysis、外部 MCP proxy 都使用 HMAC context token；MCP 入口以 token 的项目、用户、工具 allowlist 为执行边界。

验收：

- 单测覆盖禁用工具不出现在 `tools/list`。
- 单测覆盖绕过前端直接 `tools/call` 被阻断。
- 审计记录包含 project/user/tool/governance。

### Workstream D：历史、产物和结果卡片

范围：

- Ask+ session/message API。
- artifact 注册和下载 API。
- result tabs 和 dashboard pin API。
- tool log / runtime events。

目标：

- SQL、表格、结果卡片、文件产物全部平台保存。
- assistant message 的 artifacts 成为前端唯一渲染输入。
- 工具输出只作为证据，不要求 Goose 保存业务结果。
- 容器回收后仍可打开历史结果、下载产物、固定看板。
- artifact 下载同时校验项目权限和 visibility/owner；用户上传和用户生成产物默认按 owner 隔离，内部服务凭短期/内部 token 读取。

验收：

- 删除或回收 runtime 后，历史页仍能展示 SQL/表格/卡片/产物。
- artifact 下载不依赖容器存在。
- 同项目不同人员不能绕过 visibility 下载别人的私有产物。
- message-result 重算不会污染旧产物。

### Workstream E：Goose-like Frontend

范围：

- `apps/web/src/pages/home/ask-plus/[id].tsx`
- `apps/web/src/components/pages/home/gooseLike/*`
- `apps/web/src/components/pages/home/result/*`
- home sidebar 少量适配

目标：

- Ask+ 对话体验接近 Goose Desktop。
- 消息、工具、进度、composer 抽成小组件。
- 保留 AskOne 结果 tabs 和治理能力。
- 普通 Ask 后续复用同一套 shell。

验收：

- Playwright 截图：空会话、执行中、有 SQL、有图表、有产物、移动端。
- 文字不溢出、不重叠。
- 输入框固定、停止按钮可用、附件入口可用。
- 工具过程默认清爽，展开后能看审计。

### Workstream F：观测、安全和运行手册

范围：

- `apps/goose-manager/src/observability.js`
- runtime events API。
- docs runbook。
- production readiness scripts。

目标：

- 能看 runtime 是否存活、属于谁、哪个项目、为什么回收。
- 能看容器资源限制、安全 posture、日志摘要。
- 能从 UI 打开 runtime snapshot，但不泄漏密钥或内部路径给普通用户。
- 补齐升级和回滚手册。

验收：

- 管理员能看到 runtime 列表和诊断。
- 非管理员看不到其他项目 runtime。
- readiness check 覆盖 Ask Lite、Deep Analysis、MCP、artifact。

### Workstream G：测试和上线灰度

范围：

- 单元测试。
- smoke scripts。
- Docker compose。
- offline package。

目标：

- 每个工作包有独立测试。
- 最后有一套端到端验收。
- 支持灰度切新 Goose 镜像。

验收：

- `gooseAcpClient` contract tests 通过。
- Ask Native runtime tests 通过。
- Ask+ runtime and artifact tests 通过。
- compose config 和 production readiness check 通过。

## 10. 并行节奏

建议分三轮。

### Round 1：合同冻结和基线

并行：

- A 做 runtime baseline。
- B 梳理 context builder 和 ACP 兼容层。
- C 梳理 MCP/tool policy。
- E 做前端 Goose-like 组件设计和静态样式，不接真实 API。

产出：

- runtime 可构建。
- 平台上下文合同定稿。
- 前端静态样式截图。

### Round 2：功能接入

并行：

- B 接 Ask Lite/Deep Analysis context。
- C 接工具策略和审计。
- D 接历史、产物、结果卡片保存。
- E 接真实 Ask+ API 和 result tabs。

产出：

- Ask Lite 可多人多项目。
- Deep Analysis 可容器回收后继续。
- Ask+ 前端接近 Goose 原体验。

### Round 3：硬化和灰度

并行：

- F 做观测、安全和运行手册。
- G 做 smoke、Playwright 和 compose/offline。
- A 做 Goose 新版本替换演练。

产出：

- 可以上线试点。
- 可以灰度升级 Goose。
- 可以快速回滚 runtime 镜像。

## 11. 当前仓库基线

已经存在的有利基础：

- `ask` 常驻服务已存在，普通 Ask 走 Goose ACP。
- Ask+ 已能通过 `goose-manager` 创建/复用 runtime。
- `buildNativeMcpServers` 和 `buildAskNativeMcpServers` 已按项目生成 MCP server。
- `apps/askone-mcp-server` 的 `tools/list` 和 `tools/call` 已有策略检查。
- `runtime.ts` 已有 conversation memory 和 seed context。
- Ask+ 前端已有 SQL、表格、结果卡片、产物和 runtime trace。

本轮已做的基线调整：

- Docker compose 默认 Goose source 改为 `goose-v1.39.0`。
- Runtime image label 增加 Goose version。
- Goose builtins 改为环境变量显式控制。
- `goose-manager` 创建动态容器时显式传入 builtin 策略。
- 离线 vendor 脚本支持 `GOOSE_SOURCE_DIR`。

这些调整都在平台侧，没有改 `goose-v1.39.0`。

## 12. 风险和决策

| 风险 | 决策 |
|---|---|
| Goose ACP unstable 接口变化 | 只在 `gooseAcpClient` 兼容层消化 |
| 共享 Ask 服务串项目 | 每次 session/new 挂本轮 MCP，MCP call 再校验 project/user |
| 容器回收丢历史 | 平台 DB/artifact store 为事实源，Context Builder 重建 |
| 前端直接复制 Goose UI 造成升级冲突 | 只复刻交互和视觉语言，不 import Goose UI |
| 外部 MCP 凭据泄漏 | 平台代理和短期 context token，避免 Goose 持有全量密钥 |
| Python/PPT 长任务占满 runtime | Deep Analysis 才开放，资源限制、超时、分阶段执行 |

## 13. 下一步执行建议

先冻结本规划，再分派并行工作。

推荐并行分工：

1. Runtime agent：执行 Workstream A。
2. Orchestrator agent：执行 Workstream B。
3. MCP governance agent：执行 Workstream C。
4. Frontend agent：执行 Workstream E。
5. Persistence/Artifact agent：执行 Workstream D。
6. QA/Observability agent：执行 Workstream F/G。

每个 agent 必须遵守：

- 不改 `goose-v1.39.0/**`。
- 不跨工作包改无关文件。
- 每个工作包完成后先跑本包测试。
- 集成前由主线程统一 review 和跑 smoke。
