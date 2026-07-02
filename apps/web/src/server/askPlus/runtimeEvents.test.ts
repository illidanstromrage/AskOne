import { summarizeRuntimeEventRows } from './runtimeEvents';

describe('ask plus runtime event summaries', () => {
  test('summarizes prewarm reuse and startup latency', () => {
    expect(
      summarizeRuntimeEventRows([
        {
          event_type: 'prewarm',
          total_ms: 4000,
        },
        {
          event_type: 'prewarm',
          total_ms: 6000,
        },
        {
          event_type: 'interactive_start',
          total_ms: 1200,
          was_prewarmed: true,
        },
        {
          event_type: 'interactive_start',
          total_ms: 11000,
          was_prewarmed: false,
        },
        {
          event_type: 'interactive_start',
          total_ms: 3000,
          was_prewarmed: true,
        },
      ]),
    ).toEqual({
      total: 5,
      prewarmCount: 2,
      interactiveStartCount: 3,
      prewarmedReuseCount: 2,
      prewarmedReuseRate: 67,
      slowInteractiveStartCount: 1,
      avgPrewarmMs: 5000,
      avgInteractiveStartMs: 5067,
      p95InteractiveStartMs: 11000,
    });
  });

  test('returns null rates when there are no interactive starts', () => {
    expect(summarizeRuntimeEventRows([])).toMatchObject({
      total: 0,
      interactiveStartCount: 0,
      prewarmedReuseRate: null,
      avgInteractiveStartMs: null,
      p95InteractiveStartMs: null,
    });
  });
});
