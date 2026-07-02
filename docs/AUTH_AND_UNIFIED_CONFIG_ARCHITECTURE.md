# 登录优先与统一配置中心架构设计

## 1. 目标状态

平台入口必须从“直接进入数据源配置”升级为“先登录，再按权限进入工作台或配置中心”。数据源、大模型、Embedding、Agent 工具、权限策略、UI 偏好、审计策略都应由统一配置中心管理，而不是散落在前端 onboarding、本地 project 表、环境变量和 AI Service 配置文件中。

目标：

- 所有用户先经过认证和租户上下文解析。
- 普通业务用户默认进入问数工作台。
- 管理员首次进入配置中心完成平台初始化。
- 数据源配置不再是 onboarding 第一屏，而是配置中心的 `datasource` 资源。
- project 只绑定 datasource 和 semantic manifest，不直接持有长期数据源密钥。
- 密钥、权限、审计、健康检查、配置发布形成闭环。

## 2. 核心原则

- 认证优先：没有 session 的请求只能访问登录页和公开健康检查。
- 配置中心优先：数据源、大模型、Agent 工具等平台配置统一从 metadata-service 读取。
- 最小暴露：Web 前端只拿到展示所需字段，密钥永远不返回浏览器。
- 权限下沉：Web 做 UI 权限，AI Service 做检索过滤，Core API 做最终执行拦截。
- Secret 引用化：业务配置保存 `secretRef`，真实密钥由 Secret Resolver 解密。
- 可审计：登录、配置变更、连接测试、查询执行、权限拒绝都写审计事件。
- 可迁移：legacy Web 的 project connectionInfo 保留兼容，但新链路不再依赖它作为唯一事实源。

## 3. 目标架构

```text
Browser
  -> Web / BFF
     - 登录页、Session Cookie、CSRF 防护
     - 用户上下文注入：workspaceId/userId/roles
     - 配置中心 UI
     - 问数工作台 UI

  -> Metadata Service
     - Auth/Identity 元数据
     - Workspace/User/Role/Permission
     - Unified Config：datasource/llm/embedder/agent_tool/ui/policy
     - SecretRef 元数据和审计

  -> AI Service
     - 从 metadata-service 读取 LLM/embedder/agent/policy 配置
     - 按 user/workspace/project 做 RAG 可见性过滤

  -> Core API
     - 从 metadata-service 解析 datasource/project/policy
     - 通过 Secret Resolver 获取连接密钥
     - 执行 SQL policy、权限、审计

  -> External Secret Backend
     - 本地开发：metadata-service 加密表
     - 生产：KMS/Vault/云 Secret Manager
```

## 4. 用户旅程

### 4.1 未登录用户

```text
访问任意页面 -> Web Middleware 检查 session -> 无 session -> /login
```

允许访问：

- `/login`
- `/api/auth/*`
- `/health`
- 静态资源

不允许访问：

- `/setup/*`
- `/home/*`
- `/modeling`
- `/settings/*`
- GraphQL 业务操作

### 4.2 首个管理员

```text
登录 -> 检查 platform/bootstrap 状态 -> 未初始化 -> /settings/bootstrap
```

Bootstrap 必填项：

- 默认 workspace。
- 至少一个 admin 用户。
- 默认 LLM 配置。
- 默认 Embedding 配置。
- 至少一个 datasource 或选择稍后配置。

### 4.3 管理员日常入口

```text
登录 -> /home 或 /settings，根据上次访问和角色决定
```

管理员可见：

- 问数工作台。
- 配置中心。
- 用户与权限。
- 审计与任务。

### 4.4 业务用户入口

```text
登录 -> 选择 workspace/project -> /home
```

业务用户不直接看到数据源连接表单，只看到有权限的：

- 主题域。
- 指标与维度。
- 看板。
- 问数输入框。
- 历史会话。

## 5. 前端路由重构

目标路由：

```text
/login
/logout

/home
/home/[projectId]
/dashboards
/knowledge
/modeling

/settings
/settings/bootstrap
/settings/datasources
/settings/datasources/[id]
/settings/llms
/settings/embedders
/settings/users
/settings/roles
/settings/policies
/settings/agent-tools
/settings/system

/audit
```

