# Goose-Inspired Platform Governance

更新时间：2026-06-27

## 1. 结论

AskOne 可以借鉴 Goose 的能力组织方式，但不要把 Goose 的内部实现搬进平台，也不要修改 Goose 源码。

目标边界：

- Goose 是可替换 Agent runtime。
- AskOne 是企业控制面，负责项目、人员、权限、配置、历史、产物、审计和灰度。
- 配置中心管理“能力、版本、策略和绑定”，不是管理一堆 prompt，也不是管理容器里散落的包。
- SQL、表格、结果卡片必须保留，但它们应作为 AskOne 的结果产物体系管理，不作为普通外部 MCP 插件随意替换。
- Python、Word、PPT、Excel、机器学习、画图等能力应作为 Runtime Capability + Provider + Runtime Profile 管理，再通过 MCP 或内部工具入口暴露给 Goose。

本阶段先不做 prompt 定稿。等 skill、MCP、Runtime Profile、LLM Profile 和结果产物边界稳定后，再把可配置的运行要求沉淀为模板。

## 2. Goose 值得借鉴的部分

Goose 当前源码里最值得借鉴的是“注册表 + 会话级加载 + 工具检查 + recipe”的治理思路。

| Goose 机制 | AskOne 借鉴方式 | 本地参考 |
|---|---|---|
| Provider Registry / Declarative Provider | LLM Center：Provider、Model、Model Profile、用途绑定 | `goose-v1.39.0/crates/goose/src/providers/provider_registry.rs`、`config/declarative_providers.rs` |
| Extension Config / `available_tools` | MCP/Extension Registry：按会话生成 allowlist | `goose-v1.39.0/crates/goose/src/agents/extension.rs`、`extension_manager.rs` |
| Tool Inspection / Permission | Tool Inspector Pipeline：权限、项目、SQL、安全、成本、资源检查 | `goose-v1.39.0/crates/goose/src/tool_inspection.rs`、`config/permission.rs` |
| Recipe | Analysis Playbook：可版本化的分析流程，不直接写死实现 | `goose-v1.39.0/crates/goose/src/recipe/mod.rs` |
| Context Compaction | AskOne Conversation Memory：平台事实源 + 摘要恢复 | `goose-v1.39.0/crates/goose/src/context_mgmt/mod.rs` |
| Usage Estimator | 用量、成本、预算和 fallback 估算 | `goose-v1.39.0/crates/goose/src/providers/usage_estimator.rs` |
| Skill | Skill Registry：方法论、领域能力和依赖声明 | `goose-v1.39.0/crates/goose/src/skills/*` |

注意：这些是治理模式，不是直接依赖 Goose 内部模块。

## 3. 总体控制面

```mermaid
flowchart TD
  Config["配置中心 / Control Plane"] --> LLM["LLM Center"]
  Config --> Capability["Capability Center"]
  Config --> Policy["Policy & Inspector"]
  Config --> Runtime["Runtime Profile Registry"]
  Config --> Playbook["Analysis Playbook"]

  LLM --> Manifest["Session Capability Manifest"]
  Capability --> Manifest
  Policy --> Manifest
  Runtime --> Manifest
  Playbook --> Manifest

  Manifest --> Orchestrator["AskOne Orchestrator"]
  Orchestrator --> ACP["Goose ACP Session"]
  Orchestrator --> MCPGateway["AskOne MCP Gateway"]

  ACP --> MCPGateway
  MCPGateway --> InternalTools["Internal MCP Tools"]
  MCPGateway --> RuntimeTools["Runtime Capabilities"]
  MCPGateway --> ExternalMCP["Project External MCP Proxy"]

  InternalTools --> ResultProducts["SQL / Table / Result Card"]
  RuntimeTools --> Artifacts["Artifact Store"]
  ExternalMCP --> Audit["Audit / Tool Logs"]
  ResultProducts --> History["Platform History Store"]
  Artifacts --> History
  Audit --> History
```

关键点：

- 配置中心不直接让 Goose 全局加载所有能力。
- Orchestrator 按 `projectId + userId + mode + taskType + playbook` 计算本轮 manifest。
- Goose 通过 ACP 会话拿到本轮 MCP server。
- MCP Gateway 在 `tools/list` 和 `tools/call` 双层执行 allowlist、项目权限和审计。
- 平台历史和产物库是事实源，Goose 本地会话可丢弃、可重建。

## 4. 概念边界

