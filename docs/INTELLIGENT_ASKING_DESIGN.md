# 智能问数整体设计

## 1. 目标定位

智能问数不是单一聊天入口，而是企业数据分析平台的统一交互层。它需要同时服务四类用户：

- 业务用户：快速得到可信答案、图表和报表卡片。
- 数据管理员：治理指标口径、语义模型、权限和知识。
- 系统管理员：管理运行时、MCP、密钥、审计和资源。
- 开发/运维：定位链路问题、评估效果、控制成本和稳定性。

产品上统一为“问数工作台”，技术上保留两类执行模式。用户可以像选择普通回答和深度研究一样，主动选择“快速问数模式”或“分析助手模式”：

```text
快速问数模式：
  面向标准问数、快速图表、报表卡片、低延迟和高稳定性。

分析助手模式：
  面向多轮分析、看板草稿、报告生成、文件理解、工具调用和复杂任务编排。
```

最终用户不需要理解 `Ask` 和 `Ask+` 的历史差异，只需要理解两种工作方式：

```text
快速问数模式：
  默认模式，适合快速生成答案、图表和报表卡片。

分析助手模式：
  深度模式，适合多轮分析、文件、MCP、看板草稿和复杂任务。
```

当快速问数达不到要求时，用户可以将当前会话升级到分析助手模式。升级时必须带上当前会话历史、问题、SQL、图表、错误、命中的语义上下文和用户反馈，避免重新开始。

## 2. 设计原则

### 2.1 一个入口，两个可选模式

前端只保留一个主入口：问数工作台。不要继续维护两个割裂页面：

```text
不推荐：
  Ask 页面
  Ask+ 页面
  两套 UI、两套历史、两套结果展示

推荐：
  问数工作台
    mode = fast_ask | analyst
    executor = ask_pipeline | ask_plus_runtime
```

```text
用户输入问题
  -> 默认使用用户当前选择的模式
  -> 系统可提示是否升级到分析助手
  -> 用户确认后带上下文切换执行器
  -> 失败时可降级或转人工确认
```

页面必须统一，模式只影响执行器、能力范围和结果形态。

### 2.2 语义优先，原库兜底

LLM 不直接猜数据库结构。问数时优先使用已发布语义模型、指标口径、字段解释和 SQL Pair。原库 schema 用于同步、校验和补全，不作为业务语义的唯一真相。

### 2.3 工具受治理，不裸奔

所有 MCP 和工具调用必须经过注册、授权、审计和限流。系统 MCP 与外部 MCP 统一管理，但策略不同。

### 2.4 Runtime 可回收，文件可持久

Ask+ 容器只承载临时运行时，不承载长期状态。历史文件、附件、生成物、看板草稿和工具产物必须持久化到项目目录或对象存储。

### 2.5 Prompt/Skill 版本化

Prompt 和 Skill 是生产资产，不是临时字符串。必须有版本、适用范围、评测结果、发布时间和回滚能力。

## 3. 产品形态

### 3.1 问数工作台

核心区域：

```text
顶部栏：
  workspace / project 切换、模式选择、全局搜索、用户菜单、运行状态。

左侧栏：
  历史会话、收藏问题、报表卡片、看板草稿。

主区域：
  对话、图表、数据表、结论、SQL、口径说明。

右侧抽屉：
  数据来源、字段口径、执行链路、工具调用、保存/发布设置。
```

主操作：

```text
快速问数：
  快速获得答案、图表、报表卡片。

分析助手：
  多轮规划、生成多个图表、生成看板/报告草稿。

转为分析助手：
  当快速问数结果不够好时，带当前上下文继续深度分析。

保存：
  保存为图表、看板卡片、SQL Pair、指标口径或知识。

发布：
  将草稿发布到看板、报告或知识库。
```

### 3.2 快速问数模式

目标：一句话生成可信的分析卡片。

输出结构：

```text
标题
结论摘要
图表
数据表
指标口径
数据来源
更新时间
可展开 SQL
推荐追问
保存动作
```

适用场景：

- 查询单个指标。
- 按时间、地区、产品等维度分析。
- 生成趋势图、排行图、分布图、明细表。
- 快速保存为报表卡片。

### 3.3 分析助手模式

目标：完成多步骤数据分析任务，生成可编辑草稿。

适用场景：

- “帮我做一个销售经营看板”。
- “分析本月收入下滑原因”。
- “读取这个 Excel，结合数据库生成报告”。
- “把异常门店发到飞书群，但先让我确认”。

输出结构：

```text
分析计划
数据需求
工具调用记录
中间结论
图表草稿
看板草稿
报告草稿
待确认动作
发布动作
```

