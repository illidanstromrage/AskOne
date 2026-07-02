# AskOne 代码结构详解

本文档说明当前仓库的代码组织、服务边界、主要调用链和常见需求的修改位置。它用于帮助开发时按系统架构拆分工作，减少大范围混改。

## 1. 总体结构

当前仓库是一个多服务平台，不是单一前端项目。根目录核心结构如下：

```text
wren-askdata-platform/
  apps/
    web/                    # 主前端、Next.js API、GraphQL BFF、配置中心、Ask/Ask+
    core-api/               # Wren Core Python SDK 的 HTTP 封装
    metadata-service/       # 项目上下文和元数据服务
    goose-manager/          # Goose runtime 容器管理服务
    goose-runtime/          # Goose 项目运行时镜像、skills 和启动脚本
    askone-mcp-server/      # AskOne MCP 工具服务
    docling-parser/         # Docling/OCR 视觉解析预留实现，当前不参与默认构建
  packages/
    wren-core/              # Wren Core 语义执行核心
    wren-langchain/         # LangChain SDK 和后续 Data Agent 基础能力
  goose/                    # 精简后的 Goose 原生源码
  deploy/docker/            # Docker Compose、本地和生产环境样例
  docs/                     # 架构、开发、测试、上线、治理文档
  scripts/                  # 离线镜像、生产检查、文档生成脚本
  projects/                 # 示例项目或项目资产入口
  dist/                     # 构建产物或分发产物
```

整体可以理解为：

```text
用户浏览器
  -> apps/web
     -> Postgres
     -> core-api
     -> metadata-service
     -> ask / goose-manager
     -> askone-mcp-server
     -> docling-parser (reserved, disabled by default)
```

`apps/web` 是最核心的入口，它同时承担前端页面、后端 BFF、GraphQL、配置中心、Ask 主链路和 Ask+ 编排职责。

## 2. 运行服务边界

`deploy/docker/docker-compose.yaml` 定义了当前主要服务。

| 服务                | 目录                           | 默认端口 | 职责                                                        |
| ------------------- | ------------------------------ | -------- | ----------------------------------------------------------- |
| `web`               | `apps/web`                     | `3000`   | 前端页面、Next.js API、GraphQL BFF、Ask/Ask+ 编排、配置中心 |
| `core-api`          | `apps/core-api`                | `8000`   | Wren Core HTTP API，负责语义模型执行、SQL preview/execute   |
| `metadata-service`  | `apps/metadata-service`        | `8090`   | 项目上下文、统一配置和元数据读取                            |
| `ask`               | `apps/goose-runtime` + `goose` | `3110 -> 3100` | 普通 Ask Lite 常驻服务，只开放问数工具                     |
| `goose`             | `apps/goose-runtime` + `goose` | `3100` | Goose native runtime 镜像/默认服务，供 Ask+ runtime 使用    |
| `goose-manager`     | `apps/goose-manager`           | `3200`   | 启动、复用、预热和回收 Ask+ 项目级 Goose runtime 容器       |
| `askone-mcp-server` | `apps/askone-mcp-server`       | `3300`   | 独立 MCP 工具服务，提供文档、PPT、Python 等工具能力         |
| `docling-parser`    | `apps/docling-parser`          | `3400`   | Docling/OCR 视觉解析预留服务，默认不构建、不启动、不参与附件处理 |
| `postgres`          | Docker image                   | `5432`   | Web、metadata-service 等持久化数据库                        |
| `qdrant`            | Docker image                   | `6333`   | 向量库预留服务                                              |

## 3. apps/web

`apps/web` 是系统中最复杂、最容易改乱的部分。它同时包含：

- Next.js 页面。
- Next.js API routes。
- GraphQL BFF。
- 数据库 migrations。
- Ask 主链路。
- Ask+ 长任务编排。
- 配置中心。
- 权限、用户、项目、数据源、模型治理。
- smoke 测试脚本。

### 3.1 关键目录

```text
apps/web/
  src/pages/                # Next.js 页面和 API routes
  src/components/           # React 组件
  src/hooks/                # 前端 hooks
  src/apollo/               # Apollo client/server，legacy GraphQL BFF 主体
  src/server/               # Web 侧服务端通用逻辑，Ask+、artifact、runtime 等在这里
  src/lib/                  # auth、roles、authorization、配置、项目等平台通用能力
  src/utils/                # 前后端工具函数和展示辅助逻辑
  migrations/               # Knex 数据库迁移
  scripts/                  # smoke 测试脚本
  e2e/                      # Playwright e2e 测试
```

### 3.2 页面层

主要页面在：