legacy onboarding 路由处理：

```text
/setup/connection      -> 重定向到 /settings/datasources/new
/setup/models          -> 保留为 /modeling/import 或 /settings/projects/[id]/models
/setup/relationships   -> 保留为 /modeling/relationships
```

`useCheckOnboarding` 应替换为 `useBootstrapAndAccessGuard`：

- 第一步检查 session。
- 第二步检查 platform bootstrap 状态。
- 第三步检查 workspace/project 选择。
- 第四步检查当前路由权限。

## 6. 统一配置命名空间

metadata-service 当前已有通用配置 API：

```text
PUT /v1/config/{namespace}/{key}
GET /v1/config/{namespace}/{key}
GET /v1/config/{namespace}
```

短期保留该 API，长期升级为 typed resource API。

推荐 namespace：

```text
platform
workspace
user
role
role_binding
datasource
project
semantic_model
llm
embedder
agent_tool
policy
ui
integration
secret_ref
audit
```

### 6.1 platform/bootstrap

```json
{
  "namespace": "platform",
  "key": "bootstrap",
  "value": {
    "initialized": true,
    "defaultWorkspaceId": "default",
    "defaultLocale": "zh-CN",
    "completedSteps": ["workspace", "admin", "llm", "embedder"],
    "updatedBy": "user_admin",
    "updatedAt": "2026-05-13T00:00:00Z"
  }
}
```

### 6.2 datasource/{id}

```json
{
  "namespace": "datasource",
  "key": "default_duckdb",
  "value": {
    "id": "default_duckdb",
    "workspaceId": "default",
    "type": "duckdb",
    "displayName": "默认 DuckDB",
    "status": "active",
    "connection": {
      "mode": "secretRef",
      "secretRef": "secret://datasource/default_duckdb"
    },
    "capabilities": {
      "readOnly": true,
      "preview": true,
      "metadata": true
    },
    "health": {
      "status": "unknown",
      "lastCheckedAt": null,
      "message": null
    },
    "createdBy": "user_admin",
    "updatedAt": "2026-05-13T00:00:00Z"
  }
}
```

### 6.3 llm/default_generation

```json
{
  "namespace": "llm",
  "key": "default_generation",
  "value": {
    "provider": "openai_compatible",
    "model": "MiniMax-M2.7-highspeed",
    "apiBase": "http://120.24.86.32:3000/v1",
    "secretRef": "secret://llm/default_generation",
    "timeoutSeconds": 120,
    "temperature": 0,
    "maxTokens": 4096,
    "usage": ["sql_generation", "answer", "chart"]
  }
}
```

### 6.4 ui/default

```json
{
  "namespace": "ui",
  "key": "default",
  "value": {
    "locale": "zh-CN",
    "theme": "light",
    "density": "compact",
    "landingPage": "/home",
    "showSqlByDefault": false
  }
}
```

## 7. Typed Resource API 设计

通用 `/v1/config` 可以继续作为底座，但配置中心页面不应长期直接拼 namespace/key。建议 metadata-service 增加 typed API。

认证：所有业务 API 必须校验 `Authorization` 或内部服务 token。

上下文请求头：

```text
X-Workspace-Id
X-User-Id
X-Request-Id
```

推荐 API：

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/v1/bootstrap/status` | 查询平台初始化状态 |
| `POST` | `/v1/bootstrap` | 首次初始化 |
| `GET` | `/v1/me` | 当前用户、角色、权限 |
| `GET` | `/v1/workspaces` | 工作空间列表 |
| `GET` | `/v1/datasources` | 数据源列表 |
| `POST` | `/v1/datasources` | 创建数据源 |
| `GET` | `/v1/datasources/{id}` | 数据源详情，隐藏密钥 |
| `PATCH` | `/v1/datasources/{id}` | 更新元数据或连接配置 |
| `POST` | `/v1/datasources/{id}/test` | 连接测试 |
| `POST` | `/v1/datasources/{id}/rotate-secret` | 轮换密钥 |
| `GET` | `/v1/llms` | LLM 配置列表 |
| `POST` | `/v1/llms` | 创建 LLM 配置 |
| `POST` | `/v1/llms/{id}/test` | LLM 连通性测试 |
| `GET` | `/v1/policies` | 权限策略列表 |
| `POST` | `/v1/policies/evaluate` | 权限模拟评估 |
```

