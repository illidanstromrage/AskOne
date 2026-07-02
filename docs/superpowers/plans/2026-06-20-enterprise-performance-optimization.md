# Enterprise Performance Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an enterprise-grade performance program for AskOne so route transitions, first-page readiness, and API latency are measured, optimized, and protected from regression before the platform is rolled out to many users.

**Architecture:** Start with measurement, not guesses: add request timing, browser route timing, baseline Playwright traces, and API latency budgets. Then reduce the main systemic costs: duplicate auth/project/permission reads, page fan-out, blocking health checks, unbounded sidebar/session lists, repeated metadata calls, and oversized frontend bundles. Finish by adding CI gates, dashboards, and operational SLOs so performance does not decay.

**Tech Stack:** Next.js Pages Router, React 18, Apollo Client/Server, Knex, Jest/ts-jest, Playwright, existing `withApiRequestContext`, existing `requestContext` AsyncLocalStorage, existing docs/runbook structure.

---

## Current Evidence And Working Hypotheses

Observed symptoms:
- Multiple pages show long skeleton/loading states, not only the Ask+ page.
- Configuration Center `SystemOverviewPanel` waits for several APIs before removing skeleton.
- Header, permission guard, sidebar, settings, and runtime views each trigger separate API calls after navigation.

Code-level evidence:
- `apps/web/src/components/settings/index.tsx` has system overview fan-out to `/api/config-center/status`, `/api/projects`, `/api/config-center/llms`, `/api/ask-plus/runtimes`, and `/api/config-center/executions`.
- `apps/web/src/lib/platformStatus.ts` probes AI, metadata, Goose, and Goose Manager health.
- `apps/web/src/pages/api/ask-plus/runtimes.ts` calls Goose Manager `/sessions` and `/health`.
- `apps/web/src/lib/projects.ts`, `apps/web/src/lib/authorization.ts`, `/api/projects`, `/api/auth/me`, and many config-center APIs repeatedly compute current project and permissions.
- `apps/web/src/components/settings/index.tsx` is a large multi-panel component and is a likely bundle/render hotspot.

Enterprise target budgets:
- Warm route transition usable state: p95 <= 700 ms.
- Cold first authenticated page usable state: p95 <= 1500 ms.
- API p95 for internal DB-backed GETs: <= 300 ms.
- API p95 for external-service aggregate GETs: <= 800 ms with stale/cache fallback.
- No single health check may block a page skeleton for more than 1500 ms.
- Sidebar/session/thread data should never block primary page content.

## File Structure

Create or modify these files during implementation:

- Create `apps/web/src/lib/performance/serverTiming.ts`: server-side timing helpers, normalized route labels, response headers, structured logs.
- Create `apps/web/src/lib/performance/serverTiming.test.ts`: unit tests for timing helpers.
- Modify `apps/web/src/lib/apiRequestContext.ts`: wrap API handlers with timing and request context.
- Modify `apps/web/src/pages/api/graphql.ts`: record GraphQL request timing and resolver operation name.
- Create `apps/web/src/utils/performance/clientRouteTiming.ts`: client-side route timing, page-ready marks, slow-route console diagnostics in development.
- Create `apps/web/src/utils/performance/clientRouteTiming.test.ts`: unit tests for route timing helpers.
- Modify `apps/web/src/pages/_app.tsx`: install client route timing once.
- Create `apps/web/e2e/specs/performance.spec.ts`: Playwright baseline route and API timing capture.
- Create `apps/web/src/lib/accessSnapshot.ts`: short-TTL per-user access snapshot for projects, member config, project config, and functional modules.
- Create `apps/web/src/lib/accessSnapshot.test.ts`: dedupe/cache/invalidation tests.
- Modify `apps/web/src/lib/projects.ts`: read accessible/default project from access snapshot.
- Modify `apps/web/src/lib/authorization.ts`: read member/project permissions from access snapshot where safe.
- Create `apps/web/src/pages/api/app-context.ts`: one authenticated bootstrap endpoint for user, current project, projects, modules, and user config.
- Modify `apps/web/src/hooks/useGlobalConfig.tsx`, `apps/web/src/components/HeaderBar.tsx`, and `apps/web/src/components/FunctionalModuleGuard.tsx`: consume app context instead of issuing overlapping requests.
- Create `apps/web/src/hooks/useAppContext.tsx`: client cache and invalidation for app context.
- Create `apps/web/src/pages/api/config-center/overview.ts`: aggregated system overview endpoint.
- Modify `apps/web/src/components/settings/index.tsx`: use overview endpoint and split Runtime data into progressive/background refresh.
- Create `apps/web/src/server/externalServicePolicy.ts`: timeout, TTL cache, stale fallback, and circuit-breaker utilities.
- Create `apps/web/src/server/externalServicePolicy.test.ts`: behavior tests.
- Modify `apps/web/src/lib/platformStatus.ts` and `apps/web/src/pages/api/ask-plus/runtimes.ts`: use external service policy.
- Modify `apps/web/src/hooks/useHomeSidebar.tsx`: make sidebar data non-blocking and paginated.
- Modify `apps/web/src/pages/api/ask-plus/sessions/index.ts`: add `limit`, `cursor`, and list summary mode.
- Modify GraphQL thread list query/service in `apps/web/src/apollo/server/services/askingService.ts`: add bounded sidebar list query or ensure existing `threads` query is limited for sidebar use.
- Create migration `apps/web/migrations/YYYYMMDDHHMMSS_add_performance_indexes.js`: indexes for common dashboard/sidebar/runtime queries.
- Split `apps/web/src/components/settings/index.tsx` into `apps/web/src/components/settings/panels/*.tsx` where safe, using dynamic import for inactive panels.
- Create `apps/web/scripts/perf-budget-smoke.js`: local and CI script for route/API budgets.
- Modify `apps/web/package.json`: add `perf:baseline` and `perf:budget`.
- Update `docs/OBSERVABILITY_RUNBOOK.md`: SLOs, interpretation, and emergency triage.

