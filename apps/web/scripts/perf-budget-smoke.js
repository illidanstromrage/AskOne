const { spawnSync } = require('node:child_process');

const install = spawnSync('npx', ['playwright', 'install', 'chromium'], {
  stdio: 'inherit',
  env: process.env,
});

if (install.status !== 0) {
  process.exit(install.status ?? 1);
}

const result = spawnSync(
  'npx',
  [
    'playwright',
    'test',
    'e2e/specs/performance.spec.ts',
    '--project=chromium',
    '--reporter=line',
  ],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      PERF_ROUTE_BUDGET_MS: process.env.PERF_ROUTE_BUDGET_MS || '2500',
      PERF_API_SLOW_MS: process.env.PERF_API_SLOW_MS || '500',
    },
  },
);

process.exit(result.status ?? 1);