### 3.4 模式切换

快速问数可以升级到分析助手。升级上下文至少包含：

```text
当前问题
历史追问
已生成 SQL
SQL 执行结果摘要
图表 spec
错误信息
命中的模型/字段/指标/SQL Pair
用户反馈
附件和 artifact 引用
trace_id
```

分析助手产出的看板、报告和文件作为 artifact 留在同一会话中。用户提出新的简单问题时，可以继续用快速问数模式执行，但历史仍属于同一个 conversation。

建议数据模型：

```text
conversation:
  id, project_id, current_mode, title, created_by

message:
  id, conversation_id, role, content, mode, artifacts

execution:
  id, message_id, executor_type, status, trace_id, input_context, output_artifacts

artifact:
  id, conversation_id, execution_id, type, uri, metadata, status
```

## 4. 总体架构

```mermaid
flowchart TD
  User["用户"] --> Web["apps/web: 问数工作台"]

  Web --> Router["Ask Router: 模式选择/升级判断"]
  Router --> FastAsk["快速问数 Pipeline"]
  Router --> AskPlus["分析助手 Runtime"]

  FastAsk --> Ask["ask 常驻服务: Goose ACP Lite 问数"]
  FastAsk --> Core["apps/core-api: SQL 规划/执行"]

  AskPlus --> GooseManager["apps/goose-manager: Runtime 管理"]
  GooseManager --> Runtime["Goose Runtime 容器"]
  Runtime --> MCPGateway["MCP Gateway / Registry"]

  MCPGateway --> SystemMCP["系统 MCP: metadata/query/audit/config"]
  MCPGateway --> ExternalMCP["外部 MCP: 飞书/Jira/CRM/对象存储"]

  AI --> Semantic["语义资产服务"]
  Core --> Semantic
  SystemMCP --> Semantic

  Semantic --> Metadata["metadata-service"]
  Metadata --> Postgres[("PostgreSQL")]
  AI --> Qdrant[("Qdrant")]
  Core --> DataSource[("业务数据源")]
  Runtime --> ArtifactStore[("Artifact Store / 项目文件目录")]
```

## 5. 执行链路

### 5.1 快速问数链路

```text
用户提问
  -> 使用快速问数模式
  -> 检索语义模型、指标、字段解释、SQL Pair、历史成功问题
  -> 生成 SQL
  -> SQL 安全校验
  -> core-api dry-plan / dry-run
  -> 执行查询
  -> 自动生成图表
  -> 生成结论和口径说明
  -> 推荐追问
  -> 用户保存为报表卡片/SQL Pair/知识
  -> 如不满意，可升级到分析助手继续处理
```

关键要求：

- SQL 必须只读。
- 必须设置 timeout、最大行数、最大扫描量。
- 失败时返回可理解错误，不返回底层堆栈。
- 可降级到只生成 SQL、只展示表格或提示补充语义。

### 5.2 分析助手链路

```text
用户提出复杂目标
  -> 读取当前 conversation 上下文
  -> Planner 拆解任务
  -> 读取项目语义和可用工具
  -> 生成分析计划
  -> 用户确认或自动执行低风险步骤
  -> 调用 MCP 查询数据/读取文件/生成图表
  -> 产出看板或报告草稿
  -> 用户编辑和确认
  -> 发布到看板/报告/知识库
```

关键要求：

- 写操作必须有人工确认。
- 外部系统调用必须记录审计。
- 生成物必须先进入草稿态，不直接覆盖生产看板。
- 长任务进入队列，避免阻塞 Web 请求。

## 6. 语义资产设计

### 6.1 语义来源

```text
原库 Schema：
  表名、字段名、类型、外键、样例值、统计信息。

业务建模：
  模型名、字段显示名、字段解释、关系、计算字段、指标。

知识库：
  术语、指标口径、业务规则、SQL Pair、历史问答。

运行反馈：
  用户纠错、保存的问题、采纳的 SQL、人工确认的图表。
```

### 6.2 语义发布链路

```text
数据源 introspection
  -> metadata-service 保存物理 schema
  -> modeling 页面编辑业务语义
  -> 指标/字段/关系校验
  -> 发布 manifest/version
  -> RAG 索引更新
  -> core-api 按 manifest 执行
  -> Ask/Ask+ 读取已发布语义
```

### 6.3 问数时语义选择

问数时优先级：

```text
1. 当前项目已发布 manifest
2. 已启用指标口径
3. 高质量 SQL Pair
4. 字段解释和业务术语
5. 历史成功问答
6. 原库 schema 补全
```

## 7. MCP 管理设计

