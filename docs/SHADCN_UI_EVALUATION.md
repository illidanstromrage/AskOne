# Shadcn UI 前端重构评估

## 1. 当前前端现状

`apps/web` 当前是：

- Next.js 14 Pages Router。
- React 18。
- Ant Design 4.20.4。
- Less + `next-with-less`。
- styled-components。
- Apollo Client。
- 大量现有业务组件和样式覆盖。

当前没有在 `apps/web` 下发现 shadcn 常见初始化产物：

- `components.json`
- `tailwind.config.*`
- `src/components/ui/*`

说明你执行的 `npx shadcn@latest init` 可能不在该目录，或者没有成功写入当前整合平台。

## 2. 能否用 Shadcn UI 重构

可以，但不建议一次性替换 Ant Design。

原因：

- 现有 UI 深度依赖 Ant Design 组件、Less 变量和定制样式。
- shadcn 依赖 Tailwind CSS 和 Radix primitives，样式体系与 Less/AntD 不同。
- 一次性替换会影响表单、表格、Modal、Select、DatePicker、Upload、Layout 等核心交互，风险很高。
- 当前最重要的是后端架构解耦，前端重构应并行但隔离推进。

## 3. 推荐迁移策略

采用“新页面/新模块 shadcn，旧页面保留 AntD”的渐进策略。

Phase 1：基础接入

- 在 `apps/web` 正确初始化 Tailwind + shadcn。
- 建立 `src/components/ui`。
- 建立设计 token：颜色、圆角、阴影、字体、spacing。
- 保留 AntD，不删除 Less。
- 只在新组件中使用 shadcn。

Phase 2：重构壳层

- 重构登录/设置/空状态/错误页/帮助页。
- 重构 Dashboard shell、Sidebar、Topbar。
- 保留复杂数据组件仍使用 AntD。

Phase 3：重构问数核心体验

- Ask 输入框。
- 问答消息流。
- SQL result panel。
- Chart panel。
- Thread sidebar。

Phase 4：替换复杂组件

- Table。
- Form。
- Select。
- Modal。
- Date/Time picker。
- Data source onboarding。

这一步成本最高，应最后做。

## 4. 风险

- AntD CSS 和 Tailwind preflight 可能冲突。
- `next-with-less` 与 Tailwind PostCSS 需要仔细配置。
- shadcn 默认更适合 App Router，但 Pages Router 也能用。
- 如果继续 React 18，部分最新 shadcn 示例可能需要调整。
- 表格/复杂表单能力不如 AntD 开箱即用，需要更多业务封装。

## 5. 推荐落地方式

先创建独立前端设计系统目录：

```text
apps/web/src/components/ui/       # shadcn generated components
apps/web/src/components/app/      # 平台级组合组件
apps/web/src/styles/tailwind.css  # Tailwind 入口
```

保留：

```text
src/styles/*.less
src/import/antd.ts
next-with-less
```

新增：

```text
tailwind.config.ts
postcss.config.js
components.json
src/lib/utils.ts
```

## 6. 结论

Shadcn UI 适合用于未来 Data Agent 平台的新体验，尤其是：

- Chat/Agent 工作台。
- Tool call timeline。
- SQL/Chart 卡片。
- Workflow task panel。
- Settings/Prompt/Memory 管理界面。

不建议短期全面替换 AntD。最佳路线是“新 Agent 工作台用 shadcn，旧 GenBI 功能继续 AntD”，等 Agent 工作台成熟后再逐步替换公共组件。