| 对象 | 定位 | 配置中心怎么管 |
|---|---|---|
| Skill | 方法、流程、领域知识和使用约束 | 版本、来源、兼容 Goose 版本、依赖能力、项目/角色可见范围 |
| MCP Server | 工具协议入口 | transport、endpoint、secretRef、tool schema、风险等级、项目绑定 |
| MCP Tool | 可调用的具体动作 | tool id、输入输出 schema、风险、确认策略、限流、审计 |
| Result Product | AskOne 的结构化结果 | SQL、表格、结果卡片、图表、看板 pin、下载和回放策略 |
| Runtime Capability | 可由运行时完成的能力 | Python 分析、Word、PPT、Excel、PDF、图片、ML、浏览器渲染 |
| Runtime Profile | 能力运行环境 | 镜像、Python/Node 包、系统依赖、字体、资源限制、验收集 |
| Provider | 某个能力的实现 | provider id、版本、源码/镜像、adapter、checksum、灰度状态 |
| LLM Provider | 大模型供应商入口 | engine、baseUrl、secretRef、model list、健康检查、成本 |
| LLM Model | 一个具体模型 | context limit、tool calling、JSON、vision、reasoning、价格和生命周期 |
| LLM Profile | 用途绑定 | SQL 生成、解释、图表、深度分析、压缩摘要、检查器等 |
| Playbook | 产品化分析流程 | 输入 schema、步骤、需要能力、结果产物、评测和灰度 |

不要混淆三件事：

- 数据模型是项目语义资产，不是 LLM。
- Python 包是 Runtime Profile 的依赖，不是项目直接选择的工具。
- PPT/Word/Excel 不是某个固定 provider，它们是 Runtime Capability，后面可以有多个 provider 实现。

## 5. LLM Center

Goose 的 provider 管理非常值得借鉴。AskOne 配置中心建议拆成三层。

### 5.1 Provider Registry

系统级维护供应商入口：

```text
llm_provider:
  provider_id
  engine
  display_name
  base_url
  auth_mode
  secret_ref
  headers_template
  timeout_seconds
  supports_streaming
  supports_dynamic_models
  health_check_config
  status
  created_at
  updated_at
```

`engine` 可以是 `openai`、`anthropic`、`openai-compatible`、`ollama`、`azure-openai`、`bedrock` 等。密钥只保存 `secret_ref`，不进入 prompt、不落到普通项目配置里。

### 5.2 Model Registry

系统级维护模型能力：

```text
llm_model:
  model_id
  provider_id
  display_name
  context_limit
  output_limit
  supports_tool_calling
  supports_json_schema
  supports_vision
  supports_reasoning
  supports_streaming
  input_price
  output_price
  latency_tier
  lifecycle_status
  tags
```

这层要解决“模型能不能用工具、能不能 JSON、上下文多大、成本多少”的问题，避免业务代码到处写模型特性判断。

### 5.3 Model Profile

项目级绑定用途，不直接到处选模型名：

```text
llm_profile:
  profile_id
  scope
  purpose
  primary_model_id
  fallback_model_ids
  temperature
  max_output_tokens
  timeout_ms
  budget_policy
  rate_limit_policy
  status
```

推荐用途：

| Profile | 用途 |
|---|---|
| `ask-lite-fast` | 普通问数快速意图理解和轻量解释 |
| `ask-lite-sql` | SQL 生成、修正和解释 |
| `deep-analysis` | 深度分析、多轮工具协作 |
| `artifact-generation` | 生成 Word/PPT/Excel/图表等产物 |
| `summary-compact` | 历史压缩和恢复包摘要 |
| `tool-inspection` | 工具调用风险判断 |
| `quality-eval` | 离线评测和回归 |

解析顺序：

```text
系统默认
  -> 项目默认
  -> 模式默认（Ask Lite / Deep Analysis）
  -> Playbook / Task 默认
  -> 本次会话显式 override
```

所有解析结果都写入 `Session Capability Manifest`，便于审计和复盘。

## 6. Skill 管理

Skill 不应该是散落在容器目录里的 Markdown。配置中心需要把 skill 当作可发布资产。

```text
skill:
  skill_id
  version
  display_name
  source_type
  source_ref
  checksum
  compatible_goose_versions
  required_mcp_tools
  required_runtime_capabilities
  required_result_products
  required_llm_profiles
  scope
  owners
  validation_suite
  lifecycle_status
```

生命周期：

```text
DRAFT -> CANDIDATE -> TESTING -> CANARY -> ACTIVE -> DEPRECATED -> REMOVED
```

加载原则：

- Ask Lite 只加载问数必需 skill。
- Deep Analysis 根据项目、人员、任务和 Playbook 加载。
- 不把全部项目 skill 打进共享 Ask 服务。
- Skill 依赖 MCP/Runtime/Result Product 时必须显式声明，Orchestrator 统一校验。

## 7. MCP 和 Tool 管理

Goose 的 extension + `available_tools` 思路可以直接借鉴，但在不改 Goose 的前提下由平台实现等价边界。

系统级：

```text
mcp_server_template:
  server_key
  display_name
  transport
  endpoint_template
  auth_mode
  secret_ref_policy
  tool_discovery_mode
  risk_level
  status
```

