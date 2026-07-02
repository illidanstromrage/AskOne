# 整合实施计划

## 2026-05-29 状态快照

平台已经超过最初的骨架整合阶段，当前更接近“可控试点准备”。新的主线判断见 `docs/PRODUCTION_MODULE_REVIEW.md`。

已形成闭环：

- Ask 主链路：登录、问数、SQL 预览、结果展示、SQL 调整、图表/看板资产、执行审计和数据权限提示。
- Ask+：会话、消息结果、SQL 草稿预览、结果组件复用、视图/看板/SQL Pair 推送。
- 配置中心：系统/项目配置分层，覆盖数据源、LLM、Runtime、工具注册表、用户成员、权限、项目绑定、MCP、项目工具策略、审计和历史。
- 权限治理：功能模块、项目权限、模型 allowlist、数据权限策略、会话项目兜底、API 守卫和非管理员权限 smoke。
- MCP/Skill/工具治理：项目 MCP 注册、外部 MCP 验收、凭据引用、运行时加载/阻断状态、工具策略。
- Runtime：Goose Manager、Runtime 列表、readiness、旧容器回收入口、执行事件 API 和数字员工运维页。
- 上线检查：`yarn smoke:ask` 与 `scripts/production-readiness-check.sh` 已作为最小红绿灯。
- Compose 级验收：2026-05-29 已用新构建的 `wren-askdata-web:latest` 和 `wren-askdata-goose-manager:latest` 跑通完整 production readiness，覆盖服务健康、Runtime 生命周期、Ask 主链路和非管理员权限。

近期优先级：

1. 真实业务 Manifest 的端到端 Ask/Ask+ 验证。
2. Runtime 生产隔离和密钥管理方案。
3. 系统管理员、跨项目切换和旧 Runtime 回收的补充回归。
4. 配置中心大文件拆分、视觉巡检和代码清理。
5. Helm/Kustomize、备份恢复和升级回滚手册。

## Phase 0：骨架整合

状态：已完成。

产出：

- 新增 `wren-askdata-platform`。
- `apps/web` 复制自 `WrenAI-legacy-v1/wren-ui`。
- 历史上曾迁入 `apps/ai-service`；当前普通 Ask 已切换到 Goose ACP Lite 常驻服务，旧 ai-service 不再作为运行服务保留。
- `packages/wren-core` 复制自 `WrenAI-main-2/core`。
- `packages/wren-langchain` 复制自 `WrenAI-main-2/sdk/wren-langchain`。
- 新增 `apps/core-api`。
- 新增本地 Docker Compose 样例。

## Phase 1：Core API 替代旧 Engine

状态：关键链路已完成，继续做真实项目验证和兼容性收敛。

已完成：

- `core-api` 实现 `dry-plan`、`dry-run`、`preview`、`execute`。
- `core-api` 实现 legacy `/v1/mdl/dry-plan`、`/v1/mdl/dry-run`、`/v1/mdl/preview`。
- `deploy/docker/docker-compose.yaml` 中 `web.WREN_CORE_API_ENDPOINT` / `web.WREN_ENGINE_ENDPOINT` 已指向 `core-api`。
- Web `QueryService` 已显式区分 `WREN_CORE_API_ENDPOINT` 与 legacy engine endpoint，避免非 DuckDB 预览误打到旧 Trino/Engine 地址。
- 新增 `apps/web` 的 `yarn smoke:ask`，覆盖登录、页面壳、配置中心状态、项目 MCP、数据权限就绪、内部 MCP 策略和查询、Ask `previewSql`、结构化错误、Ask+ 草稿 SQL 预览、配置中心问数验收、执行追踪、Ask+ SQL 安全拦截与错误落库。
- 新增 `apps/web` 的 `yarn smoke:permissions`，覆盖普通分析员与项目管理员的项目范围、功能模块、模型 allowlist、MCP 工具和配置中心隔离。
- 新增 `scripts/production-readiness-check.sh`，串联 Docker Compose 状态、服务健康检查和 Ask 主链路 smoke，作为上线前最小红绿灯。

下一步：

- 用真实 legacy Manifest 验证 `core-api` 能否直接消费。
- 完善 `GET with body` 的兼容性测试。
- 补齐 `duckdb` metadata/list tables 能力。
- 将 `WrenEngineAdaptor` 的请求方式逐步从 GET + body 改为 POST。

验收标准：

- UI 建模后可以 preview SQL。
- UI Ask 后可以执行 SQL。
- `dry-plan` 错误能返回 planned/dialect SQL 和 phase，供 AI 修正使用。
- 本地生产链路回归可运行：启动 web 后执行 `ASK_SMOKE_BASE_URL=http://127.0.0.1:3020 yarn smoke:ask`。
- Compose 环境回归可运行：`WEB_BASE_URL=http://127.0.0.1:3000 scripts/production-readiness-check.sh`。