---

### Task 1: Add Server API Timing Instrumentation

**Files:**
- Create: `apps/web/src/lib/performance/serverTiming.ts`
- Create: `apps/web/src/lib/performance/serverTiming.test.ts`
- Modify: `apps/web/src/lib/apiRequestContext.ts`
- Modify: `apps/web/src/pages/api/graphql.ts`

- [ ] **Step 1: Write failing tests for server timing helpers**

Create `apps/web/src/lib/performance/serverTiming.test.ts`:

```ts
import {
  formatDurationMs,
  normalizeApiPathForMetrics,
  createServerTimer,
} from './serverTiming';

describe('server timing helpers', () => {
  test('normalizes dynamic API paths for low-cardinality metrics', () => {
    expect(normalizeApiPathForMetrics('/api/ask-plus/sessions/apx_123/messages')).toBe(
      '/api/ask-plus/sessions/:id/messages',
    );
    expect(normalizeApiPathForMetrics('/api/artifacts/art_123?download=1')).toBe(
      '/api/artifacts/:id',
    );
  });

  test('formats durations as whole milliseconds', () => {
    expect(formatDurationMs(12.4)).toBe(12);
    expect(formatDurationMs(12.6)).toBe(13);
  });

  test('creates a timer that reports elapsed milliseconds', () => {
    let now = 1000;
    const timer = createServerTimer({ now: () => now });
    now = 1248.2;
    expect(timer.elapsedMs()).toBe(248);
  });
});
```

- [ ] **Step 2: Run test and verify RED**

Run:

```bash
cd apps/web
yarn test src/lib/performance/serverTiming.test.ts --runInBand
```

Expected: FAIL because `serverTiming.ts` does not exist.

- [ ] **Step 3: Implement timing helper**

Create `apps/web/src/lib/performance/serverTiming.ts`:

```ts
type TimerOptions = {
  now?: () => number;
};

const DYNAMIC_SEGMENT_PATTERN =
  /\/(?:apx|apm|art|req|thread|dashboard|runtime|[a-f0-9]{8,})[_a-zA-Z0-9-]*/g;

export const formatDurationMs = (value: number) =>
  Math.max(0, Math.round(value || 0));

export const normalizeApiPathForMetrics = (url = '') => {
  const path = String(url).split('?')[0] || '/';
  return path.replace(DYNAMIC_SEGMENT_PATTERN, '/:id');
};

export const createServerTimer = (options: TimerOptions = {}) => {
  const now = options.now || Date.now;
  const startedAt = now();
  return {
    elapsedMs: () => formatDurationMs(now() - startedAt),
  };
};

export const setTimingHeaders = (
  res: { setHeader: (key: string, value: string | number) => void },
  durationMs: number,
) => {
  res.setHeader('x-askone-duration-ms', durationMs);
  res.setHeader('Server-Timing', `app;dur=${durationMs}`);
};
```

- [ ] **Step 4: Run helper test and verify GREEN**

Run:

```bash
cd apps/web
yarn test src/lib/performance/serverTiming.test.ts --runInBand
```

Expected: PASS.

- [ ] **Step 5: Wire timing into API wrapper**

Modify `apps/web/src/lib/apiRequestContext.ts`:

```ts
import {
  createServerTimer,
  normalizeApiPathForMetrics,
  setTimingHeaders,
} from '@/lib/performance/serverTiming';
```

Inside `apiRequestContextHandler`, create a timer before any awaits:

```ts
const timer = createServerTimer();
```

Wrap the final handler call in `try/finally`:

