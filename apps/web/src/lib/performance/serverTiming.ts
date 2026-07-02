type TimerOptions = {
  now?: () => number;
};

const DYNAMIC_SEGMENT_PATTERN =
  /\/(?:(?:apx|apm|art|req|thread|dashboard|runtime)_[a-zA-Z0-9-]+|[a-f0-9]{8,})/g;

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
  res: {
    headersSent?: boolean;
    setHeader: (key: string, value: string | number) => void;
  },
  durationMs: number,
) => {
  if (res.headersSent) return;
  res.setHeader('x-askone-duration-ms', durationMs);
  res.setHeader('Server-Timing', `app;dur=${durationMs}`);
};

export const installServerTiming = <
  T extends {
    headersSent?: boolean;
    setHeader: (key: string, value: string | number) => void;
    end: (...args: any[]) => any;
  },
>(
  res: T,
  getDurationMs: () => number,
) => {
  const originalEnd = res.end;
  res.end = function timedEnd(this: T, ...args: any[]) {
    setTimingHeaders(res, getDurationMs());
    return originalEnd.apply(this, args);
  };
};
