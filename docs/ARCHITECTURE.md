# Wren AskData Platform 架构文档

## 1. 架构定位

当前平台是一个“问数优先、Agent 可演进”的 WrenAI 整合版本。

设计基线：

- 用 `apps/web` 保留 legacy GenBI 产品体验。
- 用 `apps/core-api` 承接最新 Wren Core，作为所有 SQL 规划、校验、执行的统一边界。
- 用 `apps/goose-runtime`、Compose `ask` 服务、`apps/goose-manager` 和 `apps/askone-mcp-server` 承接原生 Goose Runtime：普通 Ask Lite 走常驻 `ask` 服务，Ask+ 走项目级 runtime。
- 用 `packages/wren-langchain` 为后续 Data Agent Runtime 提供 Tool SDK。

## 2. 代码结构

```text
wren-askdata-platform/
  apps/
    web/                 # legacy wren-ui，Next.js + Apollo BFF
    core-api/            # 新增，Wren Core HTTP Adapter
    metadata-service/    # 新增，独立项目元数据服务
    goose-runtime/       # 原生 Goose Runtime 镜像与 AskOne skills
    goose-manager/       # Goose Runtime 容器生命周期管理
    askone-mcp-server/   # AskOne MCP 工具服务
  goose-v1.39.0/         # 上游 Goose 原生源码快照，仅供 goose-runtime 编译 CLI 和行为参考
  packages/
    wren-core/           # main-2 core，Rust/Python/WASM/MDL/CLI
    wren-langchain/      # main-2 LangChain SDK
  deploy/
    docker/              # 本地 compose 样例
  docs/
```

## 3. 组件图

```mermaid
flowchart TD
  User[用户 / API 调用方] --> Web[apps/web: Next.js + Apollo BFF]
  Web --> MetaDB[(PostgreSQL / SQLite: UI 元数据)]
  Web --> CoreAPI[apps/core-api: Wren Core HTTP Adapter]
  Web --> Metadata[apps/metadata-service: Project Context]
  Web --> AskService[compose ask: Ask Lite service]
  Web --> GooseManager[apps/goose-manager: Runtime Lifecycle]
  Web --> MCPServer[apps/askone-mcp-server: AskOne MCP Tools]

  CoreAPI --> Metadata
  AskService --> MCPServer
  AskService --> LLM[LLM Gateway]
  GooseManager --> GooseRuntime[apps/goose-runtime: native goose serve]
  GooseRuntime --> MCPServer
  GooseRuntime --> LLM

  CoreAPI --> WrenPy[packages/wren-core/core/wren: Python SDK]
  WrenPy --> RustCore[packages/wren-core/core/wren-core: Rust + DataFusion]
  WrenPy --> DataSources[(业务数据源)]

  FutureAgent[未来 LangChain Runtime] --> Tools[Tool Registry]
  Tools --> CoreAPI
  Tools --> MCPServer
  Tools --> Memory[(Agent Memory)]
```

## 4. 问数主链路

```mermaid
sequenceDiagram
  participant U as User
  participant W as apps/web
  participant G as Goose ACP Runtime
  participant M as AskOne MCP
  participant C as apps/core-api
  participant E as WrenEngine
  participant D as Data Source

  U->>W: 提问
  W->>G: Ask Lite 常驻服务 / Ask+ 项目 runtime ACP message
  G->>M: metadata / sql_examples / query
  M->>C: preview / dry-plan / query
  C->>E: WrenEngine.dry_plan/query/dry_run
  E->>D: 执行规划后的 SQL
  D-->>E: 查询结果
  E-->>C: Arrow Table
  C-->>M: columns + data
  M-->>G: 工具结果
  G-->>W: 候选 SQL / 解释 / 执行证据
  W-->>U: 表格 / 图表 / 解释
```

部署语义链路：

```mermaid
sequenceDiagram
  participant W as apps/web
  participant C as Project Context Cache

  W->>C: sync metadata-service project_id -> manifest/dataSource
  C-->>W: deployment status
```

## 5. 服务边界

### apps/web

职责：

- 前端页面。
- Apollo GraphQL BFF。
- 项目、数据源、MDL、模型、关系、Dashboard、Chart、SQL Pair、Instruction 管理。
- 对外 OpenAPI。

不应该承担：

- 直接执行数据库查询。
- 作为 AI Service 的 SQL 执行代理。
- 直接 import Wren Core。

### Ask / Ask+ Goose Runtime

职责：

- 普通 Ask Lite 由 Compose `ask` 常驻服务承接问数 Prompt、MCP 工具调用和 SQL 候选生成。
- Ask+ 的深度分析、附件、Python、产物和长任务编排。
- 按项目策略加载 AskOne MCP 工具，并把执行证据写回 Web。