```text
apps/web/src/pages/
  login.tsx                         # 登录页
  home/index.tsx                    # Ask 主入口
  home/[id].tsx                     # Ask 主会话页
  home/ask-plus/index.tsx           # Ask+ 首页或会话入口
  home/ask-plus/[id].tsx            # Ask+ 会话页
  home/dashboard.tsx                # 运营看板/仪表板
  modeling.tsx                      # 数据模型
  knowledge/instructions.tsx        # 业务术语/指令
  knowledge/question-sql-pairs.tsx  # 问题与 SQL
  settings/index.tsx                # 配置中心
  settings/datasources.tsx          # 数据源配置
  setup/*.tsx                       # 首次接入数据源、模型、关系
```

修改用户能看到的页面布局、样式、交互，通常先看这里和 `src/components`。

### 3.3 API routes

Next.js API routes 在：

```text
apps/web/src/pages/api/
```

主要分组：

```text
api/auth/*                         # 登录、登出、当前用户
api/bootstrap/*                    # 初始化管理员和启动状态
api/config-center/*                # 配置中心接口
api/ask-plus/*                     # Ask+ 会话、runtime、事件
api/ask/*                          # Ask 执行记录
api/ask_task/*                     # Ask 主链路 streaming
api/v1/*                           # legacy Ask/SQL/Chart API 兼容接口
api/mcp/askone.ts                  # MCP 对外入口
api/internal/mcp/policy/check.ts   # 内部 MCP 工具策略校验
api/internal/mcp/tools/call.ts     # 内部 MCP 工具调用
api/internal/artifacts/register.ts # runtime 注册 artifact
api/artifacts/[id].ts              # artifact 下载
api/graphql.ts                     # GraphQL 入口
```

如果问题发生在“请求发出去以后”，先查 `pages/api`。如果问题是“页面状态、闪烁、刷新”，先查页面和组件。

### 3.4 GraphQL BFF

GraphQL 主要在：

```text
apps/web/src/apollo/server/
```

关键分层：

```text
adaptors/       # 调用 Goose Ask、core-api、旧 engine 等外部服务
repositories/   # 数据库表访问
services/       # 业务服务，项目、模型、问数、SQL、dashboard 等
resolvers/      # GraphQL resolver
models/         # GraphQL/业务模型
mdl/            # 语义模型 Manifest/MDL 构建
backgrounds/    # 后台任务，例如 chart、推荐问题、answer tracker
utils/          # knex、logger、sse、error、sql format 等
```

传统 Ask 主链路、模型管理、数据源、Dashboard 很多逻辑还在 Apollo BFF 里。不要把 Ask+ 的新逻辑直接塞进 GraphQL 旧服务，除非它本来就是 legacy Ask 链路的一部分。

### 3.5 Ask+ 服务端逻辑

Ask+ 主要在：

```text
apps/web/src/server/askPlus/
```

当前关键文件：

```text
runtime.ts                   # runtime 获取、调用、预热、状态逻辑
gooseAcpClient.ts            # 和 Goose ACP/runtime 通信
runtimeAuthorization.ts      # runtime 权限
runtimeCapabilities.ts       # runtime 能力描述
runtimeCorrelation.ts        # runtime 与项目/会话关联
runtimeEvents.ts             # runtime 事件
runtimeInspection.ts         # runtime 观测
runtimeMcpServers.ts         # MCP server 配置
runtimeReadiness.ts          # runtime 就绪检查
artifactContract.ts          # artifact 契约
failureClassification.ts     # 失败分类
upgradeContext.ts            # 上下文升级
```

Ask+ 相关问题通常按下面方式定位：

| 问题                           | 优先看                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| 新建会话、发消息、状态不对     | `pages/api/ask-plus/*`                                                                   |
| Goose runtime 没起来、复用异常 | `src/server/askPlus/runtime.ts`                                                          |
| 执行过程、事件、容器管理显示   | `runtimeEvents.ts`、`runtimeInspection.ts`                                               |
| tool 权限、MCP 策略            | `runtimeMcpServers.ts`、`src/server/runtimeTools/*`、`pages/api/internal/mcp/*`          |
| artifact 注册、下载、权限      | `src/server/artifacts.ts`、`api/internal/artifacts/register.ts`、`api/artifacts/[id].ts` |
| 失败后一直转圈                 | `failureClassification.ts`、`runtimeEvents.ts`、前端会话页状态处理                       |

### 3.6 平台权限与配置

通用权限、角色、项目、配置相关逻辑在：

