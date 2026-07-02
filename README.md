# Wren AskData Platform

这是基于 `WrenAI-legacy-v1` 和 `WrenAI-main-2` 整合出的企业问数平台，当前处于可控试点准备阶段。

当前整合策略：

- `apps/web`：来自 legacy `wren-ui`，保留完整问数前端和 Apollo BFF。
- `apps/core-api`：新增服务，把最新 Wren Core Python SDK 封装成 HTTP API。
- `apps/metadata-service`：新增独立元数据服务，提供项目上下文 API。
- `apps/goose-runtime` / `apps/goose-manager` / `askone-mcp-server`：承接 Goose ACP 问数链路；普通 Ask Lite 使用独立常驻 `ask` 服务，Ask+ 使用 `goose-manager` 管理的项目级 runtime。
- `goose-v1.39.0`：Ask/Ask+ 共用的上游 Goose 原生源码快照，只作为 runtime 构建输入和行为参考，不做平台侧改造；普通 Ask 与 Ask+ 的能力差异由容器环境变量、MCP 挂载和工具白名单控制。
- `packages/wren-core`：来自 main-2 `core`，作为最新语义执行核心。
- `packages/wren-langchain`：来自 main-2 LangChain SDK，作为后续 Data Agent Tool 基础。
- `deploy/docker`：本地整合部署样例。

详细架构和实施说明见 `docs/README.md`。常用入口：

- `docs/ARCHITECTURE.md`
- `docs/PRODUCTION_MODULE_REVIEW.md`
- `docs/SYSTEM_RUNBOOK.md`
- `docs/INTEGRATION_PLAN.md`
- `docs/DOCKER_TESTING.md`
- `docs/AUDIT_AND_DATA_USAGE.md`
- `docs/AUTH_AND_UNIFIED_CONFIG_ARCHITECTURE.md`
- `docs/ZERO_FORK_GOOSE_PLATFORM_PLAN.md`

## 当前状态

当前平台已经从早期骨架进入“可控试点准备”阶段。Ask 主链路、Ask+、配置中心、项目级权限、MCP/Skill/工具治理、Runtime 观测和最小上线检查都已经有可运行闭环。

核心已完成：

- 建立整合目录结构，并迁入 legacy UI、main-2 Core、Goose runtime 和 LangChain SDK。
- 新增 `core-api`，支持 `dry-plan`、`dry-run`、`preview/execute` 和 legacy `/v1/mdl/*` 兼容路径。
- 新增 `metadata-service`，形成项目上下文与统一配置中心的独立服务边界。
- 普通 Ask 已从旧 AI Service 切换为独立常驻 `ask` 服务，复用 Ask+ 的 Goose ACP 结果结构和执行证据，但只开放 Lite 问数工具。
- Web 部署语义时同步 metadata-service，Core API 可按 `projectId` 读取项目上下文。
- Ask 主链路 smoke 覆盖登录、页面壳、配置中心、MCP、数据权限、内部 MCP、Ask `previewSql`、Ask+ 草稿 SQL、执行追踪和安全拦截。
- 非管理员权限 smoke 覆盖普通分析员和项目管理员，验证项目可见范围、功能模块、模型 allowlist、配置中心阻断、MCP 工具放行和系统级配置隔离。
- 配置中心已覆盖系统/项目配置、数据源、LLM、Runtime、工具注册表、用户成员、权限、项目绑定、MCP、项目工具策略、审计和配置历史。
- 项目级治理已覆盖功能模块、模型 allowlist、数据权限策略、MCP 验收/凭据/启停、工具策略和 Runtime 加载判断。
- 项目总览已接入项目上线自检，汇总数据源、大模型、权限、MCP、工具策略、执行追踪和问数验收状态。

上线前仍需重点补齐：

- 用真实业务 Manifest 完成 Ask、SQL 调整、图表、Ask+ 推送看板的端到端验证。
- 明确数据源、LLM、外部 MCP 凭据的密钥管理策略，避免明文长期散落在 Web 配置里。
- 补强 Runtime 生产隔离、旧容器回收、镜像版本、资源配额、日志查看和失败重试。
- 将 metadata-service 配置从通用 KV 逐步拆成强类型资源，并增加持久化和服务间鉴权。
- 对配置中心和 Ask/Ask+ 结果区继续做视觉一致性、代码拆分和真实联调。

## 前端 UI 优化说明

当前 `apps/web` 仍保持 legacy UI 结构。暂未在该目录发现 `shadcn init` 常见产物，例如 `components.json`、`tailwind.config.*`、`src/components/ui`。

如果要继续引入 shadcn，建议单独作为前端主题/UI 组件改造分支处理，避免和 Engine/Goose 问数链路解耦同时混改。
