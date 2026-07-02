import { expect, test } from '@playwright/test';

type ApiTiming = {
  method: string;
  path: string;
  status: number;
  durationMs: number;
};

const defaultRoutes = [
  '/home',
  '/home/ask-plus',
  '/settings',
  '/modeling',
  '/digital-employees',
];

const routes = (process.env.PERF_ROUTES || defaultRoutes.join(','))
  .split(',')
  .map((route) => route.trim())
  .filter(Boolean);

const routeBudgetMs = Number(process.env.PERF_ROUTE_BUDGET_MS || 2500);
const apiSlowThresholdMs = Number(process.env.PERF_API_SLOW_MS || 500);
const loginUsername =
  process.env.PERF_LOGIN_USERNAME ||
  process.env.BOOTSTRAP_ADMIN_USERNAME ||
  process.env.BOOTSTRAP_ADMIN_EMAIL ||
  'admin';
const loginPassword =
  process.env.PERF_LOGIN_PASSWORD ||
  process.env.BOOTSTRAP_ADMIN_PASSWORD ||
  'admin123456';

const toApiPath = (url: string) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
};

const isExpectedRoute = (expectedRoute: string, actualPath: string) =>
  actualPath === expectedRoute || actualPath.startsWith(`${expectedRoute}/`);

test.describe('enterprise performance baseline', () => {
  test.beforeEach(async ({ page }) => {
    const response = await page.request.post('/api/auth/login', {
      data: {
        username: loginUsername,
        email: loginUsername,
        password: loginPassword,
      },
    });
    const body = await response.text().catch(() => '');
    expect(
      response.ok(),
      `performance baseline login failed with ${response.status()}: ${body}`,
    ).toBe(true);
  });

  for (const route of routes) {
    test(`route ${route} reaches usable state within budget`, async ({
      page,
    }) => {
      const apiTimings: ApiTiming[] = [];

      page.on('response', (response) => {
        const url = response.url();
        if (!url.includes('/api/')) return;

        const durationHeader = response.headers()['x-askone-duration-ms'];
        apiTimings.push({
          method: response.request().method(),
          path: toApiPath(url),
          status: response.status(),
          durationMs: durationHeader ? Number(durationHeader) : 0,
        });
      });

      const startedAt = Date.now();
      await page.goto(route);
      await expect(page.locator('main.app')).toBeVisible({ timeout: 10000 });
      await page.waitForLoadState('networkidle', { timeout: 10000 });
      const elapsedMs = Date.now() - startedAt;
      const finalUrl = new URL(page.url());

      const slowApis = apiTimings
        .filter((timing) => timing.durationMs >= apiSlowThresholdMs)
        .sort((a, b) => b.durationMs - a.durationMs);
      const topApis = [...apiTimings]
        .sort((a, b) => b.durationMs - a.durationMs)
        .slice(0, 10);

      console.log(
        JSON.stringify({
          route,
          finalPath: finalUrl.pathname,
          elapsedMs,
          budgetMs: routeBudgetMs,
          apiCount: apiTimings.length,
          slowApis,
          topApis,
        }),
      );

      expect(
        isExpectedRoute(route, finalUrl.pathname),
        `expected ${route}, got ${finalUrl.pathname}`,
      ).toBe(true);
      expect(elapsedMs).toBeLessThan(routeBudgetMs);
    });
  }
});