```text
apps/web/src/lib/
  auth.ts
  authorization.ts
  roles.ts
  functionalModules.ts
  dataAccessPolicy.ts
  platformConfig.ts
  platformStatus.ts
  projects.ts
  audit.ts
  configHistory.ts
```

配置中心 API 在：

```text
apps/web/src/pages/api/config-center/
```

配置中心 UI 在：

```text
apps/web/src/pages/settings/
apps/web/src/components/settings/
```

涉及“登录失败、用户角色、新用户密码、无权限菜单闪烁、配置写不进去”等问题，优先查这些目录。

### 3.7 前端组件

常见组件目录：

```text
apps/web/src/components/sidebar/       # 左侧导航、项目/模型/会话树
apps/web/src/components/pages/home/    # 首页、Ask 相关组件
apps/web/src/components/pages/setup/   # 数据源接入流程
apps/web/src/components/pages/knowledge/
apps/web/src/components/settings/      # 配置中心组件
apps/web/src/components/modals/        # 弹窗
apps/web/src/components/chart/         # 图表
apps/web/src/components/table/         # 表格
```

前端状态和行为 hooks 在：

```text
apps/web/src/hooks/
```

例如：

```text
useHomeSidebar.tsx
useAskPrompt.tsx
useAskingStreamTask.tsx
useTextBasedAnswerStreamTask.tsx
useSetupConnection*.tsx
```

### 3.8 数据库迁移

数据库迁移在：

```text
apps/web/migrations/
```

这里包含项目、模型、问数、线程、dashboard、Ask+、artifact、tool execution log 等表结构。涉及新增字段、权限表、运行记录、artifact ACL 等，需要新增 migration，而不是直接改已有 migration。

### 3.9 Smoke 测试

主要脚本在：

```text
apps/web/scripts/
  ask-mainline-smoke.js
  ask-plus-session-smoke.js
  ask-plus-enterprise-smoke.js
  ask-plus-concurrent-smoke.js
  ask-plus-long-artifact-smoke.js
  ask-plus-runtime-auth-smoke.js
  ask-plus-warehouse-long-smoke.js
  non-admin-permission-smoke.js
```

Ask+、权限、多用户、长任务、artifact 相关改动，至少应跑对应 smoke。

## 4. apps/goose-manager

目录：

```text
apps/goose-manager/
  src/server.js
  src/runtime-config.js
  src/runtime-config.test.js
```

职责：

- 管理 Goose runtime 容器。
- 根据 runtimeKey/project/user/session 等策略复用或启动容器。
- 处理预热、idle timeout、容器回收。
- 暴露健康检查和 runtime 管理 API。
- 通过 Docker socket 操作容器。

常见修改：

| 需求                       | 修改位置                                  |
| -------------------------- | ----------------------------------------- |
| runtime 复用策略           | `src/server.js`、`src/runtime-config.js`  |
| 项目级容器不因切项目被停止 | `src/server.js`                           |
| 预热池、idle timeout       | `src/runtime-config.js`、compose 环境变量 |
| 容器管理显示更多状态       | `server.js` 返回字段 + web UI             |

高风险点：

- 不要只按当前用户判断容器能否回收。项目级 runtime 必须检查整个项目是否还有其他用户任务。
- 项目级资源可以共享，但 session workspace、outputDir、artifact 必须隔离。
- 生产环境要限制容器数量、资源和空闲回收，避免并发撑爆机器。

## 5. apps/goose-runtime

目录：

```text
apps/goose-runtime/
  Dockerfile
  start.sh
  cargo-offline-config.toml
  skills/
    askone-intent-router/SKILL.md
    askone-metadata-grounding/SKILL.md
    askone-sql-author/SKILL.md
    askone-data-analyst/SKILL.md
    askone-data-sampler/SKILL.md
    askone-artifact-producer/SKILL.md
```

职责：

- 构建 Goose runtime 镜像。
- 预装 Goose、Node、Python、MCP server 依赖和常用工具。
- 放置 AskOne skills。
- 启动 Goose native serve runtime。

Skill 分工建议：

| Skill                       | 建议职责                                           |
| --------------------------- | -------------------------------------------------- |
| `askone-intent-router`      | 判断问题类型、是否需要工具、是否需要先确认         |
| `askone-metadata-grounding` | 指导如何渐进式读取元数据，避免大表量一次塞满上下文 |
| `askone-sql-author`         | SQL 编写、校验、修正                               |
| `askone-data-analyst`       | 数据分析、结论组织、风险和口径说明                 |
| `askone-data-sampler`       | 抽样、预览、轻量探索                               |
| `askone-artifact-producer`  | 仅在用户明确要求时生成产物                         |

