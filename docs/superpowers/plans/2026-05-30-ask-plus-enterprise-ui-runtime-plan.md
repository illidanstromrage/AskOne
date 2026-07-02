# Ask+ Enterprise Runtime and UI Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring Ask and Ask+ to enterprise-grade reliability, tool artifact closure, concurrent runtime capacity, and a unified Figma-led product UI.

**Architecture:** Split Ask+ into explicit execution lanes: session state, runtime lease, tool routing, artifact registration, and UI rendering. Keep Ask as the fast SQL/chart/report-card path, and make Ask+ the long-running analyst path with deterministic MCP, Skill, Python, PPT, Excel, Word, chart, and ML artifact contracts.

**Tech Stack:** Next.js, React, Ant Design, styled-components, Postgres, Docker Compose, Goose ACP, AskOne MCP server, Figma design system.

---

## Current Findings

- Ask+ currently blocks concurrent conversations per project because `apps/web/src/pages/api/ask-plus/sessions/[id]/messages.ts` keeps both a `sessionId` lock and a `runtimeKey` lock. The `runtimeKey` lock produces the user-visible error: `当前项目的 Goose runtime 正在执行另一个 Ask+ 会话，请稍后再试`.
- Stale recovery only clears work older than `ASK_PLUS_RUNNING_STALE_MS` and cannot distinguish a legitimately long PPT run from a stuck process without better lease heartbeats and process-level evidence.
- `PPTX 快速` and `PPTX 高质量` currently both route through Goose plus the `askdata.python` MCP server. The selected engine is passed in `x-askdata-ppt-engine`, but there is not yet a separate enforceable `ppt-master` tool execution adapter in the MCP loop.
- The `+` menu was exposing implementation labels and disabled external MCP, which made the UI noisy. The immediate UI patch hides disabled tools and renames PPT choices to user-facing labels.
- Tool evidence already exists in `tool_execution_log`, but the UI does not yet present enough proof: selected engine, routed provider, artifact ids, failures, runtime container, timings, and retries.

## Target Product Principles

- Ask and Ask+ should look like one product: same conversation grammar, same file cards, same error style, same progress language.
- Ask remains fast and bounded: SQL, chart, conclusion, report card, upgrade to Ask+.
- Ask+ is allowed to be slower but must be explicit: plan, tool calls, artifacts, evidence, cancellation, retry, and download.
- Every generated file must end as a registered artifact with a visible file card. No `/tmp` or container path is acceptable as a user-facing download.
- Figma is the source of UI structure: tokens, components, page layouts, empty states, loading states, artifact cards, and runtime evidence panels.

## Task 1: Fix Ask+ Concurrency Model

**Files:**
- Modify: `apps/web/src/pages/api/ask-plus/sessions/[id]/messages.ts`
- Modify: `apps/web/src/server/askPlus/runtime.ts`
- Create: `apps/web/src/server/askPlus/runtimeLease.ts`
- Test: `apps/web/src/pages/api/ask-plus/sessions/[id]/messages.test.ts`
- Test: `apps/web/src/server/askPlus/runtimeLease.test.ts`

- [ ] **Step 1: Write runtime lease tests**

```ts
test('allows two different Ask+ sessions when runtime pool has capacity', async () => {
  const leaseA = await acquireRuntimeLease({ sessionId: 's1', runtimeKey: 'rk-a', projectId: 23, maxConcurrent: 2 });
  const leaseB = await acquireRuntimeLease({ sessionId: 's2', runtimeKey: 'rk-b', projectId: 23, maxConcurrent: 2 });
  expect(leaseA.allowed).toBe(true);
  expect(leaseB.allowed).toBe(true);
});

test('blocks duplicate messages in the same Ask+ session', async () => {
  await acquireRuntimeLease({ sessionId: 's1', runtimeKey: 'rk-a', projectId: 23, maxConcurrent: 2 });
  const duplicate = await acquireRuntimeLease({ sessionId: 's1', runtimeKey: 'rk-a', projectId: 23, maxConcurrent: 2 });
  expect(duplicate.allowed).toBe(false);
  expect(duplicate.reason).toBe('session_busy');
});
```

