# 用户权限、数据源统一配置与前端汉化设计

> 更新：登录优先、统一配置中心、权限、Secret 与迁移的完整目标架构以 `docs/AUTH_AND_UNIFIED_CONFIG_ARCHITECTURE.md` 为准。本文保留为安全、权限和 i18n 方向补充。

## 1. 用户使用视角

目标用户分层：

- 平台管理员：管理 workspace、用户、角色、数据源、审计策略。
- 数据管理员：维护数据源连接、数据模型、指标定义、权限策略。
- 业务用户：自然语言问数、查看图表、订阅报告。
- 开发者/API 用户：通过 OpenAPI/Agent Tool 集成问数能力。

核心使用流程：

```text
创建 workspace -> 配置数据源 -> 生成/维护 MDL -> 配置权限 -> 发布语义模型 -> 用户问数 -> 审计与反馈优化
```

产品上要避免让业务用户直接感知表结构复杂性，默认暴露“主题域、指标、维度、业务术语”。

## 2. 表和数据模型权限

权限需要分三层：

### 2.1 数据源层权限

- 谁可以使用某个 datasource。
- 谁可以编辑连接信息。
- 谁可以执行查询。
- 哪些 workspace/project 可以绑定该 datasource。

### 2.2 语义模型层权限

- Model 可见性：用户能否看到某个 model。
- Column 可见性：用户能否看到某个 column。
- Metric 可见性：用户能否使用某个 metric。
- Relationship/View 可见性：用户能否基于这些语义对象问数。

### 2.3 数据行列级权限

- 行级过滤：如 `region in user.allowed_regions`。
- 列级脱敏：如手机号、邮箱、身份证、客户名。
- 聚合限制：如低于 k 匿名阈值不允许返回明细。

## 3. 权限执行点

推荐执行点：

```text
web: 做页面和操作权限
Ask/Ask+ Goose ACP 链路: 做 prompt/MCP/Skill 级语义可见性过滤
metadata-service: 做权限策略存储和解析
core-api: 做最终强制执行
data source: 使用只读账号和数据库原生权限兜底
```

关键原则：

- LLM 看到什么不等于用户能查什么。
- 最终权限必须在 `core-api` 执行。
- 不允许只靠 prompt 约束权限。
- AI Service 检索 schema 时也必须带 user/workspace/project filter。

## 4. metadata-service 权限模型

当前 `ProjectContext` 已预留：

```json
{
  "permissions": {},
  "locale": "zh-CN"
}
```

建议演进结构：

```json
{
  "permissions": {
    "models": {
      "orders": {
        "visible": true,
        "columns": {
          "order_id": { "visible": true },
          "customer_phone": { "visible": true, "mask": "phone" }
        },
        "rowFilters": [
          "region in ${user.allowed_regions}"
        ]
      }
    },
    "metrics": {
      "gmv": { "visible": true }
    }
  }
}
```

后续应抽出独立表：

- `workspace`
- `user`
- `role`
- `role_binding`
- `datasource`
- `project_context`
- `semantic_policy`
- `audit_log`

## 5. 数据源统一配置

目前 legacy Web 保存的是 project 级 connectionInfo。面向平台化建议拆成 datasource 级资源：

```text
datasource:
  id
  workspace_id
  type
  display_name
  connection_info_encrypted
  owner
  status
  created_at
  updated_at

project:
  id
  workspace_id
  datasource_id
  manifest_version
```

收益：

- 多项目复用一个数据源。
- 连接信息集中加密和轮换。
- 权限和审计统一。
- 连接测试、健康检查、版本探测统一。

## 6. Core API 执行策略

`core-api` 在执行前必须做：

- 加载 project context。
- 加载用户上下文。
- 对 SQL 做只读校验。
- 应用 semantic policy。
- 生成 planned SQL。
- 对 planned SQL 再做安全检查。
- 执行并记录 audit log。

推荐请求头：

```text
X-Workspace-Id
X-Project-Id
X-User-Id
X-Request-Id
```

## 7. 前端汉化

当前 Wren UI 已支持项目语言配置，但前端界面本身不是完整 i18n 架构。

建议：

- 使用 `next-intl` 或 `next-i18next` 建立 UI 文案 i18n。
- 默认语言 `zh-CN`。
- 保留英文 `en-US`。
- 项目级 `locale` 存入 metadata-service。
- LLM 回答语言和 UI 语言分开配置。

目录建议：

```text
apps/web/src/i18n/messages/zh-CN.json
apps/web/src/i18n/messages/en-US.json
apps/web/src/i18n/index.ts
```

迁移策略：

- 新页面先 i18n。
- Agent 工作台全中文优先。
- legacy 页面按模块逐步抽文案。
- 不一次性全量替换硬编码文案。

## 8. 面向业务用户的体验优化

- 首页不要直接展示技术表，展示“业务主题域”。
- 问数输入框提供问题示例、指标快捷入口、时间范围选择。
- SQL 默认折叠，高级用户可展开。
- 查询失败要给业务解释，而不是只显示数据库错误。
- 图表结果支持一键保存为看板。
- 所有回答必须显示数据来源、口径、更新时间。

## 9. 下一步落地建议

P0：

- metadata-service PostgreSQL 持久化。
- datasource 表和 project_context 表拆分。
- connectionInfo 加密存储。
- core-api 强制只读 SQL policy。
- 前端新增中文 Agent 工作台雏形。

P1：

- RBAC：workspace/project/datasource/model 级别。
- schema retrieval 根据权限过滤。
- audit log。
- UI i18n 框架。

P2：

- 行列级权限。
- 脱敏策略。
- 数据目录/Catalog 集成。
- 多租户计费/配额。
