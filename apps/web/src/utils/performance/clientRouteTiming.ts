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
  const now =
    options.now ||
    (() =>
      typeof performance !== 'undefined' ? performance.now() : Date.now());
  const budgetMs =
    options.budgetMs || Number(process.env.NEXT_PUBLIC_ROUTE_BUDGET_MS || 700);
  const emit =
    options.emit ||
    ((event: TimingEvent) => {
      if (
        process.env.NODE_ENV !== 'production' &&
        isSlowRoute(event.durationMs, budgetMs)
      ) {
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
