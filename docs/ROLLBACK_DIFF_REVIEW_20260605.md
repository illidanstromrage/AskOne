# 2026-06-05 回滚差异评估

本文档对比当前稳定版本 `master/origin/master` 与 2026-06-05 回滚前改动，用于判断哪些代码可以拆分恢复，哪些只保留思路，哪些暂不建议恢复。

## 1. 对比基准

当前稳定版本：

```text
master / origin/master
4096060 Initial AskOne platform commit
```

回滚前保留点：

```text
pre-remote-rollback-20260605
  d0eb5f1 feat: add ask plus document-parse and admin controls
  4f66de6 docs: specify ask plus runtime admin improvements

stash@{0}
  pre-remote-rollback-2026-06-05
```

差异规模：

```text
已提交改动：26 个文件，约 1295 行新增，90 行删除
stash 主工作树：115 个跟踪文件变化，约 5719 行新增，1446 行删除
stash 未跟踪新增：40+ 个新增文件
```

结论：昨天改动跨越 UI、Ask+ 编排、Goose、MCP、权限、容器、Skill、配置中心、测试和生产文档，不适合整体恢复。

## 2. 建议优先恢复

这些改动相对独立、边界清楚，适合拆小分支恢复。

| 模块 | 文件 | 价值 | 建议 |
| --- | --- | --- | --- |
| Artifact ACL | `apps/web/src/server/artifactAccess.ts` | 下载权限按 user/session/execution 校验，符合多人隔离方向 | 优先恢复，但要和当前 `artifacts.ts`、`api/artifacts/[id].ts` 重新适配 |
| 项目串会话保护 | `apps/web/src/server/askPlus/sessionProjectGuard.ts` | 防止切项目后继续访问上个项目 Ask+ 会话 | 优先恢复，配合 API 返回 409 和前端提示 |
| 执行过程展示 | `apps/web/src/utils/askPlusExecutionProgress.ts` | 将 tool log 映射为高层步骤，适合前端展示“我在干嘛” | 优先恢复，但文字要保持通用，不展示私有思维链 |
| 会话运行状态 | `apps/web/src/utils/askPlusSessionStatus.ts` | 区分 runtime 活着和会话任务运行中，避免错误转圈 | 优先恢复，可配合侧边栏小灰圈 |
| 首问草稿和 pending initial | `apps/web/src/utils/askPlusPendingInitial.ts` | 解决新会话首问页面刷新/草稿丢失问题 | 优先恢复，但要先修前端路由，不要引入确认计划逻辑 |
| 模型树搜索 | `apps/web/src/components/sidebar/modeling/ModelTreeModel.ts` | 将模型目录搜索抽成纯函数，容易测试 | 优先恢复，适合小分支 |
| 登录诊断日志 | `apps/web/src/lib/authDiagnostics.ts` | 生产登录问题定位有价值，不记录敏感字段 | 可恢复，先只接入日志，不改变认证主逻辑 |
| CORS 配置解析 | `apps/web/src/lib/cors.ts` | 逻辑很小，适合作为生产登录/cookie 排查辅助 | 可恢复 |
| stale 超时策略 | `apps/web/src/server/askPlus/staleWorkPolicy.ts` | 失败后一直转圈的恢复策略有价值 | 可恢复，但不要立刻接入大队列，先作为纯函数测试 |
| 生产文档 | `docs/LOGGING_AND_DIAGNOSTICS.md`、`docs/MULTIUSER_PRODUCTION_OPTIMIZATION_PLAN.md`、`docs/PRODUCTION_TEST_PLAN.md` | 思路有价值 | 可恢复成文档，不影响运行 |

推荐优先分支：

```text
fix/askplus-session-project-guard
fix/askplus-progress-status
fix/artifact-access-acl
fix/model-tree-search
chore/auth-diagnostics-logging
docs/production-test-plan
```

## 3. 可参考但需要重写

这些改动方向是对的，但代码耦合较重，不能原样恢复。

