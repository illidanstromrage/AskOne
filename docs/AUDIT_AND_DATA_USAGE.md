# 审计与数据调用追踪设计

## 1. 目标

审计系统需要回答：

- 谁在什么时间调用了什么数据。
- 调用了哪个项目、数据源、模型或 API。
- 查询是否成功、返回多少行、耗时多少。
- 配置是否被修改，如数据源、大模型、权限策略。
- 后续发生问题时能追踪到 request/project/user。

## 2. 当前已落地

metadata-service 已提供审计 API：

```text
POST /v1/audit/events
GET  /v1/audit/events?project_id=&event_type=&limit=
```

PostgreSQL 表：

```text
audit_event
  id
  event_type
  actor_id
  workspace_id
  project_id
  datasource_id
  request_id
  status
  action
  resource_type
  resource_id
  metadata
  created_at
```

索引：

```text
project_id + created_at
event_type + created_at
```

core-api 已对数据调用写审计：

- `dry_plan`
- `dry_run`
- `query`
- `raw_query`

审计 metadata 当前包含：

- `dataSource`
- `limit`
- `sqlHash`
- `rowCount`

不会记录原始 SQL，避免敏感信息进入审计表。

## 3. 审计事件类型建议

```text
data_query          数据查询、dry-run、dry-plan
config_change       配置变更，如数据源/大模型/UI 配置
permission_change   权限策略变化
login               用户登录
api_call            外部 API 调用
agent_run           Agent 任务执行
tool_call           Agent 工具调用
model_deploy        语义模型发布
secret_rotate       密钥轮换
```

## 4. 数据调用审计字段建议

```json
{
  "eventType": "data_query",
  "action": "query",
  "status": "success",
  "projectId": "1",
  "actorId": "user_123",
  "workspaceId": "workspace_1",
  "datasourceId": "prod_pg",
  "requestId": "req_abc",
  "resourceType": "query",
  "metadata": {
    "dataSource": "postgres",
    "sqlHash": "sha256...",
    "limit": 500,
    "rowCount": 12,
    "latencyMs": 320
  }
}
```

## 5. 查询审计

```bash
curl -H "Authorization: Bearer local-dev-metadata-token" \
  "http://localhost:8090/v1/audit/events?project_id=1&event_type=data_query&limit=20"
```

## 6. 后续完善

- core-api 写入 `latencyMs`。
- web/API 层透传 `X-User-Id`、`X-Workspace-Id`、`X-Request-Id`。
- AI Service 记录 LLM 调用审计：provider、model、token、cost、latency。
- Agent Service 记录 tool call timeline。
- 审计页面支持过滤、导出、异常高亮。
- 配置变更必须记录 before/after diff，但敏感字段脱敏。
