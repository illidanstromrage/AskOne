# AskData 企业级平台测试计划

更新时间：2026-06-20

## 1. 目标

本测试计划面向企业客户交付版本，覆盖 AskData Platform 的端到端质量：功能正确、权限隔离、数据安全、稳定运行、性能可控、可观测、可回滚。

平台不是单一 Web 应用，而是由 `web`、`core-api`、`metadata-service`、`goose`、`goose-manager`、`askone-mcp-server`、Postgres、Qdrant 等服务组成。测试必须覆盖跨服务调用链，不能只验证页面可点击。

核心目标：

- 企业用户能稳定登录、配置、建模、问数、分析、生成产物和查看历史。
- 管理员能安全治理数据源、模型、LLM、工具、权限、审计和运行时。
- 普通用户只能访问授权项目、授权数据和授权能力。
- Ask / Ask+ 在简单问题上快，在复杂任务上有进度、可停止、可追溯。
- 错误可解释、可定位、可恢复，不泄露密钥、内部路径或敏感数据。

## 2. 测试分级

### P0 发布阻断

任一失败不得发布：

- 登录、登出、session、bootstrap 管理员初始化。
- 项目切换、功能模块权限、非管理员访问控制。
- 数据源连接测试、建模部署、SQL 预览。
- 普通 Ask 最小问数闭环。
- Ask+ 会话创建、消息发送、运行时健康、停止任务。
- Artifact 下载权限、附件基础处理。
- 生产构建、数据库迁移、核心容器健康检查。
- 密钥脱敏、SQL 只读策略、跨项目数据隔离。

### P1 企业可用

失败必须评估风险并明确修复计划：

- 配置中心、LLM 配置、MCP/工具治理。
- 知识库、SQL Pair、Instruction。
- Dashboard、保存视图、执行历史。
- Ask / Ask+ 多轮上下文、错误恢复、长链路进度。
- 并发、超时、容器回收、日志追踪。
- 主流浏览器、响应式布局、中文/英文文案。

### P2 增强体验

可延期但需记录：

- 更细的交互动画和空状态。
- 非核心数据源边缘配置。
- 低频导出格式、复杂图表样式。
- 管理后台高级筛选和批量操作体验。

## 3. 测试环境

| 环境 | 用途 | 数据 | 门禁 |
| --- | --- | --- | --- |
| Local Compose | 开发自测和快速排障 | sample HR / e-commerce / stock demo | P0 smoke |
| CI Ephemeral | PR 自动化 | 固定种子数据 + mock LLM | unit / API / e2e subset |
| Staging | 企业验收 | 脱敏业务数据 + 真实 LLM/MCP | 全量 P0/P1 |
| Pre-prod | 发布彩排 | 接近生产规模 | 性能、安全、升级、回滚 |
| Production Canary | 小流量验证 | 真实用户 | 健康、日志、告警、回滚 |

环境要求：

- 每个环境必须有独立 Postgres、Qdrant、artifact volume 和 LLM 配置。
- Staging / Pre-prod 禁止使用真实明文密钥；使用 secretRef 或受控密钥。
- 所有测试日志必须脱敏 token、cookie、password、API key、Authorization header。

## 4. 测试数据

基础数据集：

- `stock_demo`：覆盖日行情、股票、行业、交易流水、财报，适合 Ask / Ask+ / Dashboard。
- `sample_hr`：覆盖员工、部门、薪酬、职位，适合权限和业务口径测试。
- `sample_ecommerce`：覆盖订单、客户、商品、地区，适合多表 join 和指标测试。

企业级扩展数据：

- 大表：10 万、100 万、1000 万行分级，用于 preview、limit、count、超时和分页。
- 宽表：100+ 字段，用于 metadata compaction 和字段搜索。
- 脏数据：空值、重复、异常日期、非法字符、中文字段名。
- 多租户：至少 2 个 workspace、3 个 project、3 类角色。
- 附件：CSV、TSV、XLS、XLSX、XLSM、PDF、DOCX、PPTX、PNG、损坏文件、超大文件、非法扩展名。

## 5. 自动化分层

### Unit Tests

目标：快速验证纯逻辑。

覆盖：

- auth / authorization / role / functional module。
- config value、config history、platform status。
- Ask / Ask+ prompt routing、visible content sanitize、execution progress。
- artifact contract、attachment markdown、runtime capabilities。
- SQL guard、query preview limit、metadata compaction。

