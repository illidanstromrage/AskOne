# 文档索引

更新时间：2026-06-28

当前文档只保留“当前事实、上线验收、运行手册、核心设计和仍有效的补充方案”。旧阶段性评审和已被新方案覆盖的执行计划已删除。

## 必读

- `PRODUCTION_MODULE_REVIEW.md`：企业级上线差距和下一步优先级。
- `SYSTEM_RUNBOOK.md`：本地可用系统说明、服务链路和常见操作。
- `DOCKER_TESTING.md`：Docker Compose 启动和生产就绪检查。
- `OBSERVABILITY_RUNBOOK.md`：Ask / Ask+ / Goose / 附件解析的日志、健康检查和链路排障。
- `INTEGRATION_PLAN.md`：整合状态、阶段进展和剩余主线。
- `ARCHITECTURE.md`：当前平台架构。
- `CODE_CLEANUP.md`：代码和文档清理记录。

## 治理与安全

- `AUTH_AND_UNIFIED_CONFIG_ARCHITECTURE.md`：登录优先、统一配置中心、权限、Secret 目标架构。
- `GOOSE_INSPIRED_PLATFORM_GOVERNANCE.md`：借鉴 Goose 的 LLM、Skill、MCP、Runtime、Provider、Inspector 和 Playbook 治理总纲。
- `PRODUCT_SECURITY_AND_I18N_DESIGN.md`：安全、权限和汉化补充设计。
- `AUDIT_AND_DATA_USAGE.md`：审计与数据调用追踪。
- `API_MANAGEMENT_ANALYTICS.md`：API 管理统计的权限、数据源、指标和维护口径。
- `RUNTIME_TOOL_GOVERNANCE.md`：Runtime Capability、Provider、Profile 和 Python 依赖治理模型。
- `PYTHON_RUNTIME_PROFILE_UPGRADE.md`：Python 包、离线 wheels、附件格式和 runtime image 升级流程。
- `ARTIFACT_STORE_DESIGN.md`：产物存储设计。

## Ask / Ask+ / Goose

- `INTELLIGENT_ASKING_DESIGN.md`：智能问数产品与技术边界。
- `ASK_ACCEPTANCE_FLOW.md`：智能问数可试用验收流。
- `ASK_ASK_PLUS_TEST_PLAN.md`：Ask 与 Ask+ 测试计划。
- `GOOSE_NATIVE_INTEGRATION.md`：Goose 原生 ACP 集成说明。
- `ZERO_FORK_GOOSE_PLATFORM_PLAN.md`：不改 Goose 的总体架构、并行工作包和前端 Goose-like 对齐规划。

## 前端与配置中心

- `CONFIG_CENTER_REDESIGN_PLAN.md`：配置中心结构设计。
- `UNIFIED_CONFIG_AND_FRONTEND_IA.md`：统一配置中心与前端信息架构补充。
- `STITCH_DESIGN_PROMPTS.md`：视觉探索 Prompt，不能直接作为工程事实。
- `SHADCN_UI_EVALUATION.md`：shadcn 引入评估，仅作为前端重构参考。

## 部署

- `OFFLINE_DEPLOYMENT.md`：离线部署和镜像包说明。

## 已删除的过期文档

- `ARCHITECTURE_REVIEW.md`：内容已被 `PRODUCTION_MODULE_REVIEW.md` 和 `ARCHITECTURE.md` 覆盖。
- `EXECUTION_CHECKPOINTS.md`：过程性校准文档，已不再作为开发事实源。
- `GOOSE_INTEGRATION_REVIEW_PLAN.md`：阶段性评审文档，已被 `GOOSE_NATIVE_INTEGRATION.md` 和当前代码状态取代。
- `INTELLIGENT_ASKING_DEVELOPMENT_PLAN.md`：旧开发计划，已被 `INTEGRATION_PLAN.md` 与 `PRODUCTION_MODULE_REVIEW.md` 取代。