| 模块 | 文件 | 问题 | 建议 |
| --- | --- | --- | --- |
| Ask+ 消息 API 编排 | `apps/web/src/pages/api/ask-plus/sessions/[id]/messages.ts` | 将能力介绍、计划确认、项目队列、stale 恢复、runtime 执行都塞进单个 API，复杂度过高 | 拆成 `sessionService/messageService/executionQueue/runtimeDispatcher` 后再做 |
| 项目级队列 | `messages.ts` 中 `scheduleAskPlusProjectQueue` 等 | 有项目级队列雏形，但与 API 强耦合，且导致“你好也排队”体验问题 | 只保留“长任务才排队”思路，轻量问答不能进入队列 |
| 引导式确认 | `apps/web/src/server/askPlus/guidance.ts`、`orchestration.ts` | 能减少长任务误触发，但话术和建议问题较固定，用户已经反馈写死感重 | 由 Skill 和通用意图分类驱动，前端只展示结构化 plan |
| Ask+ 前端页 | `apps/web/src/pages/home/ask-plus/[id].tsx` | 执行步骤、队列、plan confirm、pending initial 都混在一个页面里 | 只挑 `draftKey`、状态标签、执行步骤组件，分组件恢复 |
| 专业文档解析 MCP | `apps/askone-mcp-server/src/server.js` | 思路对，但 600+ 行直接加在 server.js，包含 auto install、artifact read、runner code，生产风险大 | 拆成 `tools/document-parse.js`、`artifacts/read.js`、`python/document-parseRunner.py`，先预构建依赖 |
| MCP server auth | `apps/askone-mcp-server/src/server-auth.js`、`apps/goose-manager/src/server-auth.js` | token 校验方向对，但昨天出现过 `MCP token invalid`，需要统一 token 来源 | 先统一 `INTERNAL_MCP_TOKEN` 配置和健康检查，再接入 |
| auth 主逻辑 | `apps/web/src/lib/auth.ts` | 增加签名 cookie、密码 hash、cookie 名变更，方向对但风险大，可能导致登录失败 | 单独开认证分支，先加测试和兼容旧 cookie，再改生产逻辑 |
| 项目切换 API | `apps/web/src/pages/api/projects/*` | 方向对，但需要先定义“切项目不停止项目级 runtime”的规则 | 与 session guard 分开实现 |
| 内部 MCP policy/tool call | `apps/web/src/pages/api/internal/mcp/*` | 工具治理方向对，但和 token、artifact、project context 一起改风险大 | 先做日志和错误结构，再做策略增强 |
| 数据源测试连接 | `apps/web/src/pages/api/config-center/datasources/test-draft.ts` | 功能有价值 | 需要配合 UI 和数据源 credential 安全策略重写 |

## 4. 暂不建议恢复

这些改动要么副作用大，要么已经暴露明显体验问题。

| 模块 | 文件 | 原因 |
| --- | --- | --- |
| 整体恢复 stash | `stash@{0}` | 改动过大，会重新引入昨天的问题 |
| 整体恢复 `messages.ts` | `apps/web/src/pages/api/ask-plus/sessions/[id]/messages.ts` | 单文件承载过多职责，是昨天失控的核心点 |
| 整体恢复 `askone-mcp-server/src/server.js` | `apps/askone-mcp-server/src/server.js` | MCP、专业文档解析、auth、artifact、Python runner 全混在一个文件 |
| 直接恢复 `auth.ts` 全量 | `apps/web/src/lib/auth.ts` | 会影响登录、cookie、用户密码，生产风险高 |
| 直接恢复 Goose runtime Dockerfile 全量 | `apps/goose-runtime/Dockerfile` | 可能导致镜像变大、构建慢、离线依赖不完整 |
| 直接恢复所有 Skill | `apps/goose-runtime/skills/*/SKILL.md` | 部分方向正确，但需要先定义统一数据专家 Skill 结构 |
| 直接恢复推荐问题 | `askPlusSuggestedQuestions.ts`、`guidance.ts` | 用户反馈推荐问题不贴上下文，暂不恢复 |
| 直接恢复队列策略 | `messages.ts` 队列部分 | 会导致轻量问题也排队，影响响应体验 |

## 5. 按业务主题归类

### 5.1 Ask+ 体验

涉及文件：

```text
apps/web/src/pages/home/ask-plus/[id].tsx
apps/web/src/pages/home/ask-plus/index.tsx
apps/web/src/pages/api/ask-plus/sessions/[id]/messages.ts
apps/web/src/pages/api/ask-plus/sessions/[id]/index.ts
apps/web/src/utils/askPlusExecutionProgress.ts
apps/web/src/utils/askPlusSessionStatus.ts
apps/web/src/utils/askPlusPendingInitial.ts
apps/web/src/server/askPlus/sessionProjectGuard.ts
apps/web/src/server/askPlus/staleWork*.ts
```

可用部分：

