# Docker 测试说明

## 1. 启动

```bash
cd deploy/docker
cp .env.example .env
docker compose up --build
```

`.env` 至少需要配置可用的 LLM key，例如：

```env
OPENAI_API_KEY=你的 key
GENERATION_MODEL=gpt-4.1-mini
```

访问：

```text
Web: http://localhost:3000
AI Service: http://localhost:5555/health
Core API: http://localhost:8000/health
Metadata Service: http://localhost:8090/health
Qdrant: http://localhost:6333
PostgreSQL: localhost:5432
```

一键生产就绪检查：

```bash
cd ../..
WEB_BASE_URL=http://127.0.0.1:3000 \
PG_URL=postgres://wren:wren@127.0.0.1:5432/wren \
INTERNAL_MCP_TOKEN=local-dev-mcp-token \
scripts/production-readiness-check.sh
```

该脚本会检查 `docker compose ps`、核心服务 `/health`，创建临时 Goose Runtime 并确认 healthy/回收，运行 `apps/web` 的 `yarn smoke:goose-contract` 校验 Goose ACP/MCP 合同，再运行 `yarn smoke:ask` 与 `yarn smoke:permissions`，覆盖登录、配置中心、MCP、Ask、Ask+、执行追踪和非管理员权限边界。

如果本机已有桌面版 Goose 占用 `3100`，需要让 `GOOSE_ACP_SMOKE_URL` 指向 AskOne 平台 runtime，例如 `GOOSE_ACP_SMOKE_URL=http://127.0.0.1:3110 scripts/production-readiness-check.sh`。桌面版 `Goose.app` 的 `/health` 可能可用，但不能作为 AskOne 的升级合同验收目标。

2026-05-29 已用重建后的 Web/Goose Manager 镜像跑通该检查。Web 镜像构建已移除未使用的 `duckdb` / `duckdb-async` Node 依赖，并为 Yarn/node-gyp 增加 Docker BuildKit 缓存；首次构建仍会编译 `better-sqlite3`，后续复用缓存会更快。

2026-05-29 也已用清理后的 `goose/` 源码重建 `wren-askdata-goose:latest`。构建上下文从上游完整源码的大体积目录缩小到约 17MB 的 runtime 必需源码，Compose 中 `goose` 服务已切换到新镜像，并通过健康检查和临时 Runtime 创建/回收验收。

## 2. 服务链路

```text
postgres -> metadata-service -> core-api -> web
web -> goose-manager / goose-runtime
web -> askone-mcp-server
```

Compose 已配置 healthcheck，Web 会等待 core-api、metadata-service、postgres、Goose 和 AskOne MCP 相关服务健康后启动。

## 3. Metadata Service 测试

```bash
curl -H "Authorization: Bearer local-dev-metadata-token" \
  http://localhost:8090/v1/config/ui/default
```

写入统一配置：

```bash
curl -X PUT \
  -H "Authorization: Bearer local-dev-metadata-token" \
  -H "Content-Type: application/json" \
  http://localhost:8090/v1/config/ui/default \
  -d '{"namespace":"ui","key":"default","value":{"locale":"zh-CN","density":"compact"}}'
```

## 4. Core API Policy 测试

禁止非 SELECT：

```bash
curl -X POST http://localhost:8000/v1/query/dry-plan \
  -H "Content-Type: application/json" \
  -d '{"projectId":"1","dataSource":"duckdb","manifest":{},"connectionInfo":{},"sql":"DROP TABLE users","limit":1}'
```

应该返回 policy violation。

## 5. 审计测试

查询审计事件：

```bash
curl -H "Authorization: Bearer local-dev-metadata-token" \
  "http://localhost:8090/v1/audit/events?event_type=data_query&limit=20"
```

手动写入审计事件：

```bash
curl -X POST \
  -H "Authorization: Bearer local-dev-metadata-token" \
  -H "Content-Type: application/json" \
  http://localhost:8090/v1/audit/events \
  -d '{"eventType":"api_call","action":"manual_test","status":"success","metadata":{"source":"curl"}}'
```

## 6. 主要限制

- core-api 构建会编译 Rust/PyO3，首次构建较慢。
- Web 构建依赖 Yarn 4 和 node-modules linker。
- 当前数据源 connectionInfo 仍未完成加密 Secret 管理。
- metadata-service 已持久化 project context 和 platform config，但 workspace/user/role/datasource 独立表还未拆分。
- 更完整的可用系统说明见 `docs/SYSTEM_RUNBOOK.md`。