高风险点：

- Skill 不应写死项目名、表名、SQL、结论。
- 未要求产物时，不应主动生成图表、PPT、Word。
- 对附件解析、大表元数据、长任务，需要先给边界和预估，再按工具能力执行。
- 私有思考过程不应作为模型上下文继续传递。

## 6. apps/askone-mcp-server

目录：

```text
apps/askone-mcp-server/
  src/server.js
  src/server.test.js
  src/pptMasterDeckRunner.py
  vendor/
  python-requirements.txt
  Dockerfile
```

职责：

- 提供 AskOne MCP 工具服务。
- 承接 Goose 或 Web 发来的工具调用。
- 调用 Web 内部 MCP policy 和 artifact register。
- 提供 Python/PPT/文档等工具能力。

当前结构比较集中，`src/server.js` 同时承担路由、工具协议、权限、执行、产物注册等多种职责。后续如果继续增强，建议拆成：

```text
src/server.js             # HTTP 入口
src/tools/*               # 每个 tool 独立文件
src/artifacts/*           # artifact 注册和路径处理
src/auth/*                # 内部 token 和权限校验
src/python/*              # Python 执行封装
src/errors/*              # 错误标准化
```

高风险点：

- 工具返回必须结构化，不能只返回一段文本。
- 失败要标明错误类型、阶段、耗时和可重试建议。
- 大文件解析、PPT、PDF、Excel 等必须考虑超时和资源占用。
- artifact 注册必须带 session/user/project 维度。

## 7. apps/docling-parser

目录：

```text
apps/docling-parser/
  server.py
  requirements.txt
  Dockerfile
  README.md
```

状态：

- 当前 Docling/OCR 视觉解析链路停用，代码保留为预留实现。
- 默认附件上传走 Goose 数据分析链路，不再构建、启动或调用 `docling-parser`。
- 只有未来明确恢复该能力时，才应重新启用 `reserved-docling` profile、构建镜像，并设置 `ATTACHMENT_DOCLING_ENABLED=true` 与 `ATTACHMENT_PARSER_ENDPOINT`。
- 历史解析结果目录 `.askone-parse` 仍保留读取兼容，避免已有 session 的 parse result 失效。

当前解析结果路径按 session 隔离：

```text
.askone-parse/projects/{projectId}/users/{userId}/sessions/{sessionId}/executions/{executionId}/artifacts/{artifactId}.json
```

Web 侧入口：

```text
apps/web/src/server/artifacts.ts
  requestAttachmentParse()
  waitForArtifactParseResult()
  getArtifactParseResultStorageKey()

apps/web/src/server/askPlus/runtime.ts
  hydrateAttachment()
  getAttachmentParserInlineWaitMs()
  formatAttachmentPrompt()
```

关键原则：

- Docling 入口只作为预留能力展示，不应在默认产品路径中触发。
- 用户上传附件默认进入 Goose/Python/pandas 链路，由 Goose runtime 读取原文件并按可用工具解析；XLSX/XLSM 依赖 `openpyxl`，旧 `.xls` 依赖 `xlrd`。
- 如果历史附件已有 `parseResultRef` 且状态为 `FINISHED`，Web 仍可读取既有 Markdown/表格/OCR 结果。
- 新实现不要依赖 `docling-parser` 的容器名、端口、metrics 或构建产物。

## 8. apps/core-api

目录：

```text
apps/core-api/src/wren_core_api/
  main.py
  engine.py
  models.py
  project_resolver.py
  policy.py
  audit.py
```

职责：

- 把 `packages/wren-core` 的 Python SDK 封装成 HTTP API。
- 支持语义模型、SQL preview、execute、dry-run 等能力。
- 从 metadata-service 读取项目上下文。

常见修改：

| 需求                     | 修改位置                |
| ------------------------ | ----------------------- |
| SQL preview/execute 行为 | `engine.py`、`main.py`  |
| 项目上下文解析           | `project_resolver.py`   |
| 数据权限和审计           | `policy.py`、`audit.py` |
| API 请求/响应模型        | `models.py`             |

原则：

- core-api 是底层执行服务，不建议塞 UI 或 Ask+ 编排逻辑。
- 错误要保留 SQL planning、execution、permission 等阶段信息，方便上层展示。

## 9. apps/metadata-service

目录：

```text
apps/metadata-service/src/wren_metadata_service/
  main.py
  models.py
  store.py
```

职责：

- 提供项目上下文和元数据 API。
- 读取/写入 Postgres 中的平台配置或元数据。
- 给 core-api、AskOne MCP、Goose 问数链路和 web 提供统一元数据来源。