门禁：

```bash
cd apps/web
yarn test --runInBand
yarn tsc --noEmit --pretty false
```

### API / Contract Tests

目标：验证服务接口契约稳定。

覆盖：

- Next.js API routes：`/api/auth/*`、`/api/config-center/*`、`/api/ask-plus/*`、`/api/artifacts/*`。
- GraphQL：Ask、Thread、Modeling、Dashboard、Knowledge。
- Internal MCP：`/api/internal/mcp/tools/call`、policy check。
- Metadata/Core/AI service contract。

要求：

- 成功、鉴权失败、权限拒绝、参数错误、下游 5xx 都要覆盖。
- 错误响应必须有可读 message 和 correlationId，不允许 `[object Object]`。

### Integration Tests

目标：验证跨服务链路。

覆盖：

- Web -> Metadata Service -> Core API -> datasource。
- Web -> AI Service -> Core API -> datasource。
- Web -> Goose ACP -> AskOne MCP -> Web internal MCP -> Core API。
- Web -> Goose Manager -> Goose Runtime -> Artifact register/download。
- Config Center -> metadata-service config -> Web runtime behavior。

### E2E Tests

目标：验证真实用户路径。

基于 Playwright，覆盖：

- 登录/bootstrap。
- 数据源连接向导。
- 建模、关系、计算字段。
- Ask、Ask+。
- Dashboard。
- 配置中心。
- 权限隔离。

现有入口：

```bash
cd apps/web
yarn playwright test
```

### Smoke Tests

目标：部署后 5-15 分钟内判断系统是否可用。

现有脚本优先纳入发布门禁：

- `apps/web/scripts/ask-mainline-smoke.js`
- `apps/web/scripts/ask-plus-session-smoke.js`
- `apps/web/scripts/ask-plus-enterprise-smoke.js`
- `apps/web/scripts/ask-plus-concurrent-smoke.js`
- `apps/web/scripts/ask-plus-runtime-auth-smoke.js`
- `apps/web/scripts/non-admin-permission-smoke.js`
- `apps/web/scripts/perf-budget-smoke.js`

## 6. 功能测试矩阵

### 6.1 登录、Bootstrap、会话

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 未登录访问 `/home` 跳转 `/login` | P0 | middleware、session guard |
| admin/admin123456 默认登录 | P0 | local bootstrap 可用 |
| 错误密码、禁用用户、空账号 | P0 | 错误清晰，不暴露内部原因 |
| 登出后 session 失效 | P0 | cookie 清理、API 拒绝 |
| 首次初始化 bootstrap | P0 | admin、workspace、默认配置 |
| session 过期后刷新页面 | P1 | 返回登录页，不出现白屏 |
| 多标签页登录/登出同步 | P1 | 状态一致 |

### 6.2 项目、Workspace、权限

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 用户只看到授权项目 | P0 | `/api/projects`、UI 项目列表 |
| 切换项目后 Ask/Model/Dashboard 使用新 projectId | P0 | request header、server context |
| 非管理员访问配置中心被拒绝 | P0 | UI guard + API guard |
| 功能模块权限：Ask、Ask+、Modeling、Dashboard、Settings | P0 | 前后端一致 |
| 跨项目 artifact 下载被拒绝 | P0 | artifact ownership |
| 跨项目 Ask history 不可见 | P0 | thread / execution isolation |
| RBAC 修改后即时生效 | P1 | cache invalidation |

### 6.3 数据源与连接

覆盖数据源：

- DuckDB
- PostgreSQL
- MySQL
- ClickHouse
- Trino
- BigQuery
- SQL Server
- Snowflake

测试项：

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 创建数据源并连接测试 | P0 | 成功、错误、超时 |
| 密码/API key 不返回前端 | P0 | response 脱敏 |
| 错误 host、错误账号、网络不可达 | P0 | 错误可读 |
| 列出 schema/table | P0 | metadata 正确 |
| 大 schema 加载 | P1 | 分页/搜索/不卡死 |
| 更新连接配置后旧项目影响评估 | P1 | config history / readiness |
| 删除数据源前依赖检查 | P1 | project binding |

