# 智能问数可试用验收流

## 1. 目标

本验收流用于判断当前项目是否已经具备“可测试、可试用”的智能问数闭环。

闭环不是只看某个页面能不能回答，而是检查完整链路：

```text
快速问数
  -> 升级分析助手
  -> 分析助手调用工具
  -> 生成可下载产物
  -> 配置中心可追踪执行、工具和产物
```

## 2. 验收节点

### 2.1 快速问数执行

通过条件：

```text
当前项目存在 FAST_ASK 类型的 ask_execution。
执行记录包含 threadResponseId、status、inputContext、outputArtifacts。
```

意义：

```text
证明普通问数不是纯页面状态，而是进入统一执行记录体系。
```

### 2.2 升级上下文

通过条件：

```text
从快速问数点击“转为分析助手”后，Ask+ 初始用户消息包含 artifacts.upgradeContext。
upgradeContext.source = fast_ask。
upgradeContext.latestResponse 包含 responseId、question、sql、answer/chart 状态等结构化上下文。
```

意义：

```text
证明分析助手不是重新开始聊天，而是继承快速问数上下文。
```

### 2.3 分析助手执行

通过条件：

```text
当前项目存在 ANALYST 类型的 ask_execution。
Ask+ 消息接口能返回 execution 状态、执行 ID、trace、耗时和错误信息。
```

意义：

```text
证明复杂分析进入统一执行、审计和诊断体系。
```

### 2.4 工具与产物

通过条件：

```text
分析助手执行后存在 tool_execution_log，或存在 artifact。
生成的文件通过 /api/artifacts/{id} 下载。
Ask+ 页面展示产物和工具调用摘要。
```

意义：

```text
证明 Word、Excel、PPT、图片等工具输出可以被统一纳管。
```

### 2.5 配置中心可追踪

通过条件：

```text
配置中心项目总览显示“问数验收流 x/5 通过”。
/api/config-center/ask-acceptance 返回每个验收节点的 PASS/MISSING。
/api/config-center/executions 返回最近执行、工具日志和产物统计。
```

意义：

```text
证明管理员可以从治理后台判断当前项目是否可试用。
```

## 3. 验收接口

```text
GET /api/config-center/ask-acceptance
```

返回结构：

```text
summary:
  total
  passed
  missing
  ready
  status

checks:
  快速问数执行
  升级上下文
  分析助手执行
  工具与产物
  配置中心可追踪
```

配置中心项目总览会读取该接口，并展示：

```text
问数验收流：
  x/5 通过

展开详情：
  每个节点的通过/待补齐状态
  当前命中的 execution、session、message、artifact 或缺口说明
  待补齐节点的下一步动作
```

## 4. 手工测试步骤

```text
1. 进入问数工作台，使用快速问数问一个当前项目能回答的问题。
2. 等待 SQL、结论或图表完成。
3. 点击“转为分析助手”。
4. 在分析助手里追问：请基于上面的结果生成一个可下载的分析文件。
5. 等待执行完成，确认页面出现执行详情、工具调用和下载按钮。
6. 打开配置中心 -> 项目总览。
7. 查看“问数验收流”是否达到 5/5。
```

快速问数页面顶部会显示最近一次 FAST_ASK execution 的状态、trace 和耗时；分析助手消息会显示 ANALYST execution 的状态、trace、工具次数和产物数。两边信息都能和配置中心验收详情对应起来。

## 5. 当前边界

```text
验收流先检查链路闭环，不承诺每个问题都能生成高质量答案。
工具与产物节点允许 tool_execution_log 或 artifact 任一存在，后续会收紧为必须有结构化工具日志。
快速问数和分析助手底层 executor 仍未完全统一为同一 conversation 表，这是后续企业级演进任务。
```

## 6. 本地跑测记录

2026-05-24 已在本地 Postgres 跑通过一组验收样本数据：

```text
projectId:
  23

threadId:
  41

threadResponseId:
  61

askPlusSessionId:
  apx_mpju8lkm_l1dporl1

FAST_ASK execution:
  aex_accept_fast_41

ANALYST execution:
  aex_accept_analyst_41

toolExecutionLog:
  tel_accept_41

artifact:
  art_accept_report_41
```

验证结果：

```text
GET /api/config-center/ask-acceptance
  summary.status = READY
  summary.passed = 5
  summary.total = 5

GET /api/artifacts/art_accept_report_41
  200 text/plain
```

注意：

```text
当前 Docker Web 容器如果还是旧构建，新增接口会返回 404。
生产/容器验证前，需要重建并重启 Web 镜像，让新增 API route 进入运行时。
2026-05-24 已重建 web 和 goose-manager，localhost:3000 已切到新代码。
宿主机 127.0.0.1:3000 可能被其他本机服务占用；本项目访问地址统一使用 http://localhost:3000。
```

清理验收样本数据时，可以按以下 ID 精确删除：

```sql
delete from artifact where id = 'art_accept_report_41';
delete from tool_execution_log where id = 'tel_accept_41';
delete from ask_execution where id in ('aex_accept_fast_41', 'aex_accept_analyst_41');
delete from ask_plus_message where id in ('apm_accept_upgrade_41', 'apm_accept_assistant_41');
delete from ask_plus_session where id = 'apx_mpju8lkm_l1dporl1';
delete from thread where id = 41;
```
