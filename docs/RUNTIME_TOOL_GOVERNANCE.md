# Runtime Capability Governance

更新时间：2026-06-27

## 1. 目标

Runtime 里的 Word、Excel、PPT、图片、PDF、浏览器渲染、Python 数据分析和机器学习能力，不能按“容器里装了一堆包”来治理。平台要管理的是稳定能力、可替换实现、运行环境版本和项目策略。

```text
Runtime Capability
  用户和项目看到的能力，例如 Python 分析、演示文稿生成、Excel 报表、机器学习。

Capability Provider
  某个能力的具体实现，例如一个 Python adapter、一个文档生成器、一个图表引擎。

Runtime Profile
  Provider 运行所需的镜像、系统依赖、Python/Node 包、字体和资源限制。

Project Policy
  当前项目允许哪些能力、哪些 provider、是否需要确认、限流和预算。

Execution
  本次实际调用的能力、provider、profile、输入、输出、错误和产物。
```

## 2. 基本边界

| 对象 | 是否面向项目管理员 | 例子 | 说明 |
|---|---:|---|---|
| Runtime Capability | 是 | Python 数据分析、PPT 生成、Excel 报表、ML 原型 | 产品化能力 |
| Capability Provider | 是 | 某个 PPT provider、某个 Python executor | 可选实现和版本 |
| Runtime Profile | 系统级为主 | `python-office:2026.06.27` | 环境、依赖和资源 |
| Python / Node 包 | 否 | pandas、python-pptx、sklearn | profile 内部依赖 |
| MCP Tool | 有时 | `askdata.query`、文档生成 tool | Goose 调用入口 |
| Result Product | 是 | SQL、表格、结果卡片、图表 | AskOne 结构化结果 |

不要把裸包暴露成项目能力，也不要把某个 provider 名写成产品能力。

## 3. 第一版 Capability Profile

第一版可以仍然使用一个较完整的 runtime 镜像，但配置中心和 manifest 必须按能力边界暴露。

### 3.1 企业智能问数默认配置

平台默认按两个能力包治理，不直接沿用 Goose 桌面端默认扩展。

| 能力包 | 默认用途 | Skill | MCP / Tool | Goose builtin 扩展 | Python profile |
|---|---|---|---|---|---|
| `ask_lite` | 普通问数、高并发、服务端化 | `askone-intent-router`、`askone-metadata-grounding`、`askone-sql-author` | `askdata.metadata`、`askdata.business_terms`、`askdata.sql_examples`、`askdata.query`、SQL/表格/结果卡片 | 默认全关 | `none` |
| `deep_analysis` | 附件、图表、Office 产物、统计/机器学习、长任务 | Ask Lite 全部 + `askone-data-analyst`、`askone-data-sampler`、`askone-artifact-producer` | Ask Lite 全部 + `askdata.python`、`presentation.deck`，以及项目验收通过的外部 MCP | 默认只开 `skills`，`todo` 仅作为可选长任务计划扩展 | `askone-data-science-v1` |

默认阻断的 Goose builtin 扩展：

```text
developer
code_execution
apps
extensionmanager
summon
tom
chatrecall
summarize
autovisualiser
memory
analyze
```

这些扩展对个人 Goose 很有用，但在企业问数里会扩大文件系统、shell、全局记忆、动态 app、扩展自管理和跨会话委派风险。对应能力应沉到受控 MCP、Runtime Tool、平台记忆和结果产品里。

```text
data:
  SQL 查询
  表格处理
  CSV / JSON 数据集处理

python-analysis:
  Python 数据分析
  统计分析
  图表生成

office:
  Word 报告
  Excel 报表
  PPT 演示文稿
  PDF 读取和导出

visual:
  图表渲染
  图片处理
  SVG / PNG 预览

ml:
  特征处理
  机器学习原型
  模型评估

browser:
  Playwright 渲染
  页面截图
  HTML/PDF 预览
```

后续资源压力变大后，再把 runtime 镜像拆成 `base`、`office`、`visual`、`ml`、`browser` 等多个 profile。

## 4. 能力注册模型

```text
runtime_capability:
  capability_id
  display_name
  category
  description
  risk_level
  default_enabled
  result_product_types
  status
  created_at
  updated_at

capability_provider:
  provider_id
  capability_id
  display_name
  provider_type
  provider_version
  tool_api_version
  source_type
  source_ref
  source_revision
  adapter
  runtime_profile_id
  runtime_profile_version
  checksum
  validation_suite
  status
  installed_at
  activated_at
  deprecated_at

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
  validation_suite
  status

project_capability_policy:
  project_id
  capability_id
  provider_id
  enabled
  require_confirmation
  rate_limit
  timeout_ms
  max_artifact_size_mb
  budget_policy
  updated_by
  updated_at

tool_execution_log:
  execution_id
  project_id
  user_id
  session_id
  capability_id
  provider_id
  runtime_profile_id
  tool_api_version
  provider_version
  runtime_profile_version
  arguments_summary
  result_product_ids
  output_artifact_ids
  status
  latency_ms
  error
  created_at
```

第一版不一定一次性建完整表，但代码和产品边界要按这个模型设计。

## 5. 版本模型

版本分四层，不能混在一起。

