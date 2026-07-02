# AskOne 开发规范

本文档用于约束 AskOne 平台的日常开发、分支管理、测试闭环和发版回滚流程。目标是避免一次性大改导致无法拆分回退，同时让可用改动能够被保留下来、验证清楚、稳定发布。

## 1. 基本原则

1. 按架构边界拆分开发，按用户场景完成验收。
2. 每个分支只解决一类问题，不把 UI、Goose、MCP、权限、容器、部署混在同一个分支里。
3. 每个提交必须是可解释、可验证、可回退的最小单元。
4. 不写死业务答案、固定 SQL、固定问候语流程或固定工具链路，优先通过 skill、MCP tool、配置和通用编排能力解决。
5. 面向生产环境设计，默认考虑多人并发、无网络部署、权限隔离、日志排查和失败恢复。
6. 任何影响用户主链路的改动，必须提供最小回归测试或明确的人工验证记录。

## 2. 架构边界

开发任务应优先按照现有系统架构拆分。

| 架构层 | 主要目录 | 适合修改的内容 |
| --- | --- | --- |
| 前端体验层 | `apps/web/src/pages`、`apps/web/src/components`、`apps/web/src/hooks` | 页面刷新、菜单闪烁、权限菜单、输入框草稿、按钮样式、执行过程展示 |
| Web BFF / 编排层 | `apps/web/src/pages/api`、`apps/web/src/server` | Ask+ 会话、消息发送、artifact 权限、项目切换、runtime 调用策略 |
| Goose 管理层 | `apps/goose-manager` | 容器生命周期、runtime 复用、队列、并发控制、运行状态 |
| Goose 运行层 | `apps/goose-runtime` | Goose 镜像、skills、工具环境、专业文档解析 等通用工具预装 |
| MCP 工具层 | `apps/askone-mcp-server` | metadata、query、文档解析、工具返回契约、错误结构 |
| 核心服务层 | `apps/core-api`、`apps/metadata-service`、`apps/goose-runtime`、`apps/goose-manager`、`apps/askone-mcp-server` | 底层数据、模型、AI/Agent 服务能力；非必要不随意改动 |
| 部署层 | `deploy/docker`、`scripts` | 镜像、离线依赖、生产环境变量、compose、生产检查脚本 |
| 文档与测试 | `docs`、`scripts`、`*.test.*` | 测试计划、生产排查文档、回归脚本、上线说明 |

如果一个需求跨越多个架构层，应拆成多个分支，并通过集成分支串联验证。

## 3. 分支策略

长期稳定分支：

- `master`：远程稳定版本，只放已经验证过、可发版的代码。
- `dev/ask-plus-stabilize`：Ask+ 相关改动的集成分支，用于合并多个小分支后做完整链路测试。

功能分支按架构和目标命名：

```bash
fix/web-page-refresh
fix/web-auth-permission-flash
fix/web-askplus-upload-menu
feat/web-execution-progress-ui

feat/goose-session-isolation
feat/goose-runtime-reuse
feat/goose-queue-observability

feat/mcp-document-parse-tool
feat/mcp-metadata-progressive-discovery

feat/skill-data-analyst-v2
chore/offline-runtime-image
```

不建议使用过大的分支名，例如：

```bash
feat/ask-plus-big-update
feat/optimize-all
fix/yesterday-issues
```

这些分支容易把多个问题混在一起，失败时只能整体回退。

## 4. 开发流程

推荐流程：

1. 从稳定分支创建集成分支。

```bash
git checkout master
git pull
git checkout -b dev/ask-plus-stabilize
```

2. 从集成分支创建小分支。

```bash
git checkout -b fix/web-page-refresh
```

3. 只修改该分支对应架构层和必要联动文件。

4. 使用小步提交。

```bash
git add -p
git commit -m "fix: keep ask plus draft when switching pages"
```

5. 分支内完成测试后，合入集成分支。

```bash
git checkout dev/ask-plus-stabilize
git merge fix/web-page-refresh
```

6. 集成分支完成主链路测试后，再合入 `master` 或发版分支。

## 5. 提交规范

提交信息使用以下前缀：

- `feat:` 新功能
- `fix:` 缺陷修复
- `chore:` 构建、依赖、脚本等工程改动
- `docs:` 文档
- `test:` 测试
- `refactor:` 不改变行为的重构