## 8. 数据模型

生产表结构建议从 `platform_config` 演进为强类型表。通用表仍可保留用于低频系统配置。

```text
workspace
  id, name, status, created_at, updated_at

user_account
  id, email, display_name, password_hash, status, last_login_at, created_at

identity_provider
  id, type, config_json, enabled

role
  id, workspace_id, name, description

role_binding
  id, workspace_id, user_id, role_id

permission_policy
  id, workspace_id, name, effect, resource_type, resource_id, actions, conditions_json

datasource
  id, workspace_id, type, display_name, status, secret_ref, capabilities_json, health_json

secret_ref
  id, workspace_id, ref, backend, encrypted_payload, version, rotated_at

project
  id, workspace_id, datasource_id, name, active_manifest_version, status

semantic_manifest
  id, project_id, version, manifest_json, created_by, created_at

llm_config
  id, workspace_id, provider, model, api_base, secret_ref, usage_json, enabled

embedder_config
  id, workspace_id, provider, model, dimension, api_base, secret_ref, enabled

agent_tool
  id, workspace_id, name, type, config_json, policy_id, enabled

audit_event
  id, workspace_id, user_id, action, resource_type, resource_id, status, metadata_json, created_at
```

## 9. Secret 治理

数据源密码、API Key、私钥不进入普通配置 value。

存储规则：

- `platform_config` 或 typed resource 只保存 `secretRef`。
- metadata-service 提供 Secret Resolver。
- Web 只能写入 secret，不能读取 secret 明文。
- Core API 和 AI Service 通过内部服务 token 按需解析 secret。
- 所有 secret 读取都写审计。

本地开发：

```text
secret_ref.encrypted_payload 使用 metadata-service 主密钥加密
```

生产：

```text
secret_ref.ref -> Vault / KMS / 云 Secret Manager
```

## 10. 登录与 Session

第一阶段建议使用 Web BFF 内置账号密码登录，后续接 OIDC。

最小安全要求：

- 密码使用 `argon2id` 或 `bcrypt` 哈希。
- 登录成功写 HttpOnly、Secure、SameSite=Lax Cookie。
- Session 存储在 metadata-service 或 Web DB，支持失效和轮换。
- 管理类 mutation 加 CSRF 防护。
- 登录失败限流和审计。

后续 OIDC：

```text
企业微信 / 飞书 / Authing / Keycloak / Azure AD
```

Session 内容：

```json
{
  "userId": "user_admin",
  "workspaceId": "default",
  "roles": ["admin"],
  "expiresAt": "2026-05-13T08:00:00Z"
}
```

## 11. 权限模型

角色只是权限模板，最终判断必须基于 policy。

资源类型：

```text
workspace
```

动作：

```text
read
```

策略示例：

```json
{
  "effect": "allow",
  "resourceType": "datasource",
  "resourceId": "default_duckdb",
  "actions": ["read", "query"],
  "conditions": {
    "workspaceId": "default",
    "rolesAny": ["admin", "data_admin"]
  }
}
```

## 12. 服务间调用约定

Web -> Metadata Service：

- 用户请求使用 session 派生的 user/workspace 上下文。
- 管理 API 要求 `system_config:update` 等权限。

AI Service -> Metadata Service：

- 使用内部服务 token。
- 只读取 LLM/embedder/policy/project context。
- 不持久化 datasource secret。

Core API -> Metadata Service：

- 使用内部服务 token。
- 读取 datasource/project/policy/secret。
- 执行前后写 audit。

## 13. 启动判定逻辑

Web Middleware：

```text
if publicPath:
  allow
else if no session:
  redirect /login
else:
  allow
```

Web App Guard：

```text
GET /v1/bootstrap/status
if !initialized and user is first admin candidate:
  redirect /settings/bootstrap
else if !initialized:
  show waiting/admin required page
else if no workspace:
  redirect /workspaces/select
else if route forbidden:
  show 403
else:
  render page
```