项目级：

```text
project_mcp_binding:
  project_id
  server_key
  enabled
  allowed_tool_ids
  context_mapping
  require_confirmation
  timeout_ms
  rate_limit
```

会话级：

```text
goose_extension_manifest:
  key
  transport
  source
  available_tools
  enforcement
```

零改 Goose 的实现方式：

- ACP `session/new` 只传当前会话需要的 MCP server。
- AskOne MCP Gateway 的 `tools/list` 只返回 allowlist 交集。
- AskOne MCP Gateway 的 `tools/call` 再校验用户、项目、工具、数据权限和 context token。
- 外部 HTTP MCP 默认走平台代理，避免 Goose 直接拿到外部 endpoint 和密钥。
- Stdio/SSE 外部 MCP 默认禁用，除非项目策略显式允许并有单独安全评估。

## 8. Python 与 Runtime Profile

Python 项目会持续迭代，所以不能把 `pip install` 或包名写成平台能力。正确模型是：

```text
Runtime Capability
  用户和项目看到的能力，例如 Python 数据分析、ML、PPT、Excel、PDF。

Provider
  某个能力的具体实现，例如某个 Python adapter、文档生成器、图表引擎。

Runtime Profile
  Provider 运行所需的镜像、包、系统依赖和资源限制。

Package Lock
  Runtime Profile 的依赖锁定，不直接暴露给项目用户。
```

推荐 Runtime Profile：

| Profile | 内容 |
|---|---|
| `python-data-base` | pandas、numpy、duckdb、matplotlib、基础统计 |
| `python-office` | docx、xlsx、pptx、PDF、字体和预览 |
| `python-ml` | sklearn、statsmodels、特征处理、模型评估 |
| `browser-render` | Playwright、截图、HTML/PDF 渲染 |
| `doc-parse` | PDF、Office、图片 OCR 和文本抽取 |

`runtime_profile` 建议字段：

```text
runtime_profile:
  profile_id
  version
  image_ref
  image_digest
  python_version
  node_version
  package_lock_ref
  wheelhouse_ref
  system_packages
  fonts
  resource_limits
  network_policy
  compatible_provider_ids
  validation_suite
  lifecycle_status
```

升级规则：

- 每次 Python 包升级生成新的 Runtime Profile 版本。
- Provider 绑定具体 profile 版本。
- 项目策略绑定 provider，而不是绑定裸包。
- 旧 profile 在保留期内可回滚。
- 生产容器不临时安装依赖。

## 9. SQL、表格、结果卡片怎么管

这三类不是“可选工具”，而是问数产品的核心结果产物。

| 对象 | 定位 | 生成入口 | 保存位置 |
|---|---|---|---|
| SQL | Result Product | AskOne 内部 query / sql 工具 | 平台 DB、审计、消息 artifact |
| 表格 | Result Product | SQL 执行结果或上传数据集 | 平台 DB / artifact store |
| 结果卡片 | Result Product | AskOne renderer 或分析工具输出 | 平台 DB、消息结构化 payload |
| 图表 | Result Product + Renderer | 图表推荐、Python、前端渲染 | 平台 DB / artifact store |
| 文件产物 | Artifact | Runtime Capability | artifact store |

治理原则：

- SQL、表格、结果卡片在平台侧有强 schema 和权限，不应该完全交给外部 MCP。
- MCP 可以是生成或查询入口，但最终要注册为 AskOne Result Product。
- 前端只消费结构化 result payload，不依赖 Goose 容器里残留的临时文件。
- 历史回放、看板 pin、下载和权限判断都以平台保存的数据为准。

## 10. Tool Inspector Pipeline

Goose 的 Tool Inspection 值得平台化。AskOne 建议实现独立检查器链路：

```text
SessionManifestInspector
  会话创建前，检查项目、人员、模式和能力包。

ToolListInspector
  tools/list 前，过滤用户和项目不可见工具。

ToolCallInspector
  tools/call 前，检查参数、权限、风险和资源。

ArtifactInspector
  产物发布前，检查 owner、visibility、大小、敏感信息和下载策略。
```

检查器建议：

| Inspector | 作用 |
|---|---|
| AuthInspector | 用户登录、项目成员、角色 |
| ProjectScopeInspector | 防止跨项目 MCP、数据源、artifact |
| SqlSafetyInspector | 只读 SQL、limit、危险函数、数据权限 |
| DataSensitivityInspector | 敏感字段、行级权限、脱敏 |
| RuntimeResourceInspector | CPU、内存、超时、文件大小 |
| ExternalEgressInspector | 外部 MCP、URL、网络访问 |
| CostBudgetInspector | LLM 成本、工具成本、项目预算 |
| ArtifactPolicyInspector | 产物 visibility、owner、过期和下载 |
| ToolRiskInspector | 只读、写操作、高风险操作确认 |

