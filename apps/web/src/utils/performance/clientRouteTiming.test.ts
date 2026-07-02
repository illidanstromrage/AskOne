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
