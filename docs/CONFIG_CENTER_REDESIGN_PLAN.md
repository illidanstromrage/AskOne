# 配置中心重设计计划

## 1. 目标

当前配置中心的问题不是页面不够多，而是缺少清晰归属。系统级配置、项目级配置、运行状态、业务语义、密钥、MCP 和权限混在一起，用户会感觉像杂货间。

重设计目标：

```text
系统级：
  管平台能力、全局策略、服务健康、默认值和跨项目治理。

项目级：
  管当前项目的数据源、知识库状态、大模型绑定、MCP、Runtime、权限和评测。
```

当前没有独立租户概念，项目就是业务隔离边界。不要提前引入租户/Workspace 层。

## 2. 设计原则

- 系统级和项目级必须分开，不能混在同一个表单。
- 配置中心是治理后台，不是问数工作台的一部分。
- 问数工作台只显示必要状态和跳转入口，不承载复杂配置。
- 首页先做健康总览，再进入具体配置。
- 每个配置对象遵循统一流程：列表、详情、测试/校验、启用/发布、审计。
- 旧功能先归类迁移，不一次性重写，避免破坏现有可用性。
- 项目级语义资产是智能问数质量核心，必须独立成区。

## 3. 信息架构

配置中心采用“作用域 + 治理对象”的结构。

```text
配置中心
  系统级
    总览
    项目管理
    大模型 Provider
    MCP 目录
    Runtime 集群
    身份与安全
    平台审计
    系统设置

  项目级
    项目总览
    数据源
    知识库状态
    大模型绑定
    MCP 绑定
    Runtime 策略
    项目权限
    评测与质量
```

## 4. 系统级配置

系统级面向平台管理员，影响所有项目。

### 4.1 系统总览

展示状态，不直接编辑复杂配置：

```text
服务健康：
  web、core-api、metadata-service、goose-manager、goose gateway、askone-mcp-server。

资源状态：
  数据库、向量库、Runtime 容器、队列、对象存储。

全局风险：
  最近错误、失败率、超时、未配置密钥、不可用模型。

项目概览：
  项目总数、活跃项目、异常项目、最近问数量。
```

### 4.2 项目管理

系统级只管项目生命周期和默认策略：

```text
项目列表
项目启停
项目默认语言
项目默认模型策略
项目默认 Runtime 配额
项目默认 MCP 策略
项目归档
```

不在这里编辑项目语义模型和指标口径。

### 4.3 大模型 Provider

系统级定义可用模型资源：

```text
Provider：
  OpenAI、Anthropic、Minimax、Ollama、OpenRouter、自定义兼容接口。

模型白名单：
  哪些模型允许被项目使用。

用途模板：
  SQL 生成、解释、图表、Embedding、分析助手。

成本与限流：
  全局限额、单项目默认限额、超限策略。

SecretRef：
  只保存引用，不在页面散落明文密钥。
```

项目级只选择和覆盖绑定，不重复定义 Provider。

### 4.4 MCP 目录

系统级定义 MCP 能力目录：

```text
系统 MCP：
  metadata、query、dashboard、knowledge、audit、config。

外部 MCP 模板：
  飞书、钉钉、Jira、GitHub、CRM、对象存储等。

Tool Schema：
  名称、描述、入参、出参、风险等级。

风险模板：
  只读、生成草稿、写外部系统、高风险操作。
```

项目级负责启用哪些 MCP、传入什么上下文、是否需要确认。

### 4.5 Runtime 集群

系统级负责运行资源：

```text
Runtime 镜像版本
全局 CPU / Memory / Pids 默认值
全局最大容器数
默认 idle 回收时间
Docker/K8s 调度方式
Artifact 根目录或对象存储
运行日志和异常
```

项目级只配置项目自身的配额和回收策略。

### 4.6 身份与安全

```text
登录方式
管理员账号
服务间 Token
API Token
密码策略
Cookie 安全
跨服务访问控制
```

### 4.7 平台审计

系统级能查看跨项目审计：

```text
登录
配置变更
项目启停
模型配置变更
MCP 变更
Runtime 操作
跨项目错误
```