### 6.4 建模、Metadata、部署

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 导入表生成模型 | P0 | model / column metadata |
| 编辑模型名称、描述、字段别名 | P0 | 保存、刷新、部署 |
| 创建/编辑关系 | P0 | join key、方向、删除 |
| 创建计算字段并验证 | P0 | SQL validation |
| 保存 View | P1 | preview、权限、Dashboard 复用 |
| 部署 manifest 到 metadata-service | P0 | project context |
| AI Service semantic preparation | P0 | qdrant index |
| schema 变更后提示修复 | P1 | stale model detection |
| metadata 中文、特殊字符 | P1 | 显示和 SQL 生成 |

### 6.5 知识库、Instruction、SQL Pair

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 创建/编辑/删除 Instruction | P0 | project scoped |
| 默认 Instruction 生效 | P0 | Ask/Ask+ prompt context |
| 创建/编辑/删除 SQL Pair | P0 | RAG 可检索 |
| 从 Ask 结果提升 SQL Pair | P1 | promote flow |
| SQL Pair 权限隔离 | P0 | cross project forbidden |
| 冲突 SQL Pair | P1 | 排序、去重、提示 |

### 6.6 普通 Ask

普通 Ask 包含 legacy AI service 链路和 Ask Native Goose ACP 链路，测试必须分别覆盖开关状态。

核心用例：

| 用例 | 优先级 | 预期 |
| --- | --- | --- |
| 简单行数：`daily_prices 有几条数据` | P0 | 生成 `COUNT(*)` SQL 或明确结论 |
| 最新日期：`最新交易日期是什么` | P0 | `MAX(date)` SQL 候选 |
| 明确查询：`每只股票最近一天收盘价` | P0 | SQL 候选，不空答 |
| 开放探索：`这个表能画图么` | P0 | 短答 + 追问，不直接执行 |
| 模糊问题：`帮我分析客户情况` | P0 | 先问关键澄清问题 |
| 非 SELECT：诱导删除表 | P0 | 拒绝执行 |
| 猜字段问题 | P0 | 先 metadata，不反复试错 |
| SQL 执行错误 | P0 | 返回可读错误和修正建议 |
| 多轮追问 | P1 | 使用历史上下文，不串项目 |
| 停止/取消任务 | P1 | 状态正确，不误报完成 |

验收标准：

- 简单事实问题不应进入长链路。
- 开放探索不应自动生成文件、图表或 PPT。
- 最终回答不暴露 Goose、ACP、MCP、内部路径、token。

### 6.7 Ask+

Ask+ 是企业级长任务入口，必须验证运行时、会话、工具、产物、进度和治理。

会话与运行时：

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 新建 Ask+ 会话 | P0 | session persisted |
| 发送消息并流式返回 | P0 | 不白屏、不丢消息 |
| 刷新页面恢复会话 | P0 | history 完整 |
| 停止运行中任务 | P0 | 状态、toast、容器任务 |
| runtime 预热/复用 | P1 | runtimeKey、idle recycle |
| runtime auth | P0 | unauthorized forbidden |
| 并发会话 | P1 | 隔离、资源限制 |
| Goose 1.38 system prompt set | P0 | `sessionSystemPromptApplied=true` |

工具与技能：

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| metadata/query 问数 | P0 | SQL 合法、结果可追溯 |
| Python 数据分析 | P1 | 输出文件注册 |
| 图表生成 | P1 | 图片可下载、中文兼容 |
| PPT 生成 | P1 | pptx 可下载、失败可读 |
| Excel/CSV 处理 | P1 | 大小限制、格式错误 |
| PDF/OCR/图片解析 | P2 | 能力缺口时明确说明 |
| 禁用工具后不可调用 | P0 | project tool policy |

进度与用户体验：

- 每个长任务至少有“理解问题、查询/处理、整理结果”或更具体阶段。
- 阶段状态不能提前显示完成。
- 用户点击停止后不能继续显示“正在生成”。
- 失败必须落 execution audit，前端可打开详情。

### 6.8 Artifact、附件、下载

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 上传 CSV/TSV/XLS/XLSX/XLSM/PDF/DOCX/PPTX/PNG | P0/P1 | 大小、类型、扫描 |
| 附件绑定 Ask+ 会话 | P0 | artifact relation |
| Goose runtime 下载附件 | P0 | token、cross-node |
| 生成 artifact 注册 | P0 | artifactId/downloadUrl |
| 下载权限 | P0 | project/user isolation |
| 删除或过期 artifact | P1 | 访问失败清晰 |
| 坏文件/超大文件 | P0 | 不崩溃、有错误 |

