import {
  createServerTimer,
  formatDurationMs,
  installServerTiming,
  normalizeApiPathForMetrics,
} from './serverTiming';

describe('server timing helpers', () => {
  test('normalizes dynamic API paths for low-cardinality metrics', () => {
    expect(
      normalizeApiPathForMetrics('/api/ask-plus/sessions/apx_123/messages'),
    ).toBe('/api/ask-plus/sessions/:id/messages');
    expect(
      normalizeApiPathForMetrics('/api/artifacts/art_123?download=1'),
    ).toBe('/api/artifacts/:id');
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

  test('installs timing headers before response end', () => {
    const headers: Record<string, string | number> = {};
    const res = {
      headersSent: false,
      setHeader: jest.fn((key: string, value: string | number) => {
        headers[key] = value;
      }),
      end: jest.fn(function end(this: any) {
        this.headersSent = true;
      }),
    };

    installServerTiming(res, () => 321);
    res.end();

    expect(headers['x-askone-duration-ms']).toBe(321);
    expect(headers['Server-Timing']).toBe('app;dur=321');
  });
});
