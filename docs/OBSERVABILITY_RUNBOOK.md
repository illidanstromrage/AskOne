# 观测与日志排障手册

更新时间：2026-06-11

本文用于本地、单机生产和双机生产环境排查 Ask / Ask+ / Goose / 附件解析链路。

## 1. 核心字段

所有新链路应优先围绕这些字段检索：

- `correlationId`：一条用户请求或后台链路的主关联 ID。
- `requestId`：单个 HTTP 请求 ID。没有上游传入时会自动生成 `req_*`。
- `projectId`：项目。
- `sessionId` / `gooseSessionId`：Ask+ 会话和 Goose 原生会话。
- `runtimeKey`：项目级或会话级 Goose runtime。
- `executionId` / `messageId`：Ask / Ask+ 执行记录。
- `artifactId`：附件或产物。
- `durationMs`、`statusCode`、`errorCode`、`errorMessage`：定位慢请求和失败。

敏感字段如 `authorization`、token、secret、password、cookie 必须脱敏。

## 2. 健康检查

本地或单机环境：

```bash
curl -fsS http://127.0.0.1:3000/api/bootstrap/status
curl -fsS http://127.0.0.1:3100/health
curl -fsS http://127.0.0.1:3200/health
curl -fsS http://127.0.0.1:3300/health
curl -fsS http://127.0.0.1:3400/health
```

双机环境平台节点应检查运行时节点：

```bash
curl -fsS http://<runtime-node-ip>:3200/health
```

`goose-manager /health` 会返回 runtime 镜像、网络、native Goose 状态、资源限制和安全基线。`docling-parser` 当前是停用预留服务，默认不构建、不启动，也不纳入健康检查。

## 3. 结构化日志

这些服务输出 JSON 行日志：

- `goose-manager`
- `askone-mcp-server`

查看最近日志：

```bash
docker logs --tail 100 wren-askdata-goose-manager-1
docker logs --tail 100 wren-askdata-askone-mcp-server-1
```

按关联 ID 检索：

```bash
docker logs wren-askdata-goose-manager-1 2>&1 | grep '<correlationId>'
docker logs wren-askdata-askone-mcp-server-1 2>&1 | grep '<correlationId>'
```

常见事件：

- `server.started`：服务启动。
- `http.request`：HTTP 请求完成，含 `method`、`path`、`statusCode`、`durationMs`。
- `runtime.recycle_idle`：Goose runtime 因空闲回收。
- `runtime.recycle_*_failed`：runtime 回收失败。
- `artifact.download.started` / `artifact.download.finished`：Goose runtime 或工具服务跨节点拉取附件。

## 4. Metrics 指标

这些服务提供 Prometheus 文本格式 `/metrics`：

```bash
curl -fsS http://127.0.0.1:3200/metrics
curl -fsS http://127.0.0.1:3300/metrics
```

当前最小指标集：

- `askone_http_requests_total{service,method,path,status}`：HTTP 请求数。
- `askone_http_request_duration_ms_bucket{service,method,path,le}`：HTTP 请求耗时直方图。
- `askone_http_request_duration_ms_sum{service,method,path}`：HTTP 请求总耗时。
- `askone_http_request_duration_ms_count{service,method,path}`：HTTP 请求样本数。
建议告警：

- `goose-manager`、`askone-mcp-server` 任一 `/metrics` 不可访问。
- 5xx 请求持续增加。
- P95 请求耗时持续高于业务阈值。

## 5. Ask+ 容器和步骤日志

配置中心的“容器管理”详情页会合并展示：

- 容器 inspect / stats / process。
- 最近容器日志。
- Ask+ 消息、执行、工具、产物关联摘要。
- 详细步骤日志和链路时间线。

API 排查：

```bash
curl -fsS http://127.0.0.1:3000/api/ask-plus/runtimes
```

如果页面显示 runtime 卡住，优先看：

1. `goose-manager /health` 的资源限制和安全基线。
2. 容器详情里的 `详细步骤日志`。
3. `goose-manager` 日志中的 `runtimeKey`。
4. `askone-mcp-server` 日志中的工具调用 HTTP 请求。
5. Web Ask+ 执行详情里的工具失败和产物注册状态。

## 6. 附件分析排障

当前附件主链路：

- 数据分析：`processingMode=goose`，Web 会把附件预置到 Goose runtime 工作目录，Goose 用 Python/pandas/openpyxl/xlrd/PDF/OCR 可用工具读取；XLSX/XLSM 走 `openpyxl`，旧 `.xls` 走 `xlrd`。
- 视觉解析：`processingMode=docling` 当前停用，仅保留 UI 和代码占位。默认不要启动或排查 `docling-parser`。

跨机器部署时，如果运行时节点没有共享卷文件，Goose runtime 会通过平台节点 artifact 注册/下载能力获取文件。排查顺序：

1. 检查 `goose-manager /health`。
2. 检查两台机器 `INTERNAL_MCP_TOKEN` 是否一致。
3. 在 `goose-manager`、Ask+ 执行日志和 Web 日志中按 `correlationId` 串联附件下载与执行。
4. 确认下载日志没有泄露 token，且 `artifactId`、`correlationId` 能对应 Web 执行。
5. 如果 Python/PDF/OCR 工具不可用，应在回答中说明能力缺口，并基于已有文本、文件元数据或项目数据继续分析。

预期：`ok=true`，`validArtifacts` 等于并发测试创建的有效 artifact 数，坏路径用例应为 `FAILED`。

## 7. Ask / Ask+ 追踪入口

快速问数优先看：

- 前端错误提示中的 `correlationId`。
- Web API 日志和 AI/Core API 返回头里的 `x-correlation-id`。
- Ask 执行审计里的 SQL、模型范围和 query 错误。

Ask+ 优先看：

- 会话消息详情。
- `ResultExecutionAudit` 的“思路链路”和下一级详细过程。
- 容器管理详情页。
- `goose-manager`、`askone-mcp-server` JSON 日志。

注意：系统展示的是可审计执行过程、工具选择、SQL 依据、耗时和错误，不展示模型内部隐藏推理原文。

## 8. 上线前最小观测验收

上线前至少完成：

1. `docker compose ps` 中核心服务 running/healthy。
2. 健康检查端点通过。
3. Web 登录页可访问。
4. 快速问数跑通一次，错误时能看到 `correlationId`。
5. Ask+ 新建会话、切换页面再回来仍能回到会话。
6. Ask+ 停止会话不删除会话记录。
7. 上传一个数据分析附件，确认 Goose runtime 可获取文件。
8. 上传一个附件，确认 Goose runtime 可获取文件并能基于可用工具分析。
9. 并发 smoke 通过。
10. `/metrics` 端点可访问，并能看到 HTTP counter 和 duration histogram。
11. 至少用一个 `correlationId` 串起 Web、MCP/Manager 中的日志。