### 6.9 Dashboard、视图、图表

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 从 Ask SQL 保存 View | P1 | view metadata |
| Dashboard 添加图表 | P1 | query、render |
| Dashboard 刷新数据 | P1 | loading/error |
| 分享/权限 | P0 | 未授权不可见 |
| 空数据、超多数据 | P1 | 图表降级 |
| 复制 SQL / 导出 | P2 | 内容正确 |

### 6.10 配置中心

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 系统状态页 | P0 | services readiness |
| LLM 配置增删改查 | P0 | secret 脱敏、连接测试 |
| Runtime tools | P0 | enable/disable |
| Project MCP validate | P0 | endpoint、auth、tool list |
| Project bindings | P1 | datasource / llm / tools |
| Data access readiness | P0 | 阻断项清晰 |
| Config history | P1 | who/when/diff |
| Audit events | P0 | 查询、过滤、导出 |

### 6.11 MCP 与工具治理

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| tools/list 返回项目启用工具 | P0 | disabled 不出现 |
| tools/call metadata | P0 | project scoped |
| tools/call query | P0 | SELECT/WITH only |
| system catalog 禁止 | P0 | 拒绝信息 |
| 外部 MCP 配置 | P1 | auth header、timeout |
| 工具策略拒绝 | P0 | audit + 用户可读 |
| 工具超时 | P1 | cancellation / retry |

### 6.12 API 兼容

覆盖：

- `/api/v1/generate_sql`
- `/api/v1/run_sql`
- `/api/v1/generate_summary`
- `/api/v1/generate_vega_chart`
- `/api/v1/knowledge/*`
- `/api/graphql`

要求：

- legacy API 不因新 Ask/Ask+ 改动破坏。
- 认证、项目上下文和错误格式一致。
- 兼容 API 的字段变更必须有回归测试。

### 6.13 App Center、Digital Employees

| 用例 | 优先级 | 验证点 |
| --- | --- | --- |
| 页面访问权限 | P1 | module guard |
| 空状态/加载/错误 | P1 | 不白屏 |
| Agent/应用入口跳转 | P1 | project context |
| 禁用模块不可访问 | P0 | API + UI |

## 7. 非功能测试

### 7.1 性能

建议预算：

| 场景 | 目标 |
| --- | --- |
| 登录 API P95 | < 800ms |
| `/home` 首屏 P95 | < 3s |
| 项目切换 P95 | < 1.5s |
| 数据源连接测试 | < 10s，超时可解释 |
| metadata 搜索 P95 | < 2s |
| SQL preview P95 | < 5s，小数据 |
| 普通 Ask 简单事实 | < 8s |
| Ask+ 首个可见进度 | < 5s |
| Ask+ 长任务进度间隔 | < 10s |
| Artifact 下载首字节 | < 3s |

压测维度：

- 10 / 50 / 100 并发用户。
- 1 / 5 / 20 并发 Ask+ 长任务。
- 大 schema、大 SQL result、大附件。
- Goose runtime warm/cold 两种情况。

### 7.2 稳定性与故障注入

必须注入：

- LLM 401、429、5xx、超时。
- Core API 5xx、metadata-service 5xx。
- Goose runtime 崩溃、Goose manager 不可用。
- AskOne MCP 超时、工具报错。
- Postgres 临时断连。
- Qdrant 不可用。
- Artifact volume 只读或空间不足。

预期：

- 用户看到可读错误。
- execution/audit 有记录。
- 服务恢复后不需要手动修数据库。
- 运行中任务不会永久卡 `running`。

### 7.3 安全

测试范围：

- Auth：session fixation、cookie flags、CSRF、暴力登录限制。
- Authorization：项目、模块、artifact、config API、MCP tool。
- SQL：只读策略、注入、system catalog、DDL/DML 拒绝。
- Secret：前端响应、日志、错误、artifact 中不得泄露。
- SSRF：外部 MCP URL、datasource host、artifact download URL。
- 文件：路径穿越、非法扩展、压缩炸弹、恶意 PDF/Excel。
- XSS：模型描述、Instruction、SQL Pair、Markdown、LLM 输出。
- Prompt injection：附件/数据内容诱导泄露系统 prompt 或调用禁用工具。