不再使用“没有 project 就进入数据源配置”作为全局入口判断。

## 14. 配置发布流程

配置中心所有重要配置都应有 draft -> validate -> publish 流程。

```text
编辑草稿 -> 静态校验 -> 连通性测试 -> 权限模拟 -> 发布 -> 写审计 -> 通知服务刷新缓存
```

缓存刷新：

- 简单版：服务按 TTL 拉取。
- 进阶版：metadata-service 发布 config version，服务发现版本变化后刷新。
- 完整版：事件总线通知。

## 15. 与现有系统的迁移路径

### P0：先把入口和事实源改正确

- 新增登录页和 session guard。
- 新增 `/settings/bootstrap` 和 `/settings/datasources` 壳层。
- metadata-service 增加 bootstrap status、typed datasource/llm 读写 API。
- `/setup/connection` 改为管理员入口的兼容重定向。
- Web onboarding 不再作为平台第一入口。

### P1：数据源统一配置落地

- 新增 datasource typed table。
- Web `saveDataSource` 同步写 datasource resource。
- Project 改为绑定 `datasourceId`。
- Core API 从 metadata-service 解析 datasource 和 secret。
- 保留 legacy project connectionInfo 只作回滚兼容。

### P2：权限和审计闭环

- 增加 user/role/policy 表。
- Web GraphQL resolver 加权限校验。
- AI Service RAG 检索带 user/workspace filter。
- Core API 查询执行前强制 evaluate policy。
- 审计覆盖登录、配置、查询、拒绝、secret 读取。

### P3：生产级配置治理

- Secret Backend 接 Vault/KMS。
- 配置版本、发布、回滚。
- 连接池、超时、查询取消。
- 多 workspace 数据隔离。
- OIDC/SSO。

## 16. 验收标准

P0 验收：

- 未登录访问 `/home` 会跳 `/login`。
- 登录后若平台未初始化，只能进入 `/settings/bootstrap`。
- 初始化后业务用户进入 `/home`，不会看到数据源配置第一步。
- 管理员能在 `/settings/datasources` 创建/测试数据源配置。
- datasource 配置写入 metadata-service，Web 本地 project 不再是唯一事实源。

当前仓库已落地的 P0 基座：

- `apps/web/src/middleware.ts`：未登录用户跳转 `/login`。
- `apps/web/src/pages/login.tsx`：本地 bootstrap 登录页。
- `apps/web/src/pages/settings/bootstrap.tsx`：平台初始化页。
- `apps/web/src/pages/settings/datasources.tsx`：统一配置中心数据源列表壳层。
- `apps/metadata-service`：新增 `/v1/bootstrap/status`、`/v1/bootstrap`、`/v1/datasources`、`/v1/llms`。
- `/setup` 和 `/setup/connection`：改为进入数据源配置中心。

P1 验收：

- 新 project 只保存 `datasourceId`，不保存长期明文密钥。
- Core API 可以仅凭 `projectId + userId` 解析 manifest、datasource、policy 并执行 dry-plan。
- 密钥不会返回浏览器和 AI Service。
- 数据源连接测试有审计记录。

P2 验收：

- 非授权用户看不到 datasource/model/column。
- 即使绕过前端直接调用 Core API，也会被 policy 拒绝。
- 审计能追踪一次问数从用户、project、datasource 到 SQL 执行结果。

## 17. 当前仓库需要调整的关键点

- `apps/web/src/hooks/useCheckOnboarding.tsx`：替换为登录、bootstrap、权限三段式 guard。
- `apps/web/src/pages/setup/connection.tsx`：不再作为默认入口，改为配置中心数据源创建页或兼容跳转。
- `apps/web/src/apollo/server/resolvers/projectResolver.ts`：`saveDataSource` 要同步 metadata-service datasource resource，后续改为绑定 datasourceId。
- `apps/metadata-service`：从通用 config API 演进 typed API 和强类型表。
- `apps/core-api`：查询执行前通过 metadata-service 解析 datasource/secret/policy。
- `deploy/docker/config.example.yaml`：AI/LLM 配置最终由 metadata-service 管理，文件只保留 bootstrap fallback。