普通 Ask 不开放附件、Python、产物、shell、本地文件或外部 MCP，只复用 Ask+ 的 Goose ACP 协议、结果结构和执行证据。`ask` 是全局常驻进程，但会按 `projectId + threadId/queryId` 建立会话，并在 `session/new` 绑定本轮项目的大模型 provider/model，避免跨项目上下文或模型配置串用。

Goose 原生 system prompt 和 custom prompt 的边界：

- Goose 全局 system prompt、`GOOSE_SYSTEM_PROMPT_FILE_PATH`、`/config/prompts` 只能放通用运行规则，不放项目、用户、权限、MCP、Skill、附件或业务口径。
- AskOne 的产品级规则通过 Goose ACP session system prompt 注入，按普通 Ask Lite / Ask+ 分别版本化。
- 项目 MCP、Skill、工具策略、自定义业务要求、当前用户、当前会话历史和附件上下文只能在 session/turn 级 prompt 中注入。
- 普通 Ask 和 Ask+ 都必须按 `projectId + userId + sessionId/threadId/queryId` 隔离 Goose session、执行证据和工具上下文；全局共用的是服务进程，不是上下文。

`core-api` 的项目上下文来源：

- `apps/web` 部署语义时同步 `metadata-service`。
- `core-api` 收到只带 `projectId`、未带 manifest 的请求时，会从 `metadata-service` 获取项目上下文。
- 当前 metadata-service 第一版使用内存存储，生产阶段应替换为持久化存储和服务间鉴权。

### apps/core-api

职责：

- 封装 `WrenEngine`。
- 提供 HTTP API：`dry-plan`、`dry-run`、`preview`、`execute`。
- 兼容 legacy `/v1/mdl/*` 路径。
- 统一错误格式。
- 后续承接连接池、安全策略、审计、多租户隔离。

### packages/wren-core

职责：

- 最新 Wren Core。
- 语义 SQL 转换。
- 数据源连接。
- Python SDK、CLI、WASM。

### packages/wren-langchain

职责：

- 后续 Data Agent 的工具基础。
- 提供 `wren_query`、`wren_dry_plan`、`wren_list_models`、Memory tools。

## 6. Core API 接口

核心接口：

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/health` | 健康检查 |
| `GET` | `/version` | 版本信息 |
| `POST` | `/v1/query/dry-plan` | 返回规划后的方言 SQL |
| `POST` | `/v1/query/dry-run` | 校验 SQL 能否执行 |
| `POST` | `/v1/query/preview` | 执行并返回预览结果 |
| `POST` | `/v1/query/execute` | 执行并返回结果 |
| `POST` | `/v1/query/raw` | 原始执行入口 |

legacy 兼容接口：

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET/POST` | `/v1/mdl/dry-plan` | 兼容 `wren-ui` 旧 dry-plan |
| `GET/POST` | `/v1/mdl/dry-run` | 兼容 `wren-ui` 旧 dry-run |
| `GET/POST` | `/v1/mdl/preview` | 兼容 `wren-ui` 旧 preview |
| `POST` | `/v1/mdl/validate/column_is_valid` | 兼容 column validate |
| `GET` | `/v1/mdl/status` | 兼容 deploy status |
| `PATCH` | `/v1/config` | 兼容 config patch |
| `POST` | `/v1/data-source/duckdb/query` | 兼容 DuckDB raw metadata query |

## 7. 解耦原则

允许依赖方向：

```text
web -> core-api
web -> ask
web -> goose-manager / goose-runtime
ask -> askone-mcp-server
goose-runtime -> askone-mcp-server
askone-mcp-server -> core-api / metadata-service
core-api -> wren-core
agent-runtime -> tool-registry -> core-api / askone-mcp-server
```

禁止依赖方向：

```text
tool -> web GraphQL 执行 SQL
core-api -> web
wren-core -> web / goose
tool -> web internal resolver
```

## 8. 部署拓扑

本地开发：

```text
web:3000
core-api:8000
goose:3100
ask:3110 -> 3100
goose-manager:3200
askone-mcp-server:3300
qdrant:6333
postgres:5432
```

生产建议：

- `web`：无状态，多副本。
- `core-api`：无状态 API，多副本；内部做连接池。
- `goose-manager`：负责 runtime 容器生命周期。
- `askone-mcp-server`：无状态 MCP 工具服务，可按工具负载扩展。
- `qdrant`：StatefulSet 或托管向量库。
- `postgres`：托管数据库优先。
- `redis`：后续任务队列、缓存、限流和分布式锁。

## 9. 当前限制

- `core-api` 已支持 legacy DuckDB raw query 入口，但 DuckDB session/init SQL 目前仍是兼容空操作，还不能完全替代旧 `wren-engine` 的 session 能力。
- `wren_core_api` 当前不缓存数据源连接信息，preview/execute 仍需要后续引入安全的 connection resolver。
- Manifest 版本转换尚未系统实现。
- Docker Compose 是整合样例，依赖本机能成功构建 `wren-core-py`。
- 查询权限、审计、连接池、多租户隔离还未实现。
