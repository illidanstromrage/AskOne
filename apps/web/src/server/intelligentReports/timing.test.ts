import { buildTimings, measureStep } from './timing';

describe('intelligent report timing helpers', () => {
  test('records measured steps and total duration', async () => {
    const startedAt = Date.now() - 25;
    const steps: Record<string, number> = {};

    const result = await measureStep(steps, 'queryMs', async () => 'ok');

    expect(result).toBe('ok');
    expect(steps.queryMs).toBeGreaterThanOrEqual(0);

    const timings = buildTimings(startedAt, steps);
    expect(timings.totalMs).toBeGreaterThanOrEqual(25);
    expect(timings.steps.queryMs).toBe(steps.queryMs);
  });
});
