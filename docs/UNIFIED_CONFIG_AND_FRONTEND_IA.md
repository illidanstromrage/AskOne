# 统一配置中心与前端信息架构设计

> 更新：登录优先、统一配置中心、权限、Secret 与迁移的完整目标架构以 `docs/AUTH_AND_UNIFIED_CONFIG_ARCHITECTURE.md` 为准。本文保留为前端信息架构和配置中心页面设计补充。

## 1. 设计目标

平台需要从“项目内配置”升级为“统一配置中心”。用户不应该在不同页面分别配置数据源、大模型、权限、语义模型、提示词和界面语言。

目标：

- 所有平台级配置集中在一个“配置中心”。
- 业务用户默认进入“问数工作台”，不被技术配置干扰。
- 管理员和数据管理员拥有完整配置入口。
- Agent 工作台、语义建模、看板、审计使用同一套元数据。

## 2. 推荐前端布局

参考优秀 BI/Agent 产品的信息架构，采用三层布局：

```text
顶部栏：workspace / project switcher、全局搜索、用户菜单
左侧栏：核心业务导航
主区域：当前任务工作区
右侧抽屉：上下文/配置/详情，仅在需要时展开
```

左侧导航建议：

```text
问数工作台
业务主题域
指标与模型
看板与报告
知识库
配置中心
审计与任务
```

配置中心二级导航：

```text
数据源
语义模型
用户与权限
大模型配置
Agent 工具
系统设置
集成与 API
```

## 3. 面向用户的默认体验

普通业务用户默认只看到：

- 问数工作台。
- 已授权主题域。
- 已授权看板。
- 收藏问题和历史对话。

不默认展示：

- 数据源连接串。
- 原始表管理。
- 模型编辑器。
- 大模型 Provider 配置。
- 系统密钥。

问数结果应默认展示：

- 结论。
- 图表。
- 数据来源。
- 指标口径。
- 更新时间。
- 可展开 SQL。

## 4. 统一配置中心模型

`metadata-service` 已新增通用配置 API：

```text
PUT /v1/config/{namespace}/{key}
GET /v1/config/{namespace}/{key}
GET /v1/config/{namespace}
```

推荐 namespace：

```text
datasource
llm
user
role
policy
agent_tool
ui
integration
audit
```

示例：数据源配置

```json
{
  "namespace": "datasource",
  "key": "prod_pg",
  "value": {
    "type": "postgres",
    "displayName": "生产 PostgreSQL",
    "workspaceId": "default",
    "secretRef": "secret://datasource/prod_pg",
    "status": "active"
  }
}
```

示例：大模型配置

```json
{
  "namespace": "llm",
  "key": "default_generation",
  "value": {
    "provider": "openai",
    "model": "gpt-4.1-mini",
    "secretRef": "secret://llm/openai_default",
    "temperature": 0,
    "maxTokens": 4096
  }
}
```

示例：UI 配置

```json
{
  "namespace": "ui",
  "key": "default",
  "value": {
    "locale": "zh-CN",
    "density": "compact",
    "showSqlByDefault": false,
    "theme": "light"
  }
}
```

## 5. 配置中心页面建议

配置中心首页不要直接展示表单，应展示配置健康状态：

```text
数据源：3 个，2 个健康，1 个异常
大模型：2 个，默认 gpt-4.1-mini
用户：12 个，3 个管理员
权限策略：5 条启用
Agent 工具：8 个启用
```

每类配置页面都遵循：

```text
列表 -> 详情 -> 测试/校验 -> 发布
```

数据源页面：

- 连接健康。
- 最近查询量。
- 绑定项目数。
- 连接信息编辑。
- 权限绑定。
- Secret 轮换。

大模型页面：

- Provider。
- 模型。
- API Key SecretRef。
- 默认用途：生成 SQL、解释、图表、Embedding。
- 连通性测试。
- Token 成本统计。

用户与权限页面：

- 用户。
- 角色。
- 角色绑定。
- 数据源权限。
- 模型/字段/指标权限。

## 6. 前端视觉和交互方向

建议采用更集约化布局：

- 更窄的 Sidebar。
- 主操作按钮固定在页面右上。
- 表格默认 compact density。
- 详情使用右侧 Drawer，不频繁跳页。
- 配置流程使用 Stepper，但每步只展示必要字段。
- 空状态提供明确下一步动作。

Shadcn UI 适合新页面：

- 问数工作台。
- Agent 工具调用流。
- 配置中心。
- 权限策略编辑器。

AntD 暂时保留：

- 复杂 Table。
- 复杂 Form。
- DatePicker。
- 老建模页面。

## 7. 下一步实现建议

先做配置中心壳层，不急着重写全部配置：

```text
/settings
  /datasources
  /llms
  /users
  /policies
  /agent-tools
  /system
```

第一版页面可以直接调用 metadata-service 的 `/v1/config/*` API。

后续再把 legacy project connectionInfo 迁移到 datasource namespace。