## 5. 项目级配置

项目级面向项目管理员和数据管理员，是智能问数质量的主战场。

### 5.1 项目总览

展示当前项目是否准备好问数：

```text
数据源绑定状态
schema 同步状态
知识库状态
数据模型数量
SQL Pair 数量
业务指令数量
LLM 绑定状态
MCP 可用状态
Runtime 策略
最近问数成功率
最近失败样例
```

项目总览应该直接告诉用户下一步该修什么。

### 5.2 数据源

项目级数据源负责“这个项目用什么数据”：

```text
数据源绑定
连接测试
schema 同步
表/字段可见范围
采样设置
刷新策略
SecretRef 绑定
```

注意：连接密钥不进入会话上下文，不直接暴露给 AI Service 或 Runtime。

### 5.3 知识库状态

数据模型、SQL Pair 和业务指令都属于项目知识库。配置中心只展示状态、健康度和跳转入口，不作为主要编辑入口。

```text
数据模型数量
字段解释覆盖情况
关系配置情况
指标/计算字段情况
SQL Pair 数量
业务指令数量
最近更新时间
是否参与快速问数 / 分析助手上下文
```

主编辑位置：

```text
知识库 / 数据模型
知识库 / 问题与 SQL 样例
知识库 / 业务指令
后续可扩展：业务术语、常见问法、用户纠错
```

数据模型指业务语义层的数据模型，不是大模型。大模型统一称为“大模型”或 “LLM”。

### 5.4 问数知识

问数知识服务 SQL 生成和业务口径，但主编辑入口属于“知识库”，不属于配置中心。

```text
SQL Pair
业务指令
常见问法
用户纠错
已采纳 SQL
拒答规则
```

配置中心只展示治理状态和跳转入口：

```text
SQL Pair 数量
业务指令数量
最近更新时间
是否缺少问数知识
是否参与快速问数 / 分析助手上下文
跳转到知识库编辑页
```

主编辑位置：

```text
知识库 / 数据模型
知识库 / 问题与 SQL 样例
知识库 / 业务指令
后续可扩展：业务术语、常见问法、用户纠错
```

边界原则：

```text
配置中心管状态和治理。
知识库管内容生产。
```

### 5.5 大模型绑定

项目级不定义 Provider，只绑定系统级允许的模型策略：

```text
SQL 生成模型
解释模型
图表模型
Embedding 模型
分析助手模型
温度、Token 上限、超时
项目级预算和限流
```

### 5.6 MCP 绑定

项目级决定当前项目可用工具：

```text
启用哪些 MCP Server
启用哪些 Tool
Tool 上下文
写操作是否需要确认
工具调用限流
工具调用审计
```

系统 MCP 如 `askdata.query` 必须受项目权限和 SQL 安全策略约束。

### 5.7 Runtime Capability / Profile

Runtime 内的办公文档、图表、图片、浏览器渲染、Python 数据分析和机器学习能力按 Runtime Capability + Provider + Runtime Profile 管理，不按裸包管理。

治理模型详见：

```text
docs/GOOSE_INSPIRED_PLATFORM_GOVERNANCE.md
docs/RUNTIME_TOOL_GOVERNANCE.md
```

配置中心展示的是能力和 provider 版本，不直接把某个 tool id 或 Python 包展示成产品概念。

```text
能力：
  演示文稿生成、Excel 报表、Word 报告、Python 数据分析、机器学习原型、图表生成。

Provider：
  某个能力的具体实现，可以按项目灰度和回滚。

Runtime Profile：
  provider 所需镜像、Python/Node 包、系统依赖、字体和资源限制。
```

如果旧代码里仍有 `presentation.deck` 一类 tool id，它只能作为 adapter contract 或历史兼容标识；配置中心应展示“演示文稿生成能力”和可选 provider，而不是把该 id 作为用户侧产品名称。

### 5.8 Runtime 策略

```text
Runtime key：
  project_id + user_id

策略：
  idle 回收时间
  每项目最大 runtime 数
  每用户最大 runtime 数
  附件大小限制
  文件目录
  是否允许外部 MCP
```

