# API 管理统计口径

更新时间：2026-06-28

API 管理统计是 AskOne 平台侧能力，不读取 Goose 本地数据库，也不修改 Goose 源码。Goose 容器可以回收，统计事实必须来自平台持久化表。

## 权限边界

- `admin` 可以查看全局统计和全局调用明细。
- 非管理员只能查看自己可访问项目，并且该项目必须授予 `api-management` 功能模块。
- GraphQL `apiHistory` 明细查询必须在服务端按用户推导授权项目范围；前端传入的 `projectId` 只能作为授权集合内的进一步过滤。
- REST `/api/api-management/usage-analytics` 的 `scope=system` 对非管理员会降级为 `accessible_projects`，并逐项目过滤 `api-management` 权限。

## 数据源

| 指标域 | 平台表 | 说明 |
| --- | --- | --- |
| API 调用 | `api_history` | API 类型、状态码、耗时、请求/响应 payload、Token usage。 |
| 通用问数 | `ask_execution` | `executor_type=FAST_ASK` 的执行记录。 |
| 深度分析 | `ask_plus_session`、`ask_plus_message`、`ask_execution` | 会话活跃、用户消息、执行结果和 token usage。 |
| 工具调用 | `tool_execution_log` | MCP/平台工具调用次数、失败次数、耗时和产物引用。 |
| 结果产物 | `artifact` | 输出文件、表格、图表、报告和用户上传附件。 |
| 项目 | `project` | 项目名称、数据源类型和项目总数。 |

## 核心指标

- `questions`：通用问数问题数 + 深度分析用户消息数。
- `askLiteQuestions`：`ask_execution.executor_type=FAST_ASK` 的执行数量。
- `deepAnalysisQuestions`：`ask_plus_message.role=user` 的消息数量。
- `apiCalls`：`api_history` 总调用数量。
- `successfulApiCalls` / `failedApiCalls`：`status_code` 在 `2xx` 内为成功，否则为失败。
- `executions`：`ask_execution` 总执行数量。
- `terminalExecutions`：`SUCCEEDED`、`FAILED`、`ERROR`、`CANCELLED`、`STOPPED` 等终态执行数量。
- `runningExecutions`：非成功也非失败终态的执行数量。
- `successRate`：`successfulExecutions / terminalExecutions`，不把运行中的执行算进分母。
- `activeProjects` / `activeUsers`：统计范围内发生 API、问数、工具调用、会话活跃或产物事件的项目/人员。
- `tokens`：从 API payload、执行 output/input artifacts、Goose live activity、message artifacts 中提取的 token usage。缺失时只影响覆盖率，不编造。
- `tokens.coverageRate`：有 token usage 的记录数 / 被纳入 token 采样的记录数。

## 结果产物口径

- `artifacts` / `generatedArtifacts`：`artifact.status=READY` 且 `kind != upload` 的平台生成产物。
- `uploadedArtifacts`：`artifact.status=READY` 且 `kind=upload` 的用户上传附件。
- `failedArtifacts`：`artifact.status=FAILED|ERROR` 的异常产物。
- `artifactBytes`：READY 且非 upload 产物的字节数。
- `uploadedArtifactBytes`：READY upload 附件的字节数。

运营页默认展示“结果产物”时使用 `artifacts`，避免把用户上传附件误当成系统输出成果。

## 时间范围

- API、通用问数、消息、工具调用、产物按 `created_at` 过滤。
- Ask+ 会话活跃按 `last_active_at` 过滤和排序。老会话在统计窗口内继续使用，应计入活跃会话。
- 默认范围为近 30 天；支持近 7 天、近 90 天和全部时间。

## 抽样与数据质量

当前加载层每个事实源最多读取 `SOURCE_ROW_LIMIT=5000` 行，并额外读取 1 行判断是否截断。

- `health.isTruncated=true` 表示至少一个来源超过行数上限。
- `health.truncatedSources` 给出被截断的数据源。
- `health.notes` 会提示 token usage 缺失、无活动或采样统计。

当生产数据持续增大，应升级为数据库聚合或按天 rollup，而不是继续提高 Node 内存查询上限。

## 索引要求

统计查询依赖以下方向的索引：

- `api_history(project_id, created_at)`、`api_history(project_id, api_type, created_at)`、`api_history(project_id, status_code, created_at)`
- `ask_execution(project_id, created_at)`、`ask_execution(user_email, project_id, created_at)`
- `ask_plus_session(project_id, last_active_at)`、`ask_plus_session(user_email, project_id, last_active_at)`
- `ask_plus_message(role, created_at)`、`ask_plus_message(session_id, role, created_at)`
- `tool_execution_log(project_id, created_at)`、`tool_execution_log(project_id, status, created_at)`
- `artifact(project_id, kind, status, created_at)`、`artifact(project_id, status, created_at)`

新增索引在 `apps/web/migrations/20260628053000_add_api_management_analytics_indexes.js` 中维护。

## 维护原则

- 新增统计指标必须先定义口径，再改聚合代码和页面。
- 能在平台表落事实的，不依赖 Goose 容器文件或本地 session。
- 权限判断放服务端，前端只做交互筛选。
- 统计页展示不等同审计追责；审计追责需要保留调用主体、请求 ID、API key 或用户字段。