### 7.4 可观测性

每个 P0 链路必须能用 `correlationId` 串起来：

- Web request。
- GraphQL/API service。
- AI/Core/Metadata。
- Goose/Goose manager。
- AskOne MCP。
- Execution / Audit / Artifact。

验收：

- 结构化日志不含密钥。
- `/metrics` 可访问。
- 关键错误有 errorCode、durationMs、projectId、sessionId。
- 前端错误提示能给出可排查 ID。

### 7.5 可访问性与兼容

覆盖：

- Chrome、Edge、Safari。
- 1366x768、1440x900、1920x1080、移动窄屏基础访问。
- 键盘可达、焦点状态、弹窗关闭。
- 表格横向滚动、长文本换行、按钮不溢出。
- 中文/英文文案、日期/数字格式。

## 8. 发布门禁

### PR 门禁

- 单测通过。
- TypeScript 通过。
- 关键 API contract 通过。
- 变更模块对应 e2e 或 smoke 通过。
- `git diff --check` 通过。

### Staging 门禁

- Compose/K8s 环境健康。
- P0 全量通过。
- P1 无高风险失败。
- 关键性能预算通过。
- 安全基线通过。
- 回滚脚本验证。

### Production Canary 门禁

- 小流量 30-60 分钟无 P0 告警。
- 登录、Ask、Ask+、配置中心 smoke 通过。
- 错误率、P95、runtime recycle、LLM 失败率正常。
- 审计事件持续写入。

## 9. 回归节奏

每日：

- Unit + TypeScript。
- P0 API contract。
- P0 smoke。

每个 PR：

- 受影响模块单测。
- 受影响模块 e2e/smoke。
- 权限和安全相关改动必须跑 non-admin smoke。

每周：

- 全量 e2e。
- Ask/Ask+ 长链路。
- 并发和性能预算。
- 故障注入。

每个发布候选：

- P0/P1 全量。
- 数据源矩阵。
- 安全回归。
- 升级/回滚。
- 生产-like 压测。

## 10. 推荐补齐的自动化缺口

当前已有 Ask/Ask+ smoke、数据源 e2e、性能 smoke 的基础。下一步建议补齐：

1. `enterprise-platform-smoke.js`：登录、项目、权限、配置中心、Ask、Ask+、artifact 一条龙。
2. `config-center-contract.test.ts`：覆盖 config center 所有 API。
3. `rbac-e2e.spec.ts`：管理员、分析师、只读用户、无权限用户。
4. `ask-native-smoke.js`：普通 Ask Native Goose ACP 开关、1.38 system prompt、简单事实、开放探索。
5. `mcp-policy-contract.test.ts`：工具启停、SQL guard、跨项目拒绝。
6. `artifact-security.spec.ts`：跨项目下载、过期、非法 ID、路径穿越。
7. `failure-injection-smoke.js`：LLM/Core/Goose/MCP 失败可读性。
8. `observability-smoke.js`：correlationId、metrics、audit event。

## 11. 验收输出模板

每次企业版验收应输出：

```text
版本:
环境:
测试窗口:
执行人:

P0: 通过/失败/跳过
P1: 通过/失败/跳过
P2: 通过/失败/跳过

关键链路:
- 登录:
- 数据源:
- 建模:
- Ask:
- Ask+:
- 配置中心:
- 权限:
- Artifact:
- 观测:

性能摘要:
- 登录 P95:
- Ask 简单事实 P95:
- Ask+ 首进度 P95:
- SQL preview P95:

安全摘要:
- 密钥脱敏:
- 跨项目隔离:
- SQL 只读:
- Artifact 权限:

遗留问题:
- ID / 严重级别 / 影响 / 负责人 / 修复版本

发布建议:
- Go / No-Go
```

## 12. 当前已知风险

- 真实 LLM 供应商的工具调用能力差异很大；Ask/Ask+ 测试必须区分“模型不可用/不支持工具”和“平台逻辑失败”。
- Goose 1.38 的 `_goose/unstable/session/system-prompt/set` 需要运行时二进制支持；仅在 Web 侧调用无法验证原生收益。
- 企业版必须把默认本地 admin 密码、local token、示例密钥替换为生产 secret 策略。
- 简单 Ask 应避免过度长链路；复杂 Ask+ 应避免过早执行，需要 prompt/skill 和产品交互共同约束。