```text
Capability Version:
  产品能力或结果协议的版本。

Tool API Version:
  Goose/MCP 调用 adapter 的输入输出契约版本。

Provider Version:
  具体实现版本。

Runtime Profile Version:
  镜像、Python/Node、系统包、字体和依赖锁定版本。
```

示例：

```text
capability_id: artifact.presentation
capability_version: 1.0.0
tool_api_version: 1.0.0

provider_id: presentation-provider-example-2026-06
provider_version: 0.1.0
source_type: git
source_ref: internal/presentation-provider
source_revision: commit-sha

runtime_profile_id: python-office
runtime_profile_version: 2026.06.27
```

如果旧代码里还存在 `presentation.deck` 这样的 tool id，它只能作为 adapter/tool contract 的历史标识保留；配置中心不应把它展示成产品能力名称。

## 6. Python 包管理

Python 项目会持续迭代，必须按 Runtime Profile 管。

```text
1. 依赖进入 lockfile。
2. 生成 wheelhouse 或离线依赖包。
3. 构建新 runtime image。
4. 记录 image digest、lockfile、profile version。
5. 跑 validation suite。
6. provider 绑定新 profile version。
7. 项目灰度切 provider 或 profile。
8. 保留旧 profile 回滚窗口。
```

生产规则：

- 生产 runtime 不临时 `pip install` 或 `npm install`。
- 项目策略不能直接选择 Python 包。
- 能力 provider 只能使用已批准的 runtime profile。
- 每次执行记录 provider 和 profile 版本。

## 7. 能力更新与替换流程

```text
1. 新增候选 provider
   状态为 CANDIDATE，不影响线上项目。

2. 锁定 source revision
   git source 记录 commit SHA；local snapshot 生成 checksum。

3. 构建 runtime profile
   固定依赖版本，生成镜像 tag、digest 和 lockfile。

4. 跑能力验收集
   使用标准输入样例生成标准输出。

5. 灰度到测试项目
   只给指定项目启用新 provider。

6. 对比 execution 指标
   成功率、耗时、产物大小、错误类型、人工修正率。

7. 激活新 provider
   项目策略从旧 provider 切到新 provider。

8. 保留回滚窗口
   旧 provider 标记 DEPRECATED，不立即删除。

9. 清理旧版本
   超过保留期且无项目引用后再删除镜像和依赖。
```

状态机：

```text
CANDIDATE
  -> TESTING
  -> CANARY
  -> ACTIVE
  -> DEPRECATED
  -> REMOVED
```

## 8. 能力验收集

每个 provider 都必须有最小验收集。

演示文稿生成能力示例：

```text
输入：
  Markdown 数据分析报告。
  带表格的数据集。
  可选演示文稿模板。

输出：
  可打开的演示文稿文件。
  页面可编辑。
  图表、表格和中文字体正常。
  页数、标题、关键数字与输入一致。
  文件登记为 artifact。
  预览图可读。

指标：
  生成成功率。
  平均耗时。
  产物大小。
  人工修正次数。
  预览截图可读性。
```

Python 数据分析能力示例：

```text
输入：
  CSV / Excel / SQL 查询结果。
  分析目标。

输出：
  结构化结论。
  可复查代码片段或执行摘要。
  图表 artifact。
  可选数据集 artifact。

指标：
  执行成功率。
  超时率。
  结果可复现性。
  资源消耗。
```

## 9. 与 MCP 的关系

Runtime Capability 不是天然等于 MCP。MCP 只是 Goose 调用能力的入口之一。

```text
Capability
  产品语义，例如“生成演示文稿”。

Provider
  实现能力。

Runtime Profile
  运行 provider。

MCP Tool
  暴露给 Goose 的调用入口。

Result Product / Artifact
  平台保存和前端渲染的输出。
```

Ask Lite 默认只暴露问数必要 MCP：metadata、business terms、SQL examples、query。Deep Analysis 才按项目策略暴露 Python、Office、ML、外部 MCP 等能力。

## 10. 与结果产物的关系

SQL、表格、结果卡片、图表是 AskOne Result Product，不是普通可选工具。

```text
SQL:
  需要 SQL 安全、数据权限、审计和可回放。

表格:
  需要列 schema、样例行、下载策略和权限。

结果卡片:
  需要前端 renderer、指标口径、图表 schema 和看板 pin。

文件产物:
  需要 artifact store、owner、visibility、下载审计。
```

Runtime tool 可以生成这些结果，但最终必须注册到平台结果体系，不能只留在 Goose 容器临时目录。

## 11. 第一版落地建议

```text
1. 先在配置中心定义 runtime_capability、capability_provider、runtime_profile 的最小数据模型。
2. 把现有 Python、Office、图表、ML 能力归类为 Runtime Capability。
3. 把具体实现登记为 provider candidate，不直接写成全局默认。
4. 在项目级策略里选择 capability + provider。
5. Orchestrator 生成 Session Capability Manifest。
6. MCP Gateway 根据 manifest 暴露 tools/list，并在 tools/call 前再次校验。
7. execution 记录 capability/provider/profile/result/artifact。
```

当前重点不是立刻实现某个 provider，而是把能力治理模型立稳，后续 provider 才能持续升级、灰度和回滚。