## Phase 2：普通 Ask 替代旧 AI Service

状态：关键链路已切换，继续清理旧 API 表面。

已完成：

- 普通 Ask 使用 `apps/web/src/server/askNative` 里的 Goose ACP Lite 编排。
- Docker Compose 新增常驻 `ask` 服务，复用 `apps/goose-runtime` 镜像，但禁用 execution MCP 和默认 builtin。
- Web deploy 不再调用旧 AI Service；项目上下文写入 metadata-service，Ask/Ask+ 均按当前项目绑定 LLM 和 MCP 配置运行。
- 旧 `apps/ai-service` 目录已下线，运行时由 disabled adaptor 阻止误调用。
- AI Service 已在 semantics preparation 阶段缓存 `project_id -> manifest/dataSource`。
- `wren_core_api` provider 已支持按 `project_id` 读取已部署 manifest。
- 无连接信息时 dry-run 自动降级为 dry-plan，避免为了 AI 校验把数据源密钥扩散到 AI Service。
- 已新增独立 `metadata-service` 骨架。
- Web deploy 已同步写入 metadata-service。
- `core-api` 已支持通过 `WREN_METADATA_ENDPOINT` 按 `projectId` 拉取项目上下文。

下一步：

- 用真实项目验证 AI Service 通过 `core-api` dry-run/dry-plan/preview。
- 将更多 SQL 相关 Pipeline 切到 `wren_core_api`，例如 `question_recommendation_sql_generation`、`sql_regeneration`。
- 将 metadata-service 从内存存储替换为持久化存储，并增加服务间鉴权。
- 为 metadata-service 增加安全的 project-level connection resolver，避免把数据源密钥下发到 AI Service。
- 移除 AI Service SQL 执行对 `web /api/graphql` 的强依赖。

验收标准：

- AI Service 不依赖 `WREN_UI_ENDPOINT` 也可以 dry-run/dry-plan/execute。
- SQL correction 能根据 `core-api` 错误信息自动修正。

## Phase 3：MDL 兼容层

状态：样本验证待加强。

任务：

- 收集 legacy UI 生成的真实 Manifest 样本。
- 对比 `packages/wren-core/wren-mdl` schema。
- 新增 `core-api /v1/mdl/convert`。
- 增加转换测试。
- 在部署流程中统一使用转换后的 manifest。

验收标准：

- 至少 PostgreSQL、DuckDB、BigQuery 三类项目可以从 UI 建模到 Core 查询完整跑通。

## Phase 4：生产化能力

状态：基础能力已启动，生产级能力待补齐。

任务：

- Core API 连接池。
- 查询 timeout、limit、只读策略。
- 数据源连接信息加密。
- 审计日志。
- OpenTelemetry tracing。
- 多租户隔离。
- Helm/Kustomize 生产部署。
- 非管理员用户主链路 smoke。
- 密钥管理、备份恢复和升级回滚手册。
- Runtime 资源配额、旧容器回收和镜像版本策略。

验收标准：

- 支持多项目并发查询。
- 查询链路可追踪。
- 敏感连接信息不明文落库。
- 内部服务不直接暴露公网。

## Phase 5：Data Agent 平台

状态：Ask+ 与 Runtime 治理已启动，Agent 平台能力继续深化。

任务：

- 引入 `packages/wren-langchain`。
- 完善 Tool Registry。
- 新增 Agent Runtime。
- 引入 Agent Memory。
- 支持多步分析：查数、解释、画图、生成报告。
- 接入治理工具：权限检查、脱敏、审批。

验收标准：

- Agent 可以基于问题自动选择 `wren_dry_plan`、`wren_query`、`generate_chart` 等工具。
- Agent 输出可追溯到 SQL、数据源、MDL 版本和用户权限。

## 前端并行路线

状态：评估完成。

结论：

- 不建议短期全面替换 AntD。
- 新 Agent 工作台优先使用 shadcn。
- legacy GenBI 页面保持 AntD，降低迁移风险。
- 详细评估见 `docs/SHADCN_UI_EVALUATION.md`。

## 权限与数据源路线

状态：设计完成，基础字段已预留。

- `metadata-service` 的 `ProjectContext` 已预留 `permissions` 与 `locale`。
- 详细设计见 `docs/PRODUCT_SECURITY_AND_I18N_DESIGN.md`。
- 下一步应拆分 datasource 资源，替代 project 内嵌 connectionInfo 的模式。
- 权限最终必须在 `core-api` 强制执行，不能只靠 prompt。