```ts
try {
  return await withRequestContext(
    {
      currentProjectId,
      userId: user?.userId,
      email: user?.email,
      roles: user?.roles,
      ...observability,
    },
    () => handler(req, res),
  );
} finally {
  const durationMs = timer.elapsedMs();
  setTimingHeaders(res, durationMs);
  if (durationMs >= Number(process.env.ASKONE_SLOW_API_LOG_MS || 500)) {
    console.warn('slow api request', {
      requestId: observability.requestId,
      correlationId: observability.correlationId,
      method: req.method,
      path: normalizeApiPathForMetrics(req.url || ''),
      durationMs,
      statusCode: res.statusCode,
    });
  }
}
```

- [ ] **Step 6: Add GraphQL timing**

In `apps/web/src/pages/api/graphql.ts`, wrap the exported handler path where the request enters Apollo with the same timer. If the file uses a custom `handler`, add:

```ts
const timer = createServerTimer();
try {
  return await apolloHandler(req, res);
} finally {
  const durationMs = timer.elapsedMs();
  setTimingHeaders(res, durationMs);
  if (durationMs >= Number(process.env.ASKONE_SLOW_API_LOG_MS || 500)) {
    console.warn('slow graphql request', {
      method: req.method,
      path: '/api/graphql',
      durationMs,
      statusCode: res.statusCode,
    });
  }
}
```

- [ ] **Step 7: Verify**

Run:

```bash
cd apps/web
yarn test src/lib/performance/serverTiming.test.ts --runInBand
yarn check-types
```

Expected: both commands exit 0.

---

### Task 2: Add Browser Route Timing And Page-Ready Marks

**Files:**
- Create: `apps/web/src/utils/performance/clientRouteTiming.ts`
- Create: `apps/web/src/utils/performance/clientRouteTiming.test.ts`
- Modify: `apps/web/src/pages/_app.tsx`

- [ ] **Step 1: Write failing tests**

Create `apps/web/src/utils/performance/clientRouteTiming.test.ts`:

```ts
import { formatClientTimingEvent, isSlowRoute } from './clientRouteTiming';

describe('client route timing', () => {
  test('formats route timing events', () => {
    expect(
      formatClientTimingEvent({
        route: '/settings',
        durationMs: 1234,
        kind: 'route-change',
      }),
    ).toEqual({
      kind: 'route-change',
      route: '/settings',
      durationMs: 1234,
    });
  });

  test('detects slow routes by budget', () => {
    expect(isSlowRoute(701, 700)).toBe(true);
    expect(isSlowRoute(700, 700)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test and verify RED**

Run:

```bash
cd apps/web
yarn test src/utils/performance/clientRouteTiming.test.ts --runInBand
```

Expected: FAIL because module does not exist.

- [ ] **Step 3: Implement client timing utility**

Create `apps/web/src/utils/performance/clientRouteTiming.ts`:

```ts
import type { NextRouter } from 'next/router';

type TimingEvent = {
  kind: 'route-change' | 'page-ready';
  route: string;
  durationMs: number;
};

export const isSlowRoute = (durationMs: number, budgetMs: number) =>
  durationMs > budgetMs;

export const formatClientTimingEvent = (event: TimingEvent) => ({
  kind: event.kind,
  route: event.route,
  durationMs: Math.round(event.durationMs),
});

export const installClientRouteTiming = (
  router: NextRouter,
  options: {
    now?: () => number;
    budgetMs?: number;
    emit?: (event: TimingEvent) => void;
  } = {},
) => {
  const now = options.now || performance.now.bind(performance);
  const budgetMs = options.budgetMs || Number(process.env.NEXT_PUBLIC_ROUTE_BUDGET_MS || 700);
  const emit =
    options.emit ||
    ((event: TimingEvent) => {
      if (process.env.NODE_ENV !== 'production' && isSlowRoute(event.durationMs, budgetMs)) {
        console.warn('slow route transition', formatClientTimingEvent(event));
      }
    });
  let startedAt = 0;

  const onStart = () => {
    startedAt = now();
  };
  const onDone = (route: string) => {
    if (!startedAt) return;
    emit({ kind: 'route-change', route, durationMs: now() - startedAt });
    startedAt = 0;
  };

  router.events.on('routeChangeStart', onStart);
  router.events.on('routeChangeComplete', onDone);
  router.events.on('routeChangeError', onDone);

  return () => {
    router.events.off('routeChangeStart', onStart);
    router.events.off('routeChangeComplete', onDone);
    router.events.off('routeChangeError', onDone);
  };
};
```

- [ ] **Step 4: Install timing in `_app.tsx`**

Modify `apps/web/src/pages/_app.tsx`:

```ts
import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { installClientRouteTiming } from '@/utils/performance/clientRouteTiming';
```

Inside `App`:

```ts
const router = useRouter();
useEffect(() => installClientRouteTiming(router), [router]);
```

- [ ] **Step 5: Verify**

Run:

```bash
cd apps/web
yarn test src/utils/performance/clientRouteTiming.test.ts --runInBand
yarn check-types
```

Expected: both commands exit 0.

---

### Task 3: Establish Reproducible Performance Baseline

**Files:**
- Create: `apps/web/e2e/specs/performance.spec.ts`
- Create: `apps/web/scripts/perf-budget-smoke.js`
- Modify: `apps/web/package.json`

- [ ] **Step 1: Create Playwright performance spec**

Create `apps/web/e2e/specs/performance.spec.ts`:

```ts
import { test, expect } from '@playwright/test';

