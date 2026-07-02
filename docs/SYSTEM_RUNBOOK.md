# Wren AskData Platform 可用系统说明

这份文档面向当前仓库的“能启动、能联通、能继续验证真实问数和分析助手”的本地系统。

## 1. 当前系统架构

```text
用户浏览器
  -> web:3000
     - Next.js 前端
     - Apollo GraphQL BFF
     - 项目、数据源、建模、Ask、Dashboard 管理
     - 元数据存储到 postgres
     - 同步项目上下文到 metadata-service
     - SQL 预览/执行调用 core-api
     - 普通 Ask Lite 通过常驻 ask 服务编排
     - Ask+ 通过 Goose manager/project runtime 编排

  -> core-api:8000
     - Wren Core HTTP Adapter
     - dry-plan / dry-run / preview / execute
     - legacy /v1/mdl/* 兼容接口
     - legacy DuckDB raw query 兼容接口
     - 按 projectId 从 metadata-service 解析 manifest/dataSource

  -> metadata-service:8090
     - 项目上下文：projectId -> manifest/dataSource/connectionInfo
     - 平台配置中心雏形
     - 查询审计事件

  -> ask:3100
     - 普通 Ask Lite 常驻 Goose ACP 服务
     - 只开放 metadata / business_terms / sql_examples / query
     - 不启用附件、Python、PPT、Word、图片、shell 和产物工具

  -> goose-manager:3200
     - Ask+ Runtime 容器创建、列表、健康检查和回收

  -> goose-runtime:3100
     - 原生 goose serve
     - AskOne skills
     - Ask+ ACP 会话与工具调用

  -> askone-mcp-server:3300
     - AskOne MCP 工具
     - 查询、元数据、知识和产物工具

  -> postgres:5432
     - web 元数据库
     - metadata-service 持久化库

  -> qdrant:6333
     - 向量能力预留
```

依赖方向固定为：

```text
web -> core-api
web -> metadata-service
web -> ask
web -> goose-manager / goose-runtime
ask -> askone-mcp-server
goose-runtime -> askone-mcp-server
askone-mcp-server -> core-api / metadata-service
core-api -> metadata-service
core-api -> packages/wren-core -> business data source
```

不再保留旧 AI Service SQL/RAG 主链路。

## 2. 已打通的关键链路

### 2.1 建模部署链路

```text
web deploy manifest
  -> metadata-service PUT /v1/projects/{projectId}/context
```

结果：Core API、AskOne MCP 和 Goose 问数链路都能通过 `project_id/projectId` 找到对应语义上下文。

### 2.2 问数生成链路

```text
web Ask
  -> ask 常驻服务 Goose ACP Lite session
  -> AskOne MCP metadata / business_terms / sql_examples / query
  -> core-api preview/query
  -> web 返回候选 SQL
```

结果：普通 Ask 前端保留，后端不再依赖旧 AI Service。

### 2.3 SQL 执行/预览链路

```text
web preview/run SQL
  -> core-api /v1/mdl/preview 或 /v1/query/preview
  -> WrenEngine dry_plan/query
  -> data source
  -> columns + data
```

结果：Web 的旧 `WrenEngineAdaptor` 可以继续使用 legacy path，但后端已经切到最新 Core API。

### 2.4 DuckDB metadata 链路

```text
web listTables/queryDuckdb
  -> core-api /v1/data-source/duckdb/query
  -> connector raw query
  -> columns + data
```

结果：`INFORMATION_SCHEMA` 这类 metadata 查询不再走 MDL dry-plan，避免 onboarding/list tables 被语义规划阻断。

## 3. 本地启动

准备 `.env`：

```bash
cd deploy/docker
cp .env.example .env
```

至少填写：

```env
OPENAI_API_KEY=你的 key
GENERATION_MODEL=gpt-4.1-mini
```

启动：

```bash
docker compose up --build
```

访问：

```text
Web: http://localhost:3000
Ask Lite service: http://localhost:3110/health
Core API: http://localhost:8000/health
Metadata Service: http://localhost:8090/health
Qdrant: http://localhost:6333
PostgreSQL: localhost:5432
```

本地默认登录账号：

```text
Username: admin
Password: admin123456
```

首次登录后会进入平台初始化；初始化完成后，数据源不再作为默认第一步，而是在配置中心 `/settings/datasources` 管理。

停止：

```bash
docker compose down
```

清空本地数据重新来：

```bash
docker compose down -v
```

## 4. 最小验收

### 4.1 服务健康

```bash
curl http://localhost:8000/health
curl http://localhost:8090/health
curl http://localhost:5555/health
```

### 4.2 Metadata Service 写入项目上下文

```bash
curl -X PUT \
  -H "Authorization: Bearer local-dev-metadata-token" \
  -H "Content-Type: application/json" \
  http://localhost:8090/v1/projects/1/context \
  -d '{"projectId":"1","manifest":{"catalog":"wren","schema":"public","models":[]},"dataSource":"duckdb"}'
```

读取：

```bash
curl -H "Authorization: Bearer local-dev-metadata-token" \
  http://localhost:8090/v1/projects/1/context
```

### 4.3 Core API SQL Policy

非 SELECT 应被拒绝：

```bash
curl -X POST http://localhost:8000/v1/query/dry-plan \
  -H "Content-Type: application/json" \
  -d '{"projectId":"1","dataSource":"duckdb","manifest":{},"connectionInfo":{},"sql":"DROP TABLE users","limit":1}'
```

### 4.4 审计事件

```bash
curl -H "Authorization: Bearer local-dev-metadata-token" \
  "http://localhost:8090/v1/audit/events?event_type=data_query&limit=20"
```

## 5. 当前能用范围

当前版本适合做这些事：

- 启动完整本地 Compose 系统。
- 使用 legacy Web UI 做项目、建模、Ask、SQL Pair、Instruction、Dashboard 的整合验证。
- 验证 Web -> AI Service -> Core API 的解耦链路。
- 验证 Core API 包装最新 Wren Core 的 dry-plan/dry-run/preview。
- 验证 metadata-service 作为项目上下文和审计边界。
- 验证 Ask+ 通过 Goose Manager 创建临时 Runtime、调用 AskOne MCP 并回收容器。

当前还不承诺这些能力已经生产可用：

- legacy Manifest 到 main-2 MDL Schema 的完整转换矩阵。
- 所有数据源连接器的端到端验证。
- 数据源密钥的 KMS/Secret Manager 管理。
- 连接池、查询取消、超时隔离、行列级权限。
- 多 workspace/user/role 的完整权限模型。
- 生产级 Runtime 隔离、资源配额、Secret 管理、Kubernetes 化和完整 Workflow。

## 6. 下一步优先级

1. 用一个真实 DuckDB/Postgres 示例项目跑通 onboarding、deploy、ask、preview、dashboard 和 Ask+ 推送看板。
2. 为 metadata-service 增加 datasource secret resolver，避免 connectionInfo 在服务间明文扩散。
3. 建立 legacy Manifest -> main-2 MDL 的转换测试集。
4. 给 core-api 增加连接缓存、查询超时和只读 datasource policy。
5. 将 `packages/wren-langchain` 保持为后续独立 Agent Runtime 的 SDK，不塞回 AI Service 主流程。