常见修改：

| 需求           | 修改位置    |
| -------------- | ----------- |
| 新增元数据 API | `main.py`   |
| API 模型       | `models.py` |
| 存储访问       | `store.py`  |

原则：

- 逐步从通用 KV 走向强类型资源。
- 面向数仓大表场景，应提供分页、关键词、schema、业务域过滤能力。
- 不要一次返回全量表目录给模型上下文。

## 10. Ask / Ask+ Goose 链路

普通 Ask 与 Ask+ 均通过 Goose ACP 执行。普通 Ask 是独立常驻 `ask` 服务，保持 Lite 能力边界，只开放 metadata、business_terms、sql_examples、query 等问数工具；Ask+ 通过 `goose-manager` 启动项目级 runtime，可以按项目策略开放附件、Python、产物等深度分析能力。

Prompt 分层规则：

- Goose 原生全局 system/custom prompt 只保留通用运行默认，不写项目、用户、权限、MCP、Skill、附件或业务口径。
- Web 通过 ACP session system prompt 注入 AskOne 产品规则；普通 Ask 和 Ask+ 各自版本化。
- 当前项目 MCP/Skill、工具策略、自定义业务要求、用户权限、会话历史和附件上下文在 session/turn prompt 注入。
- 普通 Ask 虽然使用全局常驻 `ask` 服务，但 Goose session 必须包含 project/user/thread 或 query 作用域；Ask+ runtime 可以项目级复用，但 workspace、session、MCP header、执行记录仍按 user/session 隔离。

常见修改：

| 需求             | 修改位置                                      |
| ---------------- | --------------------------------------------- |
| 普通 Ask Prompt  | `apps/web/src/server/askNative/runtime.ts`    |
| Ask+ Prompt      | `apps/web/src/server/askPlus/runtime.ts`      |
| Ask Lite 服务    | `apps/web/src/server/askNative/runtime.ts`、`deploy/docker/docker-compose.yaml` |
| Goose Runtime    | `apps/goose-runtime/`、`goose/`               |
| MCP 工具         | `apps/askone-mcp-server/`                     |
| 工具策略         | `apps/web/src/server/runtimeTools/`           |

## 11. packages

### 11.1 packages/wren-core

目录：

```text
packages/wren-core/
  wren-core/          # 核心执行能力
  wren-core-py/       # Python SDK
  wren-core-base/     # Rust/base 能力
  wren-core-wasm/     # WASM
  wren/               # CLI/相关能力
  wren-mdl/           # MDL 相关
```

这是底层语义执行核心。业务功能开发通常不直接改这里，除非确认是 core 执行能力或语义模型能力缺陷。

### 11.2 packages/wren-langchain

目录：

```text
packages/wren-langchain/
  src/wren_langchain/
  tests/
  examples/
```

这是后续 Data Agent tool 和 LangChain 集成的基础。当前 Ask+ 的主编排更多在 Goose/Skill/MCP，而不是直接依赖这里。

## 12. goose

目录：

```text
goose/
  Cargo.toml
  Cargo.lock
  crates...
```

这是精简后的 Goose 原生源码，用来构建 `goose serve` runtime。通常不建议业务功能直接改这里。

适合改的情况：

- Goose 原生能力有明确缺陷。
- runtime 协议、上下文压缩、工具调用机制必须从底层改。
- 已经确认不是 Web、goose-manager、skill 或 MCP 层能解决的问题。

## 13. deploy/docker

目录：

```text
deploy/docker/
  docker-compose.yaml
  docker-compose.offline.yaml
  .env.example
  .env.production.example
  .env.production.amd64.example
  config.example.yaml
```

职责：

- 本地整合部署。
- 生产部署样例。
- 离线部署样例。
- 服务间 endpoint、token、端口和镜像变量配置。

常见修改：

| 需求                   | 修改位置                                                           |
| ---------------------- | ------------------------------------------------------------------ |
| 新增服务               | `docker-compose.yaml`                                              |
| 离线镜像               | `docker-compose.offline.yaml`、`scripts/package_offline_images.sh` |
| 生产环境变量           | `.env.production*.example`                                         |
| Ask Lite 服务配置      | `ask` 服务环境变量、`ASK_NATIVE_GOOSE_API_ENDPOINT`、`ASK_SERVICE_*` |
| Goose runtime 环境变量 | `ask`、`goose`、`goose-manager` 服务配置                            |

生产环境修改要特别谨慎，必须同步文档和回滚方案。

## 14. docs 和 scripts

`docs` 里已有大量系统文档，常用：

