# 企业级模块总览与上线差距

更新时间：2026-05-29

## 总体判断

当前平台已经从早期骨架进入“可控试点”阶段：Ask 主链路、Ask+ 结果区、配置中心、项目级权限、MCP/Skill/工具治理、Runtime 观测和最小上线检查都有了可运行闭环。

2026-05-29 已完成一次新镜像 Compose 级生产验收：Web/Goose Manager 重建并重启后，`scripts/production-readiness-check.sh` 通过了服务健康、临时 Runtime 创建/回收、Ask 主链路和非管理员权限 smoke。

同日完成 Goose 源码目录清理：`goose-main` 已改名为 `goose`，并只保留构建 `goose serve` Runtime 所需的 Cargo 工作区、核心 crates、Rust 配置、license 和 `vendor/v8`。清理后 `goose` 目录约 17MB；新 Goose runtime 镜像已成功构建并通过 Compose 健康检查和 Runtime 生命周期验收。

还不建议直接开放给大规模外部客户。上线前必须继续补强真实环境验证、密钥管理、非管理员权限回归、运行时隔离和运维手册。目标节奏应该是：

- 内部试用：可准备。
- 受控客户试点：完成本文“上线前必须完成”后可以推进。
- 企业级规模化交付：需要补齐 Kubernetes/密钥/审计/监控/备份/灾备等生产化能力。

## 模块现状

| 模块 | 当前阶段 | 已形成的能力 | 主要差距 |
| --- | --- | --- | --- |
| 产品壳与导航 | 试点可用 | 单一系统入口、应用中心重定向到配置中心、页面级模块守卫、重复 Logo 已收敛 | 还需要全站响应式和视觉一致性巡检 |
| Ask 主链路 | 试点可用 | 登录、问数、SQL 预览、结果展示、SQL 调整、数据/图表/看板能力复用、执行审计和数据权限提示 | 需要更多真实模型样本、非管理员回归、图表编辑重生成继续贴近原生 Ask |
| Ask+ 分析助手 | 试点可用 | 会话、消息结果、SQL 草稿预览、视图/看板/SQL Pair 推送、结果组件复用 Ask 能力 | 长任务中断/恢复、上下文裁剪、结果资产版本化还需增强 |
| Core API 与 AI Service | 核心可用 | Core API 已替代旧 Engine 的关键入口，AI Service 可走 `wren_core_api`，无连接信息时 dry-run 降级 dry-plan | 真实 legacy Manifest 兼容、更多 Pipeline 切换、Core 层强制数据权限还要继续 |
| Metadata Service | 基础可用 | 项目上下文、配置中心接口、Web 部署同步边界已经建立 | 需要持久化表结构、服务间鉴权、连接信息 resolver |
| 配置中心 | 试点可用 | 系统/项目配置分层，覆盖数据源、LLM、Runtime、工具注册表、用户成员、权限、项目绑定、MCP、项目工具策略、项目上线自检、审计和历史 | `settings/index.tsx` 仍偏大，配置项需要逐步拆成强类型资源和独立服务边界 |
| 项目级权限 | 基础闭环 | 用户项目权限、功能模块、模型 allowlist、数据权限策略、会话项目兜底、API 守卫、非管理员权限 smoke 已完成基础闭环 | 字段级/行级策略和后续应用中心联动继续细化 |
| MCP / Skill / 工具包治理 | 基础闭环 | 项目 MCP 注册、外部 MCP 验收、凭据引用、运行时加载/阻断状态、项目工具策略、工具注册表治理语言已统一 | 需要系统级模板市场、版本升级/回滚、审批流、凭据轮换 |
| Runtime / 容器 | 基础闭环 | Goose Manager、容器生成、Runtime 列表、ready 状态、旧容器回收入口、执行事件 API、数字员工运维页，Goose 源码已精简到 runtime 构建所需范围 | Docker socket 生产风险较高，需要隔离方案、资源配额、镜像发布策略、K8s 化 |
| 审计与可观测 | 基础闭环 | 执行日志、配置历史、审计事件、Ask 验收、runtime readiness、主链路 smoke | 需要 OpenTelemetry、指标看板、告警、日志聚合 |
| 部署与运维 | 基础可用 | Docker Compose、生产 readiness 脚本、健康检查、主链路 smoke | 需要 Helm/Kustomize、备份恢复、密钥管理、升级回滚手册 |
| 代码质量 | 持续改善 | 公共授权/策略/runtime helpers 已抽出，关键逻辑有测试 | 前端配置中心大文件、legacy 兼容代码、旧 TODO 需要分批清理 |

## 上线前必须完成

1. 用至少一个真实业务 Manifest 跑通建模、Ask、SQL 调整、图表生成、Ask+ 推送看板。
2. 明确密钥策略：数据源、LLM、外部 MCP 凭据不能以明文长期散落在 Web 配置里。
3. Runtime 上线策略定稿：旧容器回收、镜像版本、资源限制、日志查看、失败重试、Docker socket 风险隔离。
4. 配置中心项目级权限继续补系统管理员和跨项目切换场景。
5. 准备最小运维手册：启动、健康检查、常见失败、回滚、备份恢复、日志位置。

## 可以延后的事项

- 全量替换 UI 组件库。
- 所有数据库方言的一次性 MDL 兼容。
- 完整 Helm 生产平台。
- 复杂审批流和插件市场。
- 所有 AI Pipeline 一次性改造。

这些事项重要，但不应该阻塞受控试点。先把核心问数、权限、配置、Runtime 和运维闭环做扎实。

## 下一步主线

1. 用真实业务 Manifest 做端到端业务验收，覆盖建模、Ask、SQL 调整、图表生成和 Ask+ 推送看板。
2. 继续补系统管理员与跨项目切换场景，覆盖旧 Runtime 回收和项目隔离。
3. 明确密钥/Secret 管理落地方案，先把数据源、LLM、外部 MCP 凭据从普通配置里拆出来。
4. 继续优化 Ask+ 结果区与 Ask 原生结果区的一致性，重点是 SQL 调整、重新预览、图表编辑重生成。
5. 对配置中心做结构拆分和视觉巡检，拆掉明显臃肿的面板代码。

## 模块依赖关系

```mermaid
flowchart LR
  User["用户"] --> Web["Web / Ask / Ask+"]
  Web --> Auth["认证与项目权限"]
  Web --> Config["配置中心"]
  Web --> Core["Core API"]
  Web --> AI["AI Service"]
  Web --> Runtime["Goose Runtime"]
  Config --> Metadata["Metadata Service"]
  Auth --> Policy["数据权限与工具策略"]
  AI --> Core
  Core --> Metadata
  Runtime --> MCP["MCP / Skill / Tool Registry"]
  MCP --> Policy
  Web --> Audit["审计 / 执行日志 / 验收"]
```