- [ ] **Step 2: Replace global runtime lock**

Remove the project-wide `askPlusRuntimeJobs.has(runtimeKey)` gate from the API handler. Keep session-level de-duplication, but allocate per-session runtime keys when concurrency is enabled.

```ts
const concurrency = Number(process.env.ASK_PLUS_PROJECT_CONCURRENCY || 2);
const lease = await acquireRuntimeLease({
  sessionId,
  projectId,
  userId: user.userId,
  runtimeKey,
  maxConcurrent: concurrency,
});
if (!lease.allowed) {
  res.status(409).json({ error: lease.userMessage });
  return;
}
```

- [ ] **Step 3: Add release and stale cleanup**

Release the lease in `finally`, and mark stale leases failed when heartbeat age exceeds the configured threshold.

- [ ] **Step 4: Verify**

Run:

```bash
yarn jest src/server/askPlus/runtimeLease.test.ts src/pages/api/ask-plus/sessions/[id]/messages.test.ts --runInBand
```

Expected: both tests pass, and two Ask+ sessions can run in parallel while duplicate submission in one session is blocked.

## Task 2: Make PPTX Fast and PPTX High Quality Truly Different

**Files:**
- Modify: `apps/askone-mcp-server/src/server.js`
- Modify: `apps/web/src/server/askPlus/runtimeMcpServers.ts`
- Modify: `apps/web/src/server/runtimeTools/pptMasterAdapter.ts`
- Create: `apps/web/src/server/runtimeTools/pptEngineRouter.ts`
- Test: `apps/askone-mcp-server/src/server.test.js`
- Test: `apps/web/src/server/runtimeTools/pptEngineRouter.test.ts`

- [ ] **Step 1: Define engine contracts**

```ts
export type PptEngineRoute =
  | { engine: 'python-pptx'; toolName: 'askone__python'; provider: 'python-pptx'; requiresArtifact: true }
  | { engine: 'ppt-master'; toolName: 'presentation.deck'; provider: 'ppt-master'; requiresArtifact: true };
```

- [ ] **Step 2: Route `python-pptx` to Python sandbox**

The model can use `askone__python`, but the prompt and tool metadata must say it is the fast path and must write `.pptx` to `ASKDATA_OUTPUT_DIR`.

- [ ] **Step 3: Route `ppt-master` to presentation adapter**

Expose a dedicated `presentation.deck` callable path or wrap it through AskOne MCP so tool logs show `presentation.deck`, not just `askone__python`.

- [ ] **Step 4: Add evidence fields**

Every PPT artifact should store:

```json
{
  "pptEngine": "ppt-master",
  "provider": "ppt-master",
  "toolName": "presentation.deck",
  "artifactId": "art_xxx",
  "filename": "xxx.pptx"
}
```

- [ ] **Step 5: Verify**

Run two prompts:

```text
请使用 PPTX 快速做一个 5 页股票分析 PPT
请使用 PPTX 高质量做一个 5 页股票分析 PPT
```

Expected: both return downloadable `.pptx` cards, and tool evidence shows different provider paths.

## Task 3: Tool, MCP, Skill, and Artifact Closure Test Matrix

**Files:**
- Create: `scripts/askplus-enterprise-smoke.ts`
- Create: `docs/qa/askplus-enterprise-test-matrix.md`
- Modify: `package.json`

- [ ] **Step 1: Add smoke cases**

Cover:

- SQL data lookup
- line chart from `daily_prices`
- PPTX fast
- PPTX high quality
- Excel workbook
- Word report
- Python calculation
- ML-style regression or clustering
- attachment analysis
- external MCP disabled/enabled behavior
- cancellation
- retry after failure
- two parallel sessions

- [ ] **Step 2: Assert artifact closure**

Each file-producing case must assert:

