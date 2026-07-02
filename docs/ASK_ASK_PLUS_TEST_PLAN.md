# Ask / Ask+ 测试计划

## 目标

验证传统 `Ask` 和增强 `Ask+` 都能完成最小可用闭环：

- Ask：自动部署语义模型，创建 Goose ACP Lite 问数任务，返回候选 SQL、简短澄清或明确错误。
- Ask+：调用 Goose 原生 ACP，读取 LLM 配置，注册 AskOne MCP，上下文和产物写回 Ask+。

## 环境检查

```bash
cd deploy/docker
docker compose ps
curl http://localhost:3000
curl http://localhost:8000/health
curl http://localhost:8090/health
curl http://localhost:3110/health
curl http://localhost:3100/health
curl http://localhost:3200/health
curl http://localhost:3300/health
```

预期：`web`、`core-api`、`metadata-service`、`ask`、`goose`、`goose-manager`、`askone-mcp-server` 均为 running/healthy。

## AskOne MCP 直接测试

```bash
curl -X POST 'http://localhost:3300/mcp?projectId=1' \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer local-dev-mcp-token' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

预期：返回 JSON-RPC 结果，包含 `metadata`、`query`、`business_terms`、`sql_examples`、`python` 工具。

产物工具补充测试：

```bash
curl -X POST 'http://localhost:3300/mcp?projectId=1' \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer local-dev-mcp-token' \
  -H 'x-askdata-session-id: smoke-session' \
  -H 'x-askdata-user-id: local-dev' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"python","arguments":{"code":"import os\\nopen(os.path.join(os.environ[\"ASKDATA_OUTPUT_DIR\"], \"smoke.csv\"), \"w\").write(\"a,b\\n1,2\\n\")"}}}'
```

预期：`structuredContent.data.artifacts[0]` 包含 `artifactId` 和 `downloadUrl`；如果 Web 未启动，则返回 `contentBase64` 作为兜底。

## 平台 Ask+ 测试

1. 登录 `http://localhost:3000`。
2. 进入 `配置中心 -> 系统参数 -> Ask+ / Goose 集成`。
3. 确认 Goose runtime 为原生 Goose，MCP Server 指向 `http://askone-mcp-server:3300/mcp`。
4. 点击 `测试 Goose 连接` 或检查 runtime 健康。
5. 回到首页，切换 `Ask+`。
6. 输入：`帮我分析当前数据源能做哪些指标分析`。

预期：问答窗口显示 Ask+ 返回内容；Goose trace 显示 `native_goose_acp`，并通过 AskOne MCP 获取项目上下文。

## 传统 Ask 测试

1. 确认已完成数据源和模型配置。
2. 首页切换 `Ask`。
3. 输入一个业务问题。

预期：如果没有部署记录，系统会自动部署当前模型再创建 Goose ACP Lite 问数任务；若 Goose、MCP 或 LLM 配置失败，错误应显示具体 JSON/文本原因，不应出现 `[object Object]`。

补充预期：普通 Ask 请求命中常驻 `ask` 服务，不创建 `askdata-goose-project-*` 动态容器；执行证据中可见项目级 session/trace，但工具只应包含 metadata、business_terms、sql_examples、query，不应包含 Python、PPT、shell、本地文件或 artifact 工具。

多用户隔离补充：同一项目下不同用户同时使用普通 Ask 时，执行证据中的 Goose session 应包含 user 作用域，且不能复用同一个 session。Ask+ 的 session、message、artifact 和 execution API 也只能返回当前用户自己的记录。

Goose prompt 补充：不要把项目、用户、MCP、Skill 或业务口径写进 Goose 全局 system/custom prompt；这类动态内容必须通过 session system prompt 或 turn prompt 注入。全局 prompt 只允许通用运行规则。

## Ask / Ask+ 矩阵测试

可执行脚本：

```bash
cd apps/web
ASK_MATRIX_BASE_URL=http://127.0.0.1:3000 \
ASK_MATRIX_MANAGER_URL=http://127.0.0.1:3200 \
ASK_MATRIX_ASK_SERVICE_URL=http://127.0.0.1:3110 \
ASK_MATRIX_METADATA_ENDPOINT=http://127.0.0.1:8090 \
ASK_MATRIX_METADATA_TOKEN=local-dev-metadata-token \
ASK_MATRIX_ADMIN_PASSWORD=admin123456 \
ASK_MATRIX_PROJECT_IDS=23,27 \
ASK_MATRIX_DATA_PROJECT_ID=23 \
ASK_MATRIX_CONCURRENCY=4 \
ASK_MATRIX_TIMEOUT_MS=180000 \
yarn smoke:ask-matrix
```

覆盖维度：

- 多项目：同一管理员分别在两个项目执行普通 Ask 和 Ask+，确认普通 Ask 的 Goose session 带有 `project-{id}`，且两个项目不能复用同一项目上下文。
- 多用户：临时写入一个普通 analyst 用户，在同一数据项目中分别用管理员和 analyst 执行普通 Ask，确认会话和权限按用户隔离。
- 高并发：默认 4 路并发执行普通 Ask 表计数问题，确认都能生成 SQL、调用 query 工具，并且没有 401、空 Key 或 Unauthorized。
- 长链路：普通 Ask 先问“看下这个表的数据”，再追问 `financial_reports 这个吧`，最后追问 `只看 2026 年 Q1，按净利润最高列前 3 条`；Ask+ 使用同一 session 复测表查询和过滤追问。
- 能力边界：普通 Ask 只允许 metadata、business_terms、sql_examples、query 等 Lite 工具，不允许 Python、附件、文件产物、PPT、Word 或画图能力；Ask+ 保留完整 runtime、Skill、MCP 和产物能力。
- 质量信号：表名追问必须直接落到 `financial_reports` 并执行查询，不应继续反问“想查询什么信息”；过滤追问必须保留年份、季度和净利润排序意图。
- 速度信号：普通 Ask 项目表探活 90 秒为告警线，Ask+ OK 探活 60 秒为告警线，并发数据查询 120 秒为告警线；硬超时由 `ASK_MATRIX_TIMEOUT_MS` 控制，默认 180 秒。

脚本会在结束时恢复临时用户配置。执行后还应检查 `goose-manager` 的 session 列表和 Docker 容器列表，确认没有残留异常 session 或额外动态容器。

## 数据源 MCP 测试

1. 启动你的 MCP HTTP 服务，确保提供：

```text
POST /tools/call
```

2. 在配置中心填写：

```text
数据源 MCP Server: http://host.docker.internal:<port>
数据源 MCP Tool: askdata.query
```

3. 使用 Ask+ 提问。

预期：Goose 原生 session 通过 AskOne MCP 返回结果；请求参数里会包含 `question` 和脱敏后的数据源上下文。

## 失败用例

- 关闭 Goose：平台应提示 Goose 连接失败。
- LLM Key 无效：Ask+ 应返回大模型调用失败说明，不应 502。
- Ask Lite 服务不可用：Ask 应显示具体错误，不应 `[object Object]`。