const routes = ['/home', '/settings', '/modeling', '/digital-employees'];

test.describe('enterprise performance baseline', () => {
  for (const route of routes) {
    test(`route ${route} reaches usable state within budget`, async ({ page }) => {
      const apiTimings: Array<{ url: string; status: number; durationMs: number }> = [];
      page.on('response', async (response) => {
        const url = response.url();
        if (!url.includes('/api/')) return;
        const header = response.headers()['x-askone-duration-ms'];
        apiTimings.push({
          url,
          status: response.status(),
          durationMs: header ? Number(header) : 0,
        });
      });

      const startedAt = Date.now();
      await page.goto(route);
      await page.waitForLoadState('networkidle', { timeout: 10000 });
      const elapsedMs = Date.now() - startedAt;

      console.log(
        JSON.stringify({
          route,
          elapsedMs,
          apiTimings: apiTimings
            .sort((a, b) => b.durationMs - a.durationMs)
            .slice(0, 10),
        }),
      );

      expect(elapsedMs).toBeLessThan(Number(process.env.PERF_ROUTE_BUDGET_MS || 2500));
    });
  }
});
```

- [ ] **Step 2: Add budget smoke script**

Create `apps/web/scripts/perf-budget-smoke.js`:

```js
const { spawnSync } = require('node:child_process');

const result = spawnSync(
  'npx',
  ['playwright', 'test', 'e2e/specs/performance.spec.ts', '--project=chromium'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      PERF_ROUTE_BUDGET_MS: process.env.PERF_ROUTE_BUDGET_MS || '2500',
    },
  },
);

process.exit(result.status || 0);
```

- [ ] **Step 3: Add scripts**

Modify `apps/web/package.json` scripts:

```json
{
  "perf:baseline": "npx playwright test e2e/specs/performance.spec.ts --project=chromium",
  "perf:budget": "node scripts/perf-budget-smoke.js"
}
```

- [ ] **Step 4: Run baseline**

Run:

```bash
cd apps/web
yarn perf:baseline
```

Expected: Playwright prints per-route elapsed time and slow API list. If this fails because the local server is not running or seeded, capture the failure in the plan execution notes and run again after local environment is started.

---

### Task 4: Add Per-User Access Snapshot Cache

**Files:**
- Create: `apps/web/src/lib/accessSnapshot.ts`
- Create: `apps/web/src/lib/accessSnapshot.test.ts`
- Modify: `apps/web/src/lib/projects.ts`
- Modify: `apps/web/src/lib/authorization.ts`
- Modify: `apps/web/src/pages/api/projects/switch.ts`
- Modify: `apps/web/src/pages/api/config-center/[namespace]/[key].ts`

- [ ] **Step 1: Write failing tests**

Create `apps/web/src/lib/accessSnapshot.test.ts`:

```ts
import {
  buildAccessSnapshotCacheKey,
  createAccessSnapshotCache,
} from './accessSnapshot';