```ts
expect(artifact.downloadUrl).toMatch(/^\/api\/artifacts\//);
expect(artifact.filename).toMatch(/\.(pptx|xlsx|docx|svg|png|csv)$/);
expect(message.content).not.toContain('/tmp/');
```

- [ ] **Step 3: Add command**

```json
{
  "scripts": {
    "smoke:askplus-enterprise": "tsx scripts/askplus-enterprise-smoke.ts"
  }
}
```

## Task 4: Runtime Pool, Container Performance, and Observability

**Files:**
- Modify: `apps/goose-manager/src/server.js`
- Modify: `apps/web/src/server/askPlus/runtimeReadiness.ts`
- Modify: `apps/web/src/pages/digital-employees.tsx`
- Modify: `apps/web/src/components/pages/home/result/ResultRuntimeSnapshot.tsx`

- [ ] **Step 1: Add pool metrics**

Track cold start, warm reuse, queue wait, active session count, memory, CPU, and last heartbeat.

- [ ] **Step 2: Add prewarm policy**

Keep one warm runtime per active project and allow burst capacity up to `ASK_PLUS_PROJECT_CONCURRENCY`.

- [ ] **Step 3: Add user-facing evidence**

In Ask+ answer evidence, show:

- runtime container
- selected tools
- started time
- duration
- artifact count
- failed tool calls
- retry suggestion

## Task 5: Figma-Led UI Rebuild

**Files:**
- Create: `docs/design/askone-enterprise-figma-brief.md`
- Create: Figma design file: `AskOne Enterprise UI Rebuild`
- Modify after design approval: shared layout/components under `apps/web/src/components`

- [ ] **Step 1: Create Figma brief**

Include these screens:

- Ask fast question page
- Ask+ analyst page
- unified conversation with right-aligned user bubbles
- `+` capability menu
- artifact cards
- runtime evidence drawer
- dashboard/report cards
- config center
- digital employees/runtime management
- error, loading, empty, permission, and mobile states

- [ ] **Step 2: Build tokens**

Define:

- color roles: background, surface, border, text, muted, primary, success, warning, danger
- spacing: 4, 8, 12, 16, 24, 32
- radius: 4, 6, 8
- typography: page title, section title, body, metadata, code
- shadows: only for overlays and active composer

- [ ] **Step 3: Build core components**

Figma components:

- AppShell
- Sidebar
- ConversationMessage
- Composer
- CapabilityMenu
- ToolEvidence
- ArtifactCard
- ResultTabs
- DataTable
- RuntimeStatus
- SettingsForm

- [ ] **Step 4: Capture current app into Figma**

Use Figma capture on:

```text
http://localhost:3000/home
http://localhost:3000/home/ask-plus/<session-id>
http://localhost:3000/settings
http://localhost:3000/digital-employees
```

- [ ] **Step 5: Redesign and implement by component**

Implement from Figma in this order:

1. tokens and shell
2. sidebar and navigation
3. Ask/Ask+ conversation grammar
4. composer and capability menu
5. artifact/evidence cards
6. settings and runtime pages

## Task 6: Acceptance Gates

- [ ] Ask can answer `查看 askdata_pg.stock_demo.daily_prices 的前 10 条数据` with SQL, table, chart/conclusion when appropriate.
- [ ] Ask+ can answer capability questions without invoking unrelated SQL.
- [ ] Ask+ can create chart, PPTX, Excel, Word, and Python analysis artifacts with direct download cards.
- [ ] Two Ask+ sessions in the same project can execute concurrently up to configured capacity.
- [ ] PPTX fast and PPTX high quality show different provider evidence.
- [ ] Cancelling a run clears active state and allows the next run.
- [ ] Stale failed runs are recoverable without waiting 30 minutes in normal UI.
- [ ] No answer exposes `/tmp`, `/workspace`, container paths, or developer/shell fallback.
- [ ] Figma design and implemented UI match on desktop and mobile screenshots.