### 7.1 MCP 类型

```text
系统 MCP：
  askdata.metadata
  askdata.query
  askdata.audit
  askdata.config
  askdata.dashboard
  askdata.knowledge

外部 MCP：
  飞书/钉钉/Slack
  Jira/GitHub/GitLab
  CRM/ERP
  对象存储
  内部业务系统
```

### 7.2 MCP Registry

建议模型：

```text
mcp_server:
  id, name, type, endpoint, auth_type, status, owner, created_at

mcp_tool:
  id, server_id, name, description, input_schema, output_schema, risk_level

mcp_binding:
  id, project_id, tool_id, role_id, enabled

mcp_secret:
  id, server_id, secret_ref, rotation_policy

mcp_policy:
  id, tool_id, allow_write, require_confirmation, rate_limit, timeout

mcp_audit_log:
  id, user_id, project_id, tool_name, arguments_summary, status, latency, trace_id
```

### 7.3 工具风险等级

```text
L0 只读元数据：
  可自动调用。

L1 只读数据查询：
  受项目/字段/行级权限控制，可自动调用。

L2 生成草稿：
  可自动调用，但不能发布。

L3 写外部系统：
  必须用户确认。

L4 高风险操作：
  管理员授权 + 二次确认 + 完整审计。
```

## 8. Goose Runtime 设计

### 8.1 Runtime 粒度

当前 `goose-manager` 更接近 session 级容器。建议演进为：

```text
runtime_key = project_id + user_id
```

同一用户在同一项目里的多个 Ask+ 会话复用一个 runtime。会话只作为上下文和文件目录隔离单位。

第一版实现：

```text
runtime_key = userEmail + projectId
```

选择 userEmail 是为了匹配当前认证模型；后续引入稳定用户表后，再迁移为 user_id + project_id。

### 8.2 项目切换回收

```text
切换项目
  -> 检查旧项目是否有运行中 ANALYST execution
  -> 无运行中任务则 stop/remove 旧项目 runtime
  -> 有运行中任务则保留旧项目 runtime
  -> 文件和会话历史保留
```

推荐默认策略：

```text
活跃 runtime：
  继续运行。

idle runtime：
  5-15 分钟后停止。

运行中 execution：
  不因项目切换被强制停止。

超过用户容器配额：
  优先回收最久未使用的 idle runtime。

退出登录：
  detach 当前 runtime，可配置是否立即回收。
```

### 8.3 文件目录

```text
/data/askplus/
  workspaces/{workspaceId}/
    projects/{projectId}/
      users/{userId}/
        sessions/{sessionId}/
          uploads/
          artifacts/
          drafts/
          logs/
```

容器通过只读/读写策略挂载对应目录。长期建议迁移到对象存储，并由 artifact service 管理访问权限。

### 8.4 资源治理

必须支持：

- 每用户最大 runtime 数。
- 每项目最大 runtime 数。
- 全局最大 runtime 数。
- runtime CPU / memory / pids limit。
- 单次任务 timeout。
- 单次工具调用 timeout。
- 附件大小限制。
- idle 回收。
- 管理员手动停止。

生产环境不建议直接暴露 Docker Socket。更安全的方案是 Kubernetes Pod 调度、受限 Docker Socket Proxy 或独立 Runtime Orchestrator。

## 9. Prompt 与 Skill 设计

### 9.1 注入分层

```text
系统级：
  安全边界、工具调用规则、输出格式、拒答规则。

项目级：
  项目业务目标、语言、默认指标域、已发布语义版本。

工具级：
  MCP tool 的用途、参数、返回值、失败处理。

任务级：
  当前问题、会话历史、附件、临时约束。
```

原则：

- 不注入无关态度、性格、泛泛而谈的信息。
- 不把全部语义一次性塞入上下文。
- 通过 MCP/RAG 动态取业务语义。
- Prompt 改动必须可评测、可灰度、可回滚。

### 9.2 Prompt Registry

建议模型：

```text
prompt_template:
  id, name, scenario, content, version, status

prompt_binding:
  id, project_id, mode, prompt_id, version

prompt_eval_result:
  id, prompt_id, version, dataset_id, score, failed_cases, created_at
```

### 9.3 评测指标

```text
SQL 正确率
SQL 执行成功率
图表选择准确率
口径命中率
人工采纳率
追问率
工具调用成功率
平均延迟
平均成本
高风险误调用次数
```

## 10. 看板生成设计

分析助手可以生成看板，但必须先生成草稿。

### 10.1 看板生成流程