### 5.9 项目权限

```text
项目成员
项目管理员
数据管理员
普通问数用户
字段权限
指标权限
行级过滤
MCP Tool 权限
```

第一版可以先做项目成员和角色，字段/指标/行级策略后续增强。

### 5.9 评测与质量

```text
测试问题集
期望 SQL
期望图表
期望口径
SQL 执行成功率
图表采纳率
用户反馈
失败样例
Skill / Playbook / LLM Profile 版本
```

项目级评测决定一个项目是否适合开放给业务用户。

## 6. 配置对象归属表

| 配置对象 | 归属 | 说明 |
|---|---|---|
| 服务健康 | 系统级 | 跨项目平台状态 |
| 项目列表 | 系统级 | 项目生命周期和默认策略 |
| LLM Provider | 系统级 | 定义可用资源 |
| LLM 用途绑定 | 项目级 | 项目选择用哪个模型策略 |
| MCP Server 模板 | 系统级 | 定义工具能力 |
| MCP Tool 启用 | 项目级 | 项目决定能用哪些工具 |
| Runtime 镜像/集群 | 系统级 | 运行资源池 |
| Runtime 配额/回收 | 项目级 | 项目级策略 |
| 数据源连接 | 项目级 | 当前没有租户层，先归项目 |
| SecretRef | 项目级为主 | 可后续抽到系统级 Secret 管理 |
| 数据模型 | 知识库编辑，配置中心看状态 | 项目语义知识资产，非大模型 |
| SQL Pair | 知识库编辑，配置中心看状态 | 项目问数知识 |
| 业务指令 | 知识库编辑，配置中心看状态 | 项目问数知识 |
| 审计 | 两级可见 | 系统看全局，项目看本项目 |
| 评测 | 项目级 | 项目质量门禁 |

## 7. 页面落地顺序

不要先做所有页面。先做能把“杂货间”变成“有秩序后台”的壳层。

### 现有代码盘点

当前已有配置能力分布如下：

```text
弹窗式配置中心：
  apps/web/src/components/settings/index.tsx

弹窗内数据源配置：
  apps/web/src/components/settings/DataSourceSettings.tsx

弹窗内项目配置：
  apps/web/src/components/settings/ProjectSettings.tsx

独立数据源页面：
  apps/web/src/pages/settings/datasources.tsx

平台初始化页面：
  apps/web/src/pages/settings/bootstrap.tsx

配置代理 API：
  apps/web/src/pages/api/config-center/*

项目列表/切换 API：
  apps/web/src/pages/api/projects/*

metadata-service 配置存储：
  apps/metadata-service/src/wren_metadata_service/*
```

现状判断：

```text
1. components/settings/index.tsx 已经是“配置中心雏形”，但所有对象混在一个菜单里。
2. 数据源在当前实现里基本等价于项目入口，一个数据源对应一个项目。
3. llm/default_generation 是系统级模型 Provider 雏形。
4. project/{projectId} 是项目级绑定雏形，包含 datasourceId / llmProfile。
5. project-mcps 是项目级 MCP 清单雏形，还不是完整 MCP Registry。
6. SQL Pair 和业务指令已有知识库主入口，配置中心只展示数量、健康状态和跳转。
7. user/default 和 permission/default 混合了系统级用户、项目授权和模型权限，需要拆归属。
8. bootstrap 仍使用 workspace 字段，但当前产品不把 workspace 作为独立租户层；第一版只把它视为初始化兼容字段。
```

因此第一步不是推翻重写，而是给现有配置对象归位。

### 现有功能归位