```text
docs/ARCHITECTURE.md
docs/SYSTEM_RUNBOOK.md
docs/OFFLINE_DEPLOYMENT.md
docs/DOCKER_TESTING.md
docs/RUNTIME_TOOL_GOVERNANCE.md
docs/AUTH_AND_UNIFIED_CONFIG_ARCHITECTURE.md
docs/DEVELOPMENT_GUIDELINES.md
```

`scripts` 主要包括：

```text
scripts/production-readiness-check.sh
scripts/package_offline_images.sh
scripts/load_offline_images.sh
scripts/prepare_goose_cargo_vendor.sh
```

发版、离线部署、生产检查相关改动，应同步更新这些脚本或文档。

## 15. 主要调用链

### 15.1 登录和权限

```text
浏览器
  -> apps/web/src/pages/login.tsx
  -> apps/web/src/pages/api/auth/login.ts
  -> apps/web/src/lib/auth.ts
  -> apps/web/src/lib/roles.ts / authorization.ts
  -> Postgres
```

相关问题：

- 登录没反应。
- cookie 写不进去。
- 新用户密码不可用。
- 权限菜单闪烁。

优先检查：

```text
apps/web/src/pages/api/auth/*
apps/web/src/lib/auth.ts
apps/web/src/lib/authorization.ts
apps/web/src/lib/roles.ts
apps/web/src/components/sidebar/*
```

### 15.2 普通 Ask Lite 主链路

```text
浏览器 Ask 页面
  -> apps/web/src/pages/home/*
  -> apps/web/src/pages/api/ask_task/*
  -> apps/web/src/apollo/server/services/askingService.ts
  -> apps/web/src/server/askNative/*
  -> ask 常驻服务 Goose ACP Lite session
  -> AskOne MCP
  -> core-api
  -> metadata-service / Postgres
```

适合处理：

- 自然语言问数。
- SQL 生成。
- SQL 候选、口径说明和轻量结果查看。
- 普通 Ask Lite 的执行证据和结果归档。

### 15.3 Ask+ 会话链路

```text
浏览器 Ask+ 页面
  -> apps/web/src/pages/home/ask-plus/[id].tsx
  -> apps/web/src/pages/api/ask-plus/sessions/*
  -> apps/web/src/server/askPlus/*
  -> goose-manager 或 goose
  -> goose-runtime skills
  -> MCP tools
  -> web internal MCP / askone-mcp-server / core-api / metadata-service
  -> artifact register / download
```

适合处理：

- 长任务分析。
- 附件解析。
- 多工具编排。
- 数据分析和产物生成。

关键原则：

- Web 做通用编排和状态管理。
- Goose 做推理和工具规划。
- Skill 做行为指导。
- MCP tool 做真实能力。
- Artifact 由 Web 注册和鉴权。
- 附件默认交给 Goose 数据分析链路处理；`docling-parser` 当前只保留预留实现，不在默认链路中调用。

### 15.4 MCP 工具调用链

```text
Goose
  -> MCP tool
  -> apps/askone-mcp-server 或 apps/web/src/pages/api/internal/mcp/*
  -> policy check
  -> tool execution
  -> artifact register
  -> Web artifact download
```

权限和治理相关文件：

```text
apps/web/src/server/mcpAuthorization.ts
apps/web/src/server/projectMcpRegistry.ts
apps/web/src/server/runtimeTools/*
apps/web/src/pages/api/internal/mcp/*
apps/askone-mcp-server/src/server.js
```

### 15.5 数据源、模型和语义执行链路

```text
配置中心/建模页面
  -> apps/web GraphQL/API
  -> Postgres
  -> metadata-service
  -> core-api
  -> packages/wren-core
```

常见问题：

- 数据源配置写不进去。
- 模型目录搜索/过滤。
- SQL planning 报表不存在。
- 数据权限生效异常。

优先检查：

```text
apps/web/src/components/pages/setup/*
apps/web/src/components/sidebar/modeling/*
apps/web/src/apollo/server/services/modelService.ts
apps/web/src/apollo/server/services/queryService.ts
apps/web/src/pages/api/config-center/datasources.ts
apps/core-api/src/wren_core_api/*
apps/metadata-service/src/wren_metadata_service/*
```

### 15.6 Artifact 链路

```text
Goose / MCP tool 生成文件
  -> apps/web/src/pages/api/internal/artifacts/register.ts
  -> apps/web/src/server/artifacts.ts
  -> Postgres artifact 表
  -> askone-artifacts Docker volume
  -> apps/web/src/pages/api/artifacts/[id].ts
```

注意：