```text
用户目标：
  帮我做一个销售经营看板

系统流程：
  1. 识别业务主题
  2. 推荐看板结构
  3. 推荐核心指标
  4. 逐个生成卡片 SQL
  5. 执行和校验数据
  6. 自动选择图表
  7. 生成布局草稿
  8. 生成口径说明
  9. 用户确认发布
```

### 10.2 草稿结构

```text
dashboard_draft:
  title
  description
  filters
  sections
  cards
  layout
  data_sources
  semantic_version
  validation_status
```

每张卡片：

```text
card:
  title
  question
  sql
  chart_spec
  insight
  metric_definitions
  data_preview
  validation_errors
```

## 11. 前端页面设计

### 11.1 问数工作台

必须包含：

- 模式入口：快速问数 / 分析助手。
- 从快速问数升级为分析助手。
- 当前项目语义状态。
- 会话历史。
- 推荐问题。
- 图表/表格/SQL 切换。
- 保存为卡片。
- 生成看板草稿。
- 右侧执行详情。

### 11.2 Runtime 管理

面向管理员：

- 当前运行 runtime 列表。
- 用户、项目、session、容器状态。
- CPU/内存/启动时间/最后活跃时间。
- 停止/回收/查看日志。
- idle 策略和配额配置。

### 11.3 MCP 管理

面向管理员：

- MCP Server 列表。
- Tool schema。
- 授权绑定。
- SecretRef。
- 连通性测试。
- 调用审计。
- 风险等级和确认策略。

### 11.4 语义资产

面向数据管理员：

- 数据源 schema。
- 业务模型。
- 指标口径。
- 字段解释。
- SQL Pair。
- 语义发布版本。
- 问数效果评测。

## 12. 企业级保障

### 12.1 稳定性

- Web 请求不得承载长任务。
- 长任务进入队列。
- Ask+ 超时可降级到快速问数。
- Goose runtime 按配额和 idle 策略回收。
- core-api 执行层必须有 timeout 和并发控制。

### 12.2 安全

- 数据源密钥不进入 AI Service 和 Runtime prompt。
- 所有 secret 使用 secretRef。
- SQL 默认只读。
- 写工具必须人工确认。
- MCP 调用必须鉴权和审计。
- 支持 workspace/project/user/role/policy 权限模型。

### 12.3 可观测性

每次问数生成 `trace_id`，串联：

```text
web
  -> ask router
  -> ask / goose runtime
  -> mcp
  -> core-api
  -> datasource
```

必须记录：

- 问题。
- 模式。
- 命中的语义版本。
- 生成 SQL。
- 执行耗时。
- 返回行数。
- 工具调用。
- 错误码。
- 用户反馈。

## 13. 分阶段路线

### P0：统一入口和稳定闭环

- 前端统一为“问数工作台”，不再暴露割裂的 Ask / Ask+ 页面。
- 在同一页面支持快速问数 / 分析助手模式切换。
- 支持快速问数结果带上下文升级为分析助手。
- 保留快速问数 pipeline，增强图表和报表卡片能力。
- Ask+ 支持按 `user + project` 复用 runtime。
- 项目切换时旧 runtime idle 回收。
- 建立基础 MCP Registry。
- 建立 Prompt/Skill 版本管理雏形。

### P1：语义治理和看板草稿

- 语义资产版本化发布。
- 快速问数支持保存为报表卡片。
- 分析助手支持生成看板草稿。
- MCP 权限、secretRef、审计日志完善。
- 引入离线 eval 数据集。

### P2：企业级运行治理

- Runtime Orchestrator 替换直接 Docker Socket。
- 长任务队列化。
- OpenTelemetry trace。
- 全链路限流、熔断、配额。
- 项目级权限和行列级策略。

### P3：智能分析平台

- 自动生成报告。
- 外部业务系统联动。
- 指标异常检测。
- 分析工作流模板。
- 企业 SSO、审批流、成本中心。

## 14. 推荐改造顺序

建议不要先大改 Agent，而是从最能提升产品确定性的地方开始：

```text
1. 统一问数工作台前端入口和页面骨架。
2. 把 Ask / Ask+ 改造成两个 executor，共用 conversation。
3. 支持快速问数升级到分析助手，并传递完整上下文。
4. 增强快速问数，让一句话能生成可信报表卡片。
5. 把 Ask+ runtime 粒度改为 user + project。
6. 做 MCP Registry 和权限审计。
7. 做语义资产版本化和 Prompt Eval。
8. 做看板草稿生成。
9. 做队列化、Trace、K8s 化。
```

这样可以保留现有 Ask 的稳定性，同时让 Ask+ 逐步承担复杂分析，而不是一口气把所有问数都压到重 Agent 链路上。