| 现有入口/对象 | 当前位置 | 新归属 | 第一版处理 |
|---|---|---|---|
| 数据源列表 | `settings/datasources`、`DataSourceSettings` | 项目级 / 数据源 | 保留功能，移动入口到项目级数据源 |
| 数据源连接编辑 | onboarding connection | 项目级 / 数据源 | 保留分步向导，配置中心跳转 |
| LLM 默认配置 | `config-center/llms` | 系统级 / 大模型 Provider | 保留为系统默认模型 |
| 项目 LLM 绑定 | `project-bindings` | 项目级 / 大模型绑定 | 保留，按当前项目过滤/编辑 |
| 项目 MCP 清单 | `project-mcps` | 项目级 / MCP 绑定 | 保留为只读清单，当前项目优先展示，后续扩展启停 |
| 数据模型 | `modeling` | 知识库主编辑，配置中心看状态 | 后续产品入口可归入知识库，当前先保留建模入口 |
| SQL Pair | `knowledge/question-sql-pairs` | 知识库主编辑，配置中心看状态 | 保留知识库入口，项目总览提供跳转 |
| 业务指令 | `knowledge/instructions` | 知识库主编辑，配置中心看状态 | 保留知识库入口，项目总览提供跳转 |
| 用户与成员 | `user/default` | 系统级为主，项目授权为项目级 | 第一版先放系统级用户，项目授权在项目权限展示 |
| 权限配置 | `permission/default` | 系统级默认策略 + 项目级权限 | 第一版拆成默认策略和项目权限说明 |
| 外观设置 | `ui/default` | 系统级 / 系统设置 | 保留 |
| 系统参数 | `system/default` | 系统级 / 系统设置 | 保留 |
| 项目语言/重置 | `ProjectSettings` | 项目级 / 项目设置 | 保留 |
| 初始化 | `settings/bootstrap` | 系统级 / 身份与安全 | 保留兼容，不引入租户层 |

### M1：配置中心壳层

交付：

```text
/settings
  /system/overview
  /system/projects
  /system/llms
  /system/mcps
  /system/runtime
  /projects/[projectId]/overview
  /projects/[projectId]/datasources
  /projects/[projectId]/semantics
  /projects/[projectId]/knowledge
  /projects/[projectId]/llms
  /projects/[projectId]/mcps
  /projects/[projectId]/runtime
  /projects/[projectId]/permissions
  /projects/[projectId]/quality
```

第一版可以很多页面是壳，但导航和归属必须正确。

第一版代码落点建议：

```text
优先复用：
  apps/web/src/components/settings/index.tsx

新增轻量组件：
  ConfigScopeTabs
  ConfigSectionNav
  SystemOverviewPanel
  ProjectOverviewPanel

先不新增复杂数据表：
  继续读取现有 /api/config-center/*
  继续读取 /api/projects
  继续读取 GraphQL settings
```

这样可以先把信息架构立起来，同时避免影响现有配置写入链路。

### M2：配置总览

先做两个总览：

```text
系统总览：
  服务健康、项目状态、全局 LLM、Runtime、最近错误。
  不放数据模型、SQL Pair、业务指令跳转。

项目总览：
  数据源、语义发布、知识数量、LLM 绑定、MCP 状态、问数质量。
  放数据模型、SQL Pair、业务指令跳转，但不在配置中心内编辑知识内容。
```

### M3：迁移旧功能

把现有功能挂到正确位置：

```text
settings/datasources -> 项目级数据源
settings/bootstrap -> 系统级身份/初始化
config-center/llms -> 系统级 LLM Provider + 项目级 LLM 绑定
config-center/project-mcps -> 项目级 MCP 绑定
digital-employees/runtime -> 系统级 Runtime + 项目级 Runtime 策略
knowledge/instructions -> 项目级问数知识
knowledge/question-sql-pairs -> 项目级问数知识
modeling -> 项目级语义资产
```

### M4：统一配置 API

配置 API 按作用域整理：

```text
/api/config-center/system/*
/api/config-center/projects/:projectId/*
```

旧 API 保留兼容，但新页面只调用新语义清楚的 API。

## 8. 当前最小可行开发计划

近期只做四件事：

```text
1. 新建配置中心壳层和两级作用域导航。
2. 做系统总览和项目总览。
3. 把现有页面入口归类迁进去。
4. 问数工作台只保留状态提示和跳转，不承载配置。
```

这样先把体系立住，再逐个把配置功能专业化。