- 产物必须绑定 user/project/session/execution。
- 下载必须鉴权。
- 容器回收不应导致已注册产物丢失，产物应落到持久化卷。

### 15.7 Ask+ 附件上传链路

```text
浏览器 PromptInput
  -> 上传附件并选择处理模式
     -> 附件分析：processingMode=goose
     -> 视觉解析：processingMode=docling（预留，默认不可用）
  -> apps/web/src/pages/api/ask-plus/sessions/[id]/messages.ts
  -> apps/web/src/server/artifacts.ts
     -> 注册 artifact
     -> 默认不触发 Docling parse request
  -> apps/web/src/server/askPlus/runtime.ts
     -> 将附件交给 Goose 数据分析链路
     -> hydrateAttachment()
     -> formatAttachmentPrompt()
  -> Goose
```

直接让用户解析附件时，`getAttachmentParserInlineWaitMs()` 默认等待：

```text
ATTACHMENT_PARSER_INLINE_WAIT_MS       # 普通附件上下文轻等待，默认 800ms
ATTACHMENT_PARSER_DIRECT_WAIT_MS       # 直接解析附件请求，默认 300000ms，也就是 5 分钟
```

状态轮询规则：

- Web 持续读取 `.askone-parse/projects/.../artifacts/{artifactId}.json`。
- `QUEUED` 和 `RUNNING` 继续等待，直到 `FINISHED`、`FAILED` 或超时。
- 超时不代表丢失结果，只代表本轮回答先继续；解析完成后仍在同一 session 路径下可复用。

前端闪烁排查点：

- 发送请求还没返回时，页面不要用轮询结果替换本地 optimistic 执行中消息。
- 服务端助手 processing message 创建后，再恢复定时拉取。
- 新会话首问仍会发生一次路由 `replace`，这是创建 session 的页面切换；回答中途闪烁通常是 polling 覆盖本地状态导致。

## 16. 常见需求应该改哪里

| 需求                       | 首选位置                                                | 备注                                      |
| -------------------------- | ------------------------------------------------------- | ----------------------------------------- |
| 页面布局、按钮、转圈、菜单 | `apps/web/src/pages`、`src/components`                  | 不要顺手改 API                            |
| 新会话页面刷新、草稿丢失   | `home/ask-plus/[id].tsx`、相关 hooks                    | 重点查路由和 state 初始化                 |
| 权限菜单闪现               | `src/lib/authorization.ts`、sidebar 组件                | 后端权限为准，前端避免先展示后隐藏        |
| 登录失败、cookie 问题      | `api/auth/*`、`src/lib/auth.ts`                         | 生产域名、SameSite、Secure 要验证         |
| Ask+ 状态、排队、执行中    | `api/ask-plus/*`、`src/server/askPlus/*`                | 状态机要统一                              |
| Goose 容器复用、回收       | `apps/goose-manager/src/server.js`                      | 项目级 runtime 不因用户切项目停止         |
| Goose skill 优化           | `apps/goose-runtime/skills/*/SKILL.md`                  | 不写死业务答案                            |
| MCP 工具新增               | `apps/askone-mcp-server/src/server.js` 或拆新模块       | 返回结构化结果                            |
| Web 内部 tool 策略         | `src/server/runtimeTools/*`、`api/internal/mcp/*`       | 项目工具治理                              |
| 文档解析、PPT、Python 工具 | `askone-mcp-server`、`goose-runtime`                   | 注意离线依赖、可选 OCR/PDF 包和字体       |
| 数据源配置                 | `api/config-center/datasources.ts`、setup/settings 组件 | 要有测试连接                              |
| 模型目录搜索               | `components/sidebar/modeling/*`                         | 前端筛选和后端模型来源要一致              |
| SQL 查询失败               | `queryService.ts`、`core-api`、MCP query tool           | 保留原始 SQL 和执行阶段                   |
| artifact 下载权限          | `src/server/artifacts.ts`、`api/artifacts/[id].ts`      | 必须 ACL                                  |
| 生产日志                   | Web、goose-manager、MCP、core-api                       | requestId/projectId/sessionId/executionId |
| 离线部署                   | `deploy/docker`、`scripts/package_offline_images.sh`    | 不依赖运行时联网安装                      |

## 17. 生产两机部署建议

如果当前只有两台生产机器，可以先按“平台核心”和“运行时”拆分：

```text
机器 A：平台核心
  web
  postgres
  metadata-service
  core-api
  ask
  askone-mcp-server
  qdrant

机器 B：运行时
  goose-manager
  goose dynamic project containers
```

这个方案当前可行，但要满足几个条件：