提交粒度要求：

- 一个提交只表达一个明确意图。
- 不把“UI 调整 + MCP 改造 + 容器配置”放在同一个提交里。
- 可以用 `git add -p` 只提交确认有效的代码块。
- 每个提交应能说明为什么改、改了什么、如何验证。

示例：

```bash
git commit -m "fix: prevent ask plus draft reset on route switch"
git commit -m "feat: add session scoped artifact access check"
git commit -m "test: cover project switch runtime isolation"
```

## 6. 代码修改规范

### 6.1 前端体验层

前端改动必须关注：

- 页面切换不能无意义刷新。
- 输入框草稿不能因为切项目、切页面、新建会话而丢失。
- 权限菜单不能先闪现再消失。
- 加载、排队、运行中、失败、超时、取消状态必须清楚。
- UI 状态不能依赖硬编码延迟。

涉及权限的页面，应以后端返回的权限结果作为最终准入依据，前端只做展示控制。

### 6.2 Web BFF / 编排层

Ask+ 编排层负责通用决策，不负责写死答案。

允许做：

- session、project、user、execution 的隔离。
- 根据问题类型选择是否进入 Goose。
- 维护 artifact 权限。
- 标准化错误、超时、取消、队列状态。
- 记录执行过程摘要。

不允许做：

- 写死“你好”的固定最终答案。
- 写死某个项目的表名、SQL、业务结论。
- 未经用户要求主动生成图表、PPT、Word 等产物。
- 在项目切换时主动停止项目级 runtime，除非确认没有任何用户正在使用。

### 6.3 Goose / Skill 层

Skill 应用于指导 Goose 如何分析和使用工具，而不是替代工具返回真实数据。

Skill 优化方向：

- 明确任务分类：能力介绍、数据查询、附件解析、产物生成、治理分析、算法分析。
- 对大表量数仓采用渐进式元数据发现，先看 schema、关键词、业务域，再收敛到候选表。
- 回答结构化，优先给出结论、证据、限制和下一步建议。
- 遇到不确定信息时先确认边界，不直接长时间跑工具。
- 未要求产物时，不主动生成图表、PPT、报告。

Skill 不应包含：

- 固定项目名。
- 固定表名。
- 固定 SQL。
- 固定用户结论。
- 固定“推荐问题”模板。

### 6.4 MCP / Tool 层

MCP tool 应提供稳定、清晰、可组合的能力。

要求：

- 工具返回结构化结果，包含 `status`、`message`、`data`、`error`、`durationMs` 等关键信息。
- 错误必须可解释，例如权限不足、文件不存在、SQL 无效、工具超时、依赖缺失。
- 大结果必须分页、截断或摘要，不一次性塞满上下文。
- metadata tool 应支持 schema、关键词、业务域、表数量等渐进式查询。
- query tool 返回 SQL 错误时，应携带原始 SQL、执行 SQL、数据源、项目 ID 和错误阶段。

不建议：

- 工具内部偷偷修正大量逻辑但不返回过程。
- 把文档解析、SQL 查询、产物生成混成一个大工具。
- 用字符串拼接模拟结构化协议。

### 6.5 容器与生产部署

生产部署默认考虑无网络环境。

要求：

- 重依赖应预构建进镜像。
- Goose runtime 中保留常用工具能力，避免每次新容器重复安装。
- 文件、对话、artifact 必须按 `projectId / userId / sessionId / executionId` 隔离。
- 项目级 runtime 可以共享，但 session workspace 必须隔离。
- 切换项目不主动回收项目级 runtime，交给 idle timeout。
- 主动回收 runtime 前必须检查该项目下所有用户是否仍有运行中任务。

## 7. 测试闭环

### 7.1 每个小分支至少验证

- 构建或类型检查能通过。
- 相关单元测试能通过。
- 关键页面能打开。
- 改动对应的用户场景能复现通过。

### 7.2 Ask+ 主链路回归

每次涉及 Ask+、Goose、MCP、Skill、容器的改动，都应验证：