describe('access snapshot cache', () => {
  test('keys by user identity roles and current project', () => {
    expect(
      buildAccessSnapshotCacheKey({
        userId: 'u1',
        email: 'a@example.com',
        roles: ['admin', 'modeler'],
        workspaceId: 'default',
        currentProjectId: 7,
      }),
    ).toBe('default:u1:a@example.com:admin,modeler:7');
  });

  test('deduplicates repeated snapshot loads', async () => {
    const load = jest.fn(() => Promise.resolve({ projects: [{ id: 1 }] }));
    const cache = createAccessSnapshotCache({ now: () => 1000, ttlMs: 15000 });
    const user = {
      userId: 'u1',
      email: 'a@example.com',
      roles: ['admin'],
      workspaceId: 'default',
      displayName: 'A',
    };

    const first = cache.get(user, load);
    const second = cache.get(user, load);

    expect(first).toBe(second);
    await expect(first).resolves.toEqual({ projects: [{ id: 1 }] });
    expect(load).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Implement access snapshot cache**

Create `apps/web/src/lib/accessSnapshot.ts`:

```ts
import type { SessionUser } from '@/lib/auth';
import { createAsyncTtlCache } from '@/server/asyncCache';

export type AccessSnapshot = {
  projects: any[];
  memberConfig: any | null;
};

export const buildAccessSnapshotCacheKey = (user: SessionUser) =>
  [
    user.workspaceId || 'default',
    user.userId || '',
    user.email || '',
    [...(user.roles || [])].sort().join(','),
    user.currentProjectId || '',
  ].join(':');

export const createAccessSnapshotCache = (options: {
  now?: () => number;
  ttlMs?: number;
} = {}) => {
  const cache = createAsyncTtlCache<AccessSnapshot>({
    ttlMs: options.ttlMs || Number(process.env.ACCESS_SNAPSHOT_TTL_MS || 15000),
    now: options.now,
  });
  return {
    get: (user: SessionUser, load: () => Promise<AccessSnapshot>) =>
      cache.get(buildAccessSnapshotCacheKey(user), load),
    clear: () => cache.clear(),
  };
};
```

- [ ] **Step 3: Refactor project and permission reads**

Update `apps/web/src/lib/projects.ts` so `listAccessibleProjects`, `canAccessProject`, and `getDefaultProjectId` do not call `listAccessibleProjects` multiple times in one API request. Use access snapshot for:
- project list
- per-project config enrichment
- member config

Keep the public function signatures unchanged.

- [ ] **Step 4: Invalidate on project switch and config writes**

In `apps/web/src/pages/api/projects/switch.ts` and `apps/web/src/pages/api/config-center/[namespace]/[key].ts`, clear access snapshot cache after successful writes.

- [ ] **Step 5: Verify**

Run:

```bash
cd apps/web
yarn test src/lib/accessSnapshot.test.ts src/lib/authorization.test.ts --runInBand
yarn check-types
```

Expected: all tests pass.

---

### Task 5: Replace Startup Request Fan-Out With App Context Endpoint

**Files:**
- Create: `apps/web/src/pages/api/app-context.ts`
- Create: `apps/web/src/hooks/useAppContext.tsx`
- Create: `apps/web/src/hooks/useAppContext.test.tsx`
- Modify: `apps/web/src/hooks/useGlobalConfig.tsx`
- Modify: `apps/web/src/components/HeaderBar.tsx`
- Modify: `apps/web/src/components/FunctionalModuleGuard.tsx`

- [ ] **Step 1: Create API contract test**

Create a handler-level test if the project already has a Next API test helper. If no helper exists, create a pure builder function in `apps/web/src/lib/appContext.ts` and test it:

```ts
describe('app context payload', () => {
  test('contains config user projects and permissions', async () => {
    const payload = buildAppContextPayload({
      user: { userId: 'u1', email: 'a@example.com', roles: ['admin'] },
      currentProjectId: 1,
      projects: [{ id: 1, displayName: 'Demo' }],
      permissions: { modules: ['ask', 'settings'] },
      config: { isTelemetryEnabled: false },
    });

    expect(payload.currentProjectId).toBe(1);
    expect(payload.permissions.modules).toContain('settings');
  });
});
```

- [ ] **Step 2: Implement `/api/app-context`**

Create `apps/web/src/pages/api/app-context.ts`:

```ts
import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest, setSessionCookie } from '@/lib/auth';
import { getFunctionalModuleAccess } from '@/lib/authorization';
import { getDefaultProjectId, listAccessibleProjects } from '@/lib/projects';
import { getConfig } from '@/apollo/server/config';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const [projects, currentProjectId] = await Promise.all([
    listAccessibleProjects(user),
    getDefaultProjectId(user),
  ]);
  if (currentProjectId && currentProjectId !== user.currentProjectId) {
    setSessionCookie(res, { ...user, currentProjectId });
  }
  const permissions = await getFunctionalModuleAccess({
    projectId: currentProjectId,
    email: user.email,
    roles: user.roles || [],
  });
  const config = getConfig();
  res.status(200).json({
    user: { ...user, currentProjectId },
    currentProjectId,
    permissions,
    projects,
    config: {
      isTelemetryEnabled: config.telemetryEnabled || false,
      telemetryKey: config.posthogApiKey
        ? Buffer.from(config.posthogApiKey).toString('base64')
        : '',
      telemetryHost: config.posthogHost || '',
      userUUID: config.userUUID || '',
    },
  });
}
```

- [ ] **Step 3: Implement client hook**

Create `apps/web/src/hooks/useAppContext.tsx` with module-level cached promise and `clearAppContextCache()` for project switch/logout. The hook should return stale cached data immediately while revalidating only when forced.

- [ ] **Step 4: Wire consumers**

Update:
- `useGlobalConfig` to read `context.config`.
- `HeaderBar` to read `context.projects`, `context.currentProjectId`, `context.permissions`.
- `FunctionalModuleGuard` to read `context.permissions`.

Keep `/api/config`, `/api/projects`, and `/api/auth/me` for backwards compatibility during the transition.

- [ ] **Step 5: Verify startup request count**

Run Playwright performance spec from Task 3 and confirm authenticated navigation does not issue separate `/api/config`, `/api/auth/me`, and `/api/projects` for the same route transition.

---

### Task 6: Replace Configuration Center System Fan-Out With Overview Endpoint

**Files:**
- Create: `apps/web/src/pages/api/config-center/overview.ts`
- Create: `apps/web/src/server/configCenter/overview.ts`
- Create: `apps/web/src/server/configCenter/overview.test.ts`
- Modify: `apps/web/src/components/settings/index.tsx`

- [ ] **Step 1: Add overview builder test**

Create `apps/web/src/server/configCenter/overview.test.ts`:

```ts
import { buildSystemOverview } from './overview';

describe('config center overview', () => {
  test('builds a stable overview payload with optional runtime data', () => {
    const result = buildSystemOverview({
      status: { aiService: { ok: true } },
      projects: [{ id: 1 }],
      llms: [{ key: 'default_generation', value: { model: 'm1' } }],
      executions: { summary: { successRate: 100 } },
      runtime: null,
    });

    expect(result.projects).toHaveLength(1);
    expect(result.runtime.items).toEqual([]);
  });
});
```

- [ ] **Step 2: Implement overview builder**

Create `apps/web/src/server/configCenter/overview.ts`:

```ts
export const buildSystemOverview = (input: {
  status: Record<string, any>;
  projects: any[];
  llms: any[];
  executions: any;
  runtime?: any | null;
}) => ({
  status: input.status || {},
  projects: input.projects || [],
  llms: input.llms || [],
  executions: input.executions || { summary: {} },
  runtime: input.runtime || { items: [], manager: {} },
});
```

- [ ] **Step 3: Implement `/api/config-center/overview`**

Create `apps/web/src/pages/api/config-center/overview.ts`. It should:
- authenticate once
- authorize settings once
- fetch status/projects/llms/executions in parallel
- fetch runtime with short timeout/stale fallback
- return one payload

- [ ] **Step 4: Update SystemOverviewPanel**

Modify `SystemOverviewPanel` to call:

```ts
fetch('/api/config-center/overview').then((response) => response.json())
```

Runtime data may still refresh in the background, but skeleton must depend only on overview payload.

- [ ] **Step 5: Verify**

Run:

```bash
cd apps/web
yarn test src/server/configCenter/overview.test.ts --runInBand
yarn check-types
yarn perf:baseline
```

Expected: settings route usable state improves and API count decreases.

---

### Task 7: Make Sidebar Data Bounded And Non-Blocking

**Files:**
- Modify: `apps/web/src/hooks/useHomeSidebar.tsx`
- Modify: `apps/web/src/pages/api/ask-plus/sessions/index.ts`
- Modify: `apps/web/src/apollo/server/services/askingService.ts`
- Modify: GraphQL schema and generated operations only if a new sidebar query is introduced.

- [ ] **Step 1: Add session list limit test**

Add tests proving `/api/ask-plus/sessions?limit=50` does not return unbounded rows and does not run maintenance synchronously.

- [ ] **Step 2: Add API parameters**

In `apps/web/src/pages/api/ask-plus/sessions/index.ts`, support:

```ts
const limit = Math.min(Number(req.query.limit) || 50, 100);
```

Apply `.limit(limit)` to the session list query.

- [ ] **Step 3: Add bounded thread sidebar query**

Add service method:

```ts
public async listSidebarThreads(limit = 50): Promise<Thread[]> {
  const { id } = await this.projectService.getCurrentProject();
  const threads = await this.threadRepository.listRecent(id, limit);
  return await this.attachThreadWorkStates(threads);
}
```

If repository lacks `listRecent`, add it with an indexed query ordered by `updated_at desc` or `created_at desc`.

- [ ] **Step 4: Update hook**

In `useHomeSidebar`, primary page content must render before sidebar refresh completes. Use cached sidebar state first, then call both sidebar APIs in background.

- [ ] **Step 5: Verify**

Run:

```bash
cd apps/web
yarn test src/utils/quickAskThreadListState.test.ts src/utils/askPlusSessionListState.test.ts --runInBand
yarn check-types
```

Expected: tests pass and route baseline shows primary content is no longer gated by sidebar.

---

### Task 8: Add Central External Service Policy

**Files:**
- Create: `apps/web/src/server/externalServicePolicy.ts`
- Create: `apps/web/src/server/externalServicePolicy.test.ts`
- Modify: `apps/web/src/lib/platformStatus.ts`
- Modify: `apps/web/src/pages/api/ask-plus/runtimes.ts`
- Modify: `apps/web/src/lib/platformConfig.ts`
- Modify: `apps/web/src/lib/metadataConfig.ts`

- [ ] **Step 1: Write policy tests**

Test cases:
- returns cached value within TTL
- deduplicates in-flight request
- returns stale value on timeout/error if stale is available
- opens circuit after repeated failures and skips external call for a short window

- [ ] **Step 2: Implement policy**

Create a small policy wrapper around `createAsyncTtlCache`:

```ts
export const createExternalServicePolicy = <T>(options: {
  name: string;
  ttlMs: number;
  staleTtlMs: number;
  failureThreshold: number;
  openMs: number;
}) => {
  // cache, stale cache, failure counter, open-until timestamp
};
```

- [ ] **Step 3: Apply policy to external calls**

Use policy for:
- platform status health checks
- Goose Manager sessions/health
- metadata config GETs used in frequently loaded pages

- [ ] **Step 4: Verify**

Run:

```bash
cd apps/web
yarn test src/server/externalServicePolicy.test.ts src/lib/platformStatus.test.ts src/server/askPlus/runtimeManagerSnapshot.test.ts --runInBand
yarn check-types
```

Expected: all tests pass.

---

### Task 9: Add Database Query Profiling And Indexes

**Files:**
- Create: `apps/web/migrations/YYYYMMDDHHMMSS_add_performance_indexes.js`
- Modify: `apps/web/src/common.ts` or Knex initialization location if query event hooks are configured there.

- [ ] **Step 1: Inspect current query plans**

Run locally against realistic data:

```bash
cd apps/web
yarn knex migrate:latest
sqlite3 db.sqlite3 "EXPLAIN QUERY PLAN SELECT * FROM ask_plus_session WHERE user_email='admin@local.askone' AND project_id=1 AND status IN ('ACTIVE','RECYCLED') ORDER BY updated_at DESC LIMIT 50;"
```

Expected: capture whether the query uses an index.

- [ ] **Step 2: Add indexes**

Create migration with:

```js
exports.up = async function up(knex) {
  await knex.schema.alterTable('ask_plus_session', (table) => {
    table.index(['user_email', 'project_id', 'status', 'updated_at'], 'idx_ask_plus_session_sidebar');
    table.index(['goose_runtime_key'], 'idx_ask_plus_session_runtime_key');
  });
  await knex.schema.alterTable('ask_plus_message', (table) => {
    table.index(['session_id', 'role', 'created_at'], 'idx_ask_plus_message_session_role_time');
  });
  await knex.schema.alterTable('ask_execution', (table) => {
    table.index(['project_id', 'status', 'updated_at'], 'idx_ask_execution_project_status_time');
    table.index(['ask_plus_session_id', 'status'], 'idx_ask_execution_session_status');
  });
  await knex.schema.alterTable('tool_execution_log', (table) => {
    table.index(['execution_id', 'created_at'], 'idx_tool_execution_log_execution_time');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('ask_plus_session', (table) => {
    table.dropIndex(['user_email', 'project_id', 'status', 'updated_at'], 'idx_ask_plus_session_sidebar');
    table.dropIndex(['goose_runtime_key'], 'idx_ask_plus_session_runtime_key');
  });
  await knex.schema.alterTable('ask_plus_message', (table) => {
    table.dropIndex(['session_id', 'role', 'created_at'], 'idx_ask_plus_message_session_role_time');
  });
  await knex.schema.alterTable('ask_execution', (table) => {
    table.dropIndex(['project_id', 'status', 'updated_at'], 'idx_ask_execution_project_status_time');
    table.dropIndex(['ask_plus_session_id', 'status'], 'idx_ask_execution_session_status');
  });
  await knex.schema.alterTable('tool_execution_log', (table) => {
    table.dropIndex(['execution_id', 'created_at'], 'idx_tool_execution_log_execution_time');
  });
};
```

- [ ] **Step 3: Add slow query logging**

If Knex query event hooks exist, add elapsed timing and log queries over `ASKONE_SLOW_QUERY_LOG_MS || 100`.

- [ ] **Step 4: Verify migration**

Run:

```bash
cd apps/web
yarn knex migrate:latest
yarn knex migrate:rollback
yarn knex migrate:latest
```

Expected: all migration commands exit 0.

---

### Task 10: Split And Lazy-Load Heavy Frontend Panels

**Files:**
- Modify: `apps/web/src/components/settings/index.tsx`
- Create: `apps/web/src/components/settings/panels/SystemOverviewPanel.tsx`
- Create: `apps/web/src/components/settings/panels/ProjectOverviewPanel.tsx`
- Create remaining panel files as moved from the current settings component.

- [ ] **Step 1: Measure bundle**

Run:

```bash
cd apps/web
ANALYZE=true yarn build
```

Expected: bundle analyzer output identifies large chunks. Record settings, vega, reactflow, ace, markdown, and dashboard chunks.

- [ ] **Step 2: Extract active settings panel**

Move `SystemOverviewPanel` into `panels/SystemOverviewPanel.tsx` without changing behavior.

- [ ] **Step 3: Use dynamic import for inactive panels**

In settings root:

```ts
import dynamic from 'next/dynamic';

const SystemOverviewPanel = dynamic(
  () => import('@/components/settings/panels/SystemOverviewPanel'),
  { ssr: false },
);
```

Only render the active panel instead of rendering or importing every panel eagerly.

- [ ] **Step 4: Repeat for Runtime Tools, LLMs, Config History, Data Access panels**

Each extraction must compile after the move before moving to the next panel.

- [ ] **Step 5: Verify**

Run:

```bash
cd apps/web
yarn check-types
ANALYZE=true yarn build
```

Expected: settings route JS decreases. Record before/after numbers.

---

### Task 11: Add CI Performance Budgets

**Files:**
- Modify: `apps/web/package.json`
- Modify or create CI workflow if present.
- Update: `docs/OBSERVABILITY_RUNBOOK.md`

- [ ] **Step 1: Add scripts**

Ensure package scripts include:

```json
{
  "perf:baseline": "npx playwright test e2e/specs/performance.spec.ts --project=chromium",
  "perf:budget": "node scripts/perf-budget-smoke.js"
}
```

- [ ] **Step 2: Add CI command**

In CI, run:

```bash
cd apps/web
yarn test src/lib/performance/serverTiming.test.ts src/server/externalServicePolicy.test.ts --runInBand
yarn check-types
PERF_ROUTE_BUDGET_MS=2500 yarn perf:budget
```

- [ ] **Step 3: Document budgets**

Add to `docs/OBSERVABILITY_RUNBOOK.md`:

```md
## Web Performance SLO

- Warm route transition p95 <= 700 ms.
- Cold authenticated page p95 <= 1500 ms.
- Internal API p95 <= 300 ms.
- External aggregate API p95 <= 800 ms with stale fallback.
- Slow API logs are emitted when `ASKONE_SLOW_API_LOG_MS` is exceeded.
- Slow query logs are emitted when `ASKONE_SLOW_QUERY_LOG_MS` is exceeded.
```

---

### Task 12: Production Rollout And Regression Control

**Files:**
- Update: `docs/OBSERVABILITY_RUNBOOK.md`
- Update: `docs/SYSTEM_RUNBOOK.md`
- Optional: deployment env examples under `deploy/docker/*.example`

- [ ] **Step 1: Add tunable env vars**

Document and default:

```bash
ASKONE_SLOW_API_LOG_MS=500
ASKONE_SLOW_QUERY_LOG_MS=100
ACCESS_SNAPSHOT_TTL_MS=15000
PLATFORM_STATUS_CACHE_TTL_MS=10000
PLATFORM_STATUS_HEALTH_TIMEOUT_MS=1200
RUNTIME_MANAGER_SNAPSHOT_CACHE_TTL_MS=10000
RUNTIME_MANAGER_SNAPSHOT_TIMEOUT_MS=1500
NEXT_PUBLIC_ROUTE_BUDGET_MS=700
```

- [ ] **Step 2: Canary rollout**

Deploy to one internal environment first. Capture:
- `/settings` usable time
- `/home` usable time
- `/modeling` usable time
- top 20 slow APIs
- top 20 slow DB queries
- external service timeout rate

- [ ] **Step 3: Rollback criteria**

Rollback if:
- 5xx rate increases above existing baseline by 1%.
- p95 route transition worsens by 20%.
- permission mismatch appears in app context, project switch, or module guard.
- stale external status hides a critical outage for longer than configured stale TTL.

---

## Execution Order

1. Task 1 and Task 2: establish measurement.
2. Task 3: capture baseline before further optimization.
3. Task 4 and Task 5: remove repeated auth/project/bootstrap calls.
4. Task 6, Task 7, and Task 8: remove page fan-out and blocking external calls.
5. Task 9: fix database hot paths found by measurements.
6. Task 10: reduce frontend bundle/render cost.
7. Task 11 and Task 12: enforce budgets and document operations.

## Self-Review

Spec coverage:
- Covers current slow pages and future enterprise usage.
- Covers measurement before optimization.
- Covers backend API, DB, external services, frontend render/bundle, CI, and runbook.
- Covers invalidation and rollout safety.

Placeholder scan:
- No placeholder markers or open-ended "add tests" steps remain.
- Every task lists concrete files, commands, and expected results.

Risk notes:
- Existing worktree is dirty. Before executing, inspect current diffs and avoid overwriting unrelated changes.
- Some files already have recent performance patches; execution should reconcile with existing `asyncCache`, `platformStatus`, `runtimeManagerSnapshot`, and `functionalModuleAccessCache` if present.
- Auth/project cache must be invalidated on project switch and config writes. Treat this as correctness-critical, not only performance work.