- `web` 必须能稳定访问 `goose-manager`，不能依赖单机 Docker Compose 的服务名解析。
- Goose 动态容器必须能访问 Web internal MCP、askone-mcp-server、core-api、metadata-service 等内部 endpoint。
- artifact 注册目录要放在共享存储、对象存储或两台机器都可访问的持久化路径上。
- `goose-manager` 需要 Docker socket 或远程 Docker API 权限，生产要加最小权限、日志和资源限制。

建议初始资源策略：

```text
goose-manager/goose:
  项目级 runtime 复用
  idle timeout 自动回收
  session workspace/outputDir 隔离
  并发容器上限
```

后续资源增加后的优先拆分：

```text
机器 A：平台核心
机器 B：goose-manager + Goose runtime
机器 C：备用运行时节点或对象存储/产物服务
```

Docling/OCR 视觉解析容器当前停用，不作为扩容规划前提；如未来恢复，应单独重新评估镜像、模型缓存和资源隔离。

## 18. 分支和发版工作流

当前更推荐把改动保存在本地功能分支，而不是直接写到本地 `master`：

```text
本地功能分支
  -> 本地测试
  -> push 到远程同名分支
  -> 远程 PR / Code Review / 测试
  -> 合并到远程 master
  -> 本地 master 再 fetch + pull --ff-only
```

推荐流程：

```bash
git switch -c codex/your-feature
# 修改和测试
git add ...
git commit -m "..."
git push origin codex/your-feature
```

不建议流程：

```text
先合并到本地 master
再直接推远程 master
```

原因：

- 本地 `master` 应尽量保持和远程发布基线一致，方便回滚和对比。
- 功能分支可以挑选部分可用改动，不会把失败实验一起带进主线。
- 远程分支/PR 更适合做多人测试、生产前评审和回滚定位。

只有在远程已经合并完成后，再同步本地 `master`：

```bash
git fetch origin
git switch master
git pull --ff-only origin master
```

## 19. 高风险集中点

这些位置功能多、影响大，修改时必须小步提交和重点测试：

```text
apps/web/src/pages/api/ask-plus/*
apps/web/src/server/askPlus/*
apps/web/src/pages/home/ask-plus/[id].tsx
apps/goose-manager/src/server.js
apps/askone-mcp-server/src/server.js
apps/web/src/lib/auth.ts
apps/web/src/lib/authorization.ts
apps/web/src/apollo/server/services/queryService.ts
deploy/docker/docker-compose.yaml
```

建议后续逐步拆分：

- `askone-mcp-server/src/server.js` 拆成 tool、auth、artifact、python、error 模块。
- `goose-manager/src/server.js` 拆成 runtime registry、docker client、prewarm、cleanup、health 模块。
- Ask+ 前端页拆成 message list、composer、execution steps、artifact panel、runtime status 等组件。
- Ask+ API 层拆出 session service、message service、execution service、runtime service。

## 20. 开发时的定位顺序

遇到问题时建议按这个顺序定位：

1. 先确认是页面问题、API 问题、runtime 问题、tool 问题，还是底层数据问题。
2. 页面问题先查 `src/pages`、`src/components`、`src/hooks`。
3. API 问题先查 `src/pages/api`。
4. Ask+ 编排问题查 `src/server/askPlus`。
5. Goose 容器问题查 `apps/goose-manager`。
6. Tool 问题查 `apps/askone-mcp-server` 和 `api/internal/mcp`。
7. SQL/模型执行问题查 `apollo/server/services/queryService.ts`、`core-api`、`metadata-service`。
8. 权限问题查 `src/lib/auth.ts`、`authorization.ts`、`roles.ts` 和 config-center API。
9. 部署问题查 `deploy/docker` 和服务日志。

不要在还没定位清楚时同时修改多个架构层。

## 21. 推荐拆分方向

结合当前结构，后续开发建议按以下方向分支：

```text
fix/web-askplus-route-state       # 页面刷新、草稿保留、切换状态
fix/web-auth-permission-render    # 权限菜单、登录、cookie
feat/web-execution-observability  # 执行过程、耗时、失败状态
feat/goose-runtime-reuse          # 项目级 runtime 复用和回收
feat/goose-session-isolation      # session workspace 和 artifact 隔离
feat/mcp-tool-contract            # MCP 工具返回契约和错误结构
feat/mcp-document-parse-runtime          # 专业文档解析/PDF/PPT 解析能力
feat/skill-data-agent-v2          # 数据领域 skill 优化
chore/offline-production-images   # 离线镜像和依赖预置
```

每个方向独立分支、独立测试、独立合并到集成分支。
