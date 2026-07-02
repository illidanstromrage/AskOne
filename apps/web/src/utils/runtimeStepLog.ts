export type RuntimeStepLogRow = {
  key: string;
  type: 'container_log' | 'ask_plus_timeline' | 'process';
  at?: string | null;
  status: string;
  label: string;
  message: string;
};

const compact = (value: any, limit = 640) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}...[truncated]`;
};

const toTime = (value: any) => {
  if (!value) return Number.MAX_SAFE_INTEGER;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
};

export const buildRuntimeDetailStepRows = ({
  activity = {},
  correlation = {},
}: {
  activity?: any;
  correlation?: any;
} = {}): RuntimeStepLogRow[] => {
  const containerLogs = Array.isArray(activity.logEvents)
    ? activity.logEvents.map((event: any, index: number) => ({
        key: `log:${event.id || event.timestamp || index}`,
        type: 'container_log' as const,
        at: event.timestamp || null,
        status: String(event.level || 'info'),
        label: String(event.source || 'runtime'),
        message: compact(event.message),
      }))
    : [];

  const timeline = Array.isArray(correlation.timeline)
    ? correlation.timeline.map((event: any, index: number) => ({
        key: `timeline:${event.type || 'event'}:${event.at || index}`,
        type: 'ask_plus_timeline' as const,
        at: event.at || null,
        status: String(event.status || ''),
        label: String(event.label || event.type || 'Ask+'),
        message: compact(event.message),
      }))
    : [];

  const processes = Array.isArray(activity.processActivity?.active)
    ? activity.processActivity.active.map((process: any, index: number) => ({
        key: `process:${process.pid || index}:${process.command || ''}`,
        type: 'process' as const,
        at: null,
        status: String(process.kind || 'process'),
        label: process.pid ? `PID ${process.pid}` : '进程',
        message: compact(process.command || process.args || process.cmd),
      }))
    : [];

  return [...containerLogs, ...timeline, ...processes].sort((left, right) => {
    const timeDiff = toTime(left.at) - toTime(right.at);
    if (timeDiff !== 0) return timeDiff;
    return left.key.localeCompare(right.key);
  });
};
