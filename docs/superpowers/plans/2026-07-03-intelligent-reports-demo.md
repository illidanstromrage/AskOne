# Intelligent Reports Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first independent AskOne intelligent reports page that generates editable SQL, previews it through AskOne, and creates Superset chart/dashboard resources.

**Architecture:** Keep the feature isolated under `/home/reports` and `/api/intelligent-reports/*`. Reuse AskOne MCP tools for metadata and SQL preview, add a small Superset adapter for P0 resource creation, and avoid schema changes.

**Tech Stack:** Next.js pages router, React, Ant Design, styled-components, existing AskOne MCP tool calls, axios, Jest.

---

### Task 1: Superset Adapter

**Files:**

- Create: `apps/web/src/server/intelligentReports/supersetTools.ts`
- Test: `apps/web/src/server/intelligentReports/supersetTools.test.ts`

- [ ] Write tests for config errors, read-only SQL validation, and URL joining.
- [ ] Implement minimal Superset auth, chart creation, dashboard creation, dashboard add chart, and orchestration helpers.
- [ ] Run `yarn jest src/server/intelligentReports/supersetTools.test.ts`.

### Task 2: SQL Generation Service

**Files:**

- Create: `apps/web/src/server/intelligentReports/sqlGeneration.ts`
- Test: `apps/web/src/server/intelligentReports/sqlGeneration.test.ts`

- [ ] Write tests for extracting JSON SQL from LLM output and rejecting missing SQL.
- [ ] Implement LLM config read using existing platform config style and OpenAI-compatible chat completions.
- [ ] Run `yarn jest src/server/intelligentReports/sqlGeneration.test.ts`.

### Task 3: API Routes

**Files:**

- Create: `apps/web/src/pages/api/intelligent-reports/sql/generate.ts`
- Create: `apps/web/src/pages/api/intelligent-reports/sql/preview.ts`
- Create: `apps/web/src/pages/api/intelligent-reports/superset/create.ts`

- [ ] Add session/project access checks using existing `getSessionFromRequest`, `getDefaultProjectId`, and `canAccessProject`.
- [ ] Wire SQL generation to metadata/business_terms/sql_examples MCP calls.
- [ ] Wire SQL preview to `askdata.query`.
- [ ] Wire Superset creation to the adapter.

### Task 4: Page And Navigation

**Files:**

- Create: `apps/web/src/pages/home/reports.tsx`
- Modify: `apps/web/src/utils/enum/path.ts`
- Modify: `apps/web/src/lib/functionalModules.ts`
- Modify: `apps/web/src/components/sidebar/Home.tsx`

- [ ] Add `Path.HomeReports`.
- [ ] Treat `/home/reports` as the `ask` functional module.
- [ ] Add a sidebar link labelled “智能报表”.
- [ ] Build the page with prompt input, SQL textarea, preview table, chart controls, and Superset result links.

### Task 5: Verification

**Files:**

- Existing test and build scripts.

- [ ] Run focused Jest tests for the new service files.
- [ ] Run `yarn lint`.
- [ ] Start local dev server with `yarn dev`.
- [ ] Share the local URL `/home/reports`.