- 执行步骤高层展示。
- 会话运行中/排队/失败状态判断。
- 首问 pending 和草稿保留。
- 项目不匹配保护。
- stale 任务恢复策略。

不建议恢复：

- 确认计划整套流程。
- 项目队列整套流程。
- 推荐问题自动注入。

### 5.2 权限和登录

涉及文件：

```text
apps/web/src/lib/auth.ts
apps/web/src/lib/authDiagnostics.ts
apps/web/src/lib/cors.ts
apps/web/src/lib/internalAuth.ts
apps/web/src/pages/api/auth/login.ts
apps/web/src/pages/api/auth/logout.ts
apps/web/src/middleware.ts
```

可用部分：

- 诊断日志。
- CORS origin 校验。
- 内部 token 常量时间比较。
- 密码 hash 的思路。

不建议恢复：

- 一次性替换 session cookie 名称。
- 一次性要求生产必须配置 `AUTH_SESSION_SECRET`。
- 在未迁移老 cookie 前直接切换认证格式。

### 5.3 MCP / 专业文档解析 / 工具

涉及文件：

```text
apps/askone-mcp-server/src/server.js
apps/askone-mcp-server/src/server-auth.js
apps/askone-mcp-server/python-requirements.txt
apps/askone-mcp-server/Dockerfile
apps/goose-runtime/Dockerfile
apps/web/src/pages/api/internal/mcp/*
```

可用部分：

- Python/PPT/专业文档解析 工具不主动生成产物的提示约束。
- outputDir 加 sessionId/executionId 隔离。
- 专业文档解析 中间产物默认 internal。
- markdown/json/pdf mime type 识别。

不建议恢复：

- 专业文档解析 auto install。
- 把 专业文档解析 runner 以长字符串塞进 `server.js`。
- MCP token 改动和工具改动同时恢复。

### 5.4 数据源、模型、配置中心

涉及文件：

```text
apps/web/src/components/pages/setup/*
apps/web/src/components/sidebar/modeling/ModelTree.tsx
apps/web/src/components/sidebar/modeling/ModelTreeModel.ts
apps/web/src/pages/settings/datasources.tsx
apps/web/src/pages/api/config-center/*
apps/web/src/components/settings/*
```

可用部分：

- 模型树搜索纯函数。
- 数据源测试连接草稿接口思路。
- 配置中心 UI 精简思路。

不建议恢复：

- 大范围 UI 风格一次性修改。
- 配置中心 auth、LLM、datasource、project knowledge 混合修改。

## 6. 建议恢复顺序

第一批：低风险、马上提升体验。

```text
1. fix/model-tree-search
2. fix/askplus-session-status
3. fix/askplus-execution-progress
4. fix/askplus-pending-draft
```

第二批：生产安全和多人隔离。

```text
5. fix/askplus-session-project-guard
6. fix/artifact-access-acl
7. chore/auth-diagnostics-logging
8. fix/internal-token-consistency
```

第三批：长任务和工具能力。

```text
9. feat/askplus-stale-work-recovery
10. feat/mcp-tool-output-isolation
11. feat/mcp-document-parse-tool-split
12. feat/goose-runtime-document-parse-prebuild
```

第四批：Skill 和 Ask+ 编排。

```text
13. feat/skill-data-expert-v2
14. feat/askplus-lightweight-intent-routing
15. feat/askplus-confirmed-plan-for-long-tasks
```

## 7. 推荐取回方式

不要执行：

```bash
git stash apply stash@{0}
```

建议每次只取一个文件或一个模块：

```bash
git checkout 'stash@{0}^3' -- apps/web/src/utils/askPlusSessionStatus.ts
git checkout 'stash@{0}^3' -- apps/web/src/utils/askPlusSessionStatus.test.ts
git add -p
git commit -m "fix: derive ask plus session running status"
```

对于跟踪文件中的部分改动，优先用 diff 人工挑选：

```bash
git diff master 'stash@{0}' -- apps/web/src/pages/home/ask-plus/[id].tsx
```

只恢复必要代码块，不整文件覆盖。

## 8. 总体判断

昨天的代码不是完全不能用，问题在于它们被一次性堆在一起了。

可直接利用的主要是“纯函数、小模块、测试、文档、状态判断、权限判断”。

需要重写的是“长任务编排、队列、专业文档解析 工具、认证主逻辑、Ask+ 消息 API”。

不建议恢复的是“整批 stash、整文件大覆盖、写死话术、轻量问题排队、专业文档解析 运行时 auto install”。
