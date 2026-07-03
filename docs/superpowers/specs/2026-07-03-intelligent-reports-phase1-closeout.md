# 智能报表 Phase 1 收口说明

## 当前完成范围

当前 AskOne 已具备智能报表 Phase 1 的最小可用闭环：

1. 独立页面 `/home/reports`
2. 自然语言生成 SQL
3. SQL 二次编辑
4. 只读预览数据
5. 创建 Superset chart / dashboard
6. Goose trace 在智能报表页展示并可折叠
7. 智能报表会话进入 Ask+ 列表、详情页并可回放
8. Superset MCP 工具接入 AskOne / Goose 调用链

## 本轮补齐内容

### 1. 项目级 Superset 目标配置入口

配置入口位于：

- `设置 -> 项目运行绑定`

每个项目新增三项：

- `Dataset ID`
- `Database ID`
- `Dataset Name`（可选）

配置写入现有 `project` config 的 `superset` 字段，不新增数据库 schema。

### 2. 智能报表 create 的有效解析优先级

当前 create 链路解析 Superset target 的顺序为：

1. 显式请求参数
2. 项目运行绑定中的 `superset`
3. datasource config 中的 `superset`
4. 环境变量 `SUPERSET_DATASET_ID / SUPERSET_DATABASE_ID`

这保证了测试数据源与未来正式项目数据源走同一条解析链路。

### 3. 真实数据源联调入口

联调建议入口：

1. 在 `设置 -> 项目运行绑定` 为目标项目填入 Superset target
2. 在 `设置 -> 项目上线自检` 查看 `Superset 报表目标` 检查项
3. 回到 `/home/reports` 切换到对应项目
4. 依次执行：
   - 生成 SQL
   - 预览数据
   - 创建图表/报表
5. 在 Ask+ 详情页回放 trace 与结果

## Phase 1 完成定义

满足下面三条即可认为 Phase 1 可以收口，转向其他开发：

1. 至少一个真实 AskOne 项目已在“项目运行绑定”中配置 Superset target
2. 至少一个真实项目在 `/home/reports` 上完成一次成功 create
3. Ask+ 详情页可回放该次智能报表会话

## 当前仍可延后的内容

以下内容不阻塞 Phase 1 收口：

- AI 修改已有报表
- `superset.chart.update`
- `superset.dashboard.update_layout`
- `superset.dashboard.clone_and_patch`
- virtual dataset 自动创建
- 更完整的浏览器级 smoke 自动化
- create 后更细的图表编辑面板

## 建议的真实联调样例

优先用下面两类项目验证：

1. 你当前本地准备好的测试 datasource 项目
2. `dwzq_warehouse` 对应项目（即使当前无数据，也保留配置兼容）

单次联调建议记录：

- 项目名
- datasource key
- datasetId / databaseId
- 自然语言问题
- 生成 SQL
- 预览是否返回非空
- create 是否成功
- Ask+ 回放是否正常

## 结论

到这一步，智能报表已经从“技术试验”进入“可收口的第一阶段能力”：

- 可以继续开发别的模块
- 后续回来时，优先补真实项目验收与 P1/P2 报表编辑能力