返回结果：

```text
ALLOW
ASK_BEFORE
DENY
ALLOW_WITH_REDACTION
```

## 11. Analysis Playbook

Goose Recipe 可以借鉴为 AskOne 的 Analysis Playbook，但不要一开始就写死 prompt。

```text
analysis_playbook:
  playbook_id
  version
  display_name
  mode
  input_schema
  required_llm_profiles
  required_skills
  required_mcp_tools
  required_runtime_capabilities
  required_result_products
  steps
  validation_suite
  rollout_policy
  lifecycle_status
```

示例：

| Playbook | 模式 | 需要能力 |
|---|---|---|
| `ask-lite-query` | Ask Lite | metadata、query、SQL、table、result card |
| `deep-data-analysis` | Deep Analysis | Python 数据分析、图表、artifact |
| `office-report` | Deep Analysis | Word/PPT/Excel provider、artifact、preview |
| `ml-prototype` | Deep Analysis | python-ml、dataset artifact、模型评估卡片 |

Playbook 先管理流程和依赖，后续再绑定可版本化的系统要求模板。

## 12. 升级策略

每一种升级都走“新增版本、验收、灰度、切换、保留回滚、删除”的流程。

| 升级对象 | 不应该做 | 应该做 |
|---|---|---|
| Goose | 改 Goose 源码后直接上线 | 换 `goose-vX.Y.Z` 和 runtime 镜像，跑 ACP contract smoke |
| LLM Provider | 到处改模型名和密钥 | Provider/Model/Profile 新增版本或绑定 |
| MCP Server | 全项目直接换 endpoint | 新 server template 或 provider，项目灰度绑定 |
| Runtime Profile | 生产容器临时 pip install | 新镜像、新 lockfile、新 validation suite |
| Python 包 | 让用户直接选包 | 作为 Runtime Profile 依赖升级 |
| Skill | 覆盖旧文件 | 新 skill version + canary |
| Result Product | 改 payload 不兼容 | 新 schema version + renderer 兼容 |
| Playbook | 直接替换流程 | 新 playbook version + 项目灰度 |

## 13. 配置中心信息架构

系统级：

```text
配置中心 / 系统级
  总览
  LLM Center
    Providers
    Models
    Model Profiles
    Usage & Budget
  Capability Catalog
    Skills
    MCP Servers
    Runtime Capabilities
    Runtime Profiles
    Result Products
  Inspector Policies
  Runtime Cluster
  Secrets
  Audit
```

项目级：

```text
配置中心 / 项目级
  项目总览
  LLM 绑定
  MCP 绑定
  Skills / Playbooks
  Result Products
  Runtime 策略
  数据源与语义资产状态
  项目权限
  评测与质量
  项目审计
```

第一版不用把所有页面都做全，但对象归属必须从一开始正确。

## 14. 近期落地顺序

### M0：文档和模型冻结

- 固定上述对象边界。
- 清理 `presentation.deck`、`ppt-master`、Python 包等过早写死的产品表述。
- 明确 SQL、表格、结果卡片属于 Result Product。

### M1：Registry 最小模型

- LLM Provider / Model / Profile。
- MCP Server Template / Project MCP Binding。
- Runtime Capability / Provider / Runtime Profile。
- Skill Registry / Playbook Registry。
- Result Product Registry。

第一版可以先是配置文件 + API 聚合，不必一次性全部建表。

### M2：Manifest Resolver

- 输入 `projectId/userId/mode/taskType/playbookId`。
- 输出 `Session Capability Manifest`。
- Manifest 同时给 Goose ACP、MCP Gateway、前端和审计使用。

### M3：配置中心 UI

- 系统级 LLM Center。
- 系统级 Capability Catalog。
- 项目级能力绑定。
- 项目级 Runtime 策略。
- 项目级 Result Product 状态。

### M4：强制执行

- MCP `tools/list` 和 `tools/call` 强制 allowlist。
- Tool Inspector Pipeline 强制执行。
- Artifact publish 强制权限和 owner。
- 所有执行写审计。

### M5：灰度和观测

- Goose 升级 smoke。
- Runtime Profile 验收集。
- Provider 成功率和错误分类。
- LLM 成本、tool 成本、项目预算。

## 15. 当前决策

- 不改 Goose 源码。
- 不让共享 Ask 服务加载全部项目 skill、MCP 和工具。
- 不把 Python 包当成项目可选工具。
- 不把某个 PPT provider 写成平台唯一答案。
- 保留 SQL、表格、结果卡片，并提升为 Result Product。
- `presentation.deck` 如果在旧代码中继续存在，只能视为历史 tool id 或 adapter contract，配置中心应展示“演示文稿生成能力”和 provider 版本，而不是把该 id 当作产品概念。
- prompt 和系统要求后置，等能力模型稳定后再配置化。