1. 新建会话后发送第一条消息，页面不刷新、不丢输入。
2. 输入 `你好` 或 `你能做什么`，不应进入长时间队列或跑无关工具。
3. 问 `我有哪些表`，应快速返回可用数据范围或渐进式发现结果。
4. 上传 PDF / PPTX / Excel 附件，能看到解析状态、失败原因和耗时。
5. 未要求生成产物时，不主动生成图表、PPT、Word。
6. 查询失败时，前端显示失败步骤和错误原因，不一直转圈。
7. 切换项目后，不串上一个项目的上下文。
8. 多用户同时使用时，文件、会话、artifact 不互相可见。
9. 终止会话只终止任务，不删除原会话。
10. 生产镜像重建后服务健康。

### 7.3 权限和登录回归

涉及用户、角色、菜单、登录、cookie 的改动，必须验证：

- 新用户可以登录。
- 默认密码和改密流程明确。
- 无权限菜单不闪现。
- 切换项目后权限仍正确。
- cookie 在生产域名、协议和 SameSite 设置下可写入。
- 登录失败有明确错误，不是“点击无反应”。

### 7.4 生产环境回归

发版前至少验证：

- Docker 镜像可构建。
- 服务健康检查通过。
- 无网络依赖已预置或有离线安装包。
- 字体可用，Python 画图中文标题不乱码。
- 日志包含 requestId、userId、projectId、sessionId、executionId。
- 异常可以从日志定位到具体服务、接口和执行阶段。

## 8. 日志规范

关键链路必须记录结构化日志。

建议字段：

```text
requestId
userId
projectId
sessionId
executionId
runtimeKey
toolName
status
durationMs
errorCode
errorMessage
```

必须覆盖：

- 登录和 cookie 设置。
- 项目切换。
- Ask+ 会话创建。
- 消息提交。
- Goose runtime 获取、复用、启动、回收。
- MCP tool 调用。
- 附件上传、解析、artifact 注册和下载。
- 队列进入、开始执行、取消、超时、失败、完成。

日志不应记录：

- 用户密码。
- 明文 token。
- 敏感文件内容。
- 大段模型上下文。

## 9. 回滚和恢复

### 9.1 回滚前先留备份

在执行大回退前，先创建备份分支和 stash。

```bash
git branch pre-rollback-YYYYMMDD
git stash push --include-untracked -m pre-rollback-YYYYMMDD
```

### 9.2 回到远程稳定版本

```bash
git fetch origin
git reset --hard origin/master
```

只有在确认 untracked 文件已经进入 stash 后，才允许清理未跟踪文件。

```bash
git clean -fd
```

### 9.3 从备份中恢复可用代码

不要整体恢复失败分支。优先按文件或代码块挑选。

```bash
git diff master pre-rollback-YYYYMMDD -- apps/web/src/server
git checkout pre-rollback-YYYYMMDD -- path/to/file
git add -p
git commit -m "fix: recover verified session isolation change"
```

## 10. 发版准入

发版前必须满足：

- `master` 或发版分支代码干净。
- 没有未提交修改。
- 主链路测试通过。
- 权限、登录、项目切换测试通过。
- Ask+ 普通问答、数据查询、附件解析测试通过。
- 容器重建成功。
- 生产日志和健康检查正常。
- 已准备回滚方案。

建议发版前记录：

```text
发版分支：
发版提交：
影响模块：
已验证场景：
已知风险：
回滚方式：
负责人：
时间：
```

## 11. 禁止事项

以下行为默认禁止：

- 在一个分支里同时大改 UI、Goose、MCP、部署和权限。
- 用硬编码答案替代 skill、tool 或配置。
- 不经验证直接改生产容器配置。
- 文件、会话、artifact 不做 session/user 隔离。
- 工具失败后前端一直转圈。
- 未经用户要求主动生成产物。
- 把私有思维链作为上下文继续传给模型。
- 在没有备份分支和 stash 的情况下执行大规模回退。

## 12. 推荐开发节奏

每轮开发控制在一个可闭环目标内。

示例：

```text
目标：修复新会话第一条消息页面刷新问题
范围：前端体验层 + 必要 BFF 状态处理
不做：Goose、MCP、专业文档解析、容器、权限重构
验证：新会话、切页面、切项目、刷新浏览器、输入草稿保留
提交：fix: keep ask plus draft across route changes
```

这样的节奏可以确保：即使某个方向失败，也只回退一个小分支，而不是推倒整天的工作。
