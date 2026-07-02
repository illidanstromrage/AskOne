type MaintenanceTask = () => Promise<void>;

type SchedulerOptions = {
  now?: () => number;
  throttleMs?: number;
  onError?: (error: unknown, key: string) => void;
};

export type AskPlusSessionListMaintenanceScheduler = {
  schedule: (key: string, task: MaintenanceTask) => Promise<void> | null;
};

export const DEFAULT_ASK_PLUS_SESSION_LIST_MAINTENANCE_THROTTLE_MS = 30_000;

export const createAskPlusSessionListMaintenanceScheduler = (
  options: SchedulerOptions = {},
): AskPlusSessionListMaintenanceScheduler => {
  const now = options.now || Date.now;
  const throttleMs =
    options.throttleMs ?? DEFAULT_ASK_PLUS_SESSION_LIST_MAINTENANCE_THROTTLE_MS;
  const onError =
    options.onError ||
    ((error: unknown, key: string) => {
      console.warn('Ask+ session list maintenance failed', {
        key,
        error: error instanceof Error ? error.message : error,
      });
    });
  const inFlight = new Map<string, Promise<void>>();
  const lastStartedAt = new Map<string, number>();

  const schedule = (key: string, task: MaintenanceTask) => {
    const normalizedKey = key || 'default';
    const existing = inFlight.get(normalizedKey);
    if (existing) return existing;

    const currentTime = now();
    const previousStartedAt = lastStartedAt.get(normalizedKey);
    if (
      previousStartedAt !== undefined &&
      currentTime - previousStartedAt < throttleMs
    ) {
      return null;
    }

    lastStartedAt.set(normalizedKey, currentTime);
    const promise = task()
      .catch((error) => {
        onError(error, normalizedKey);
      })
      .finally(() => {
        if (inFlight.get(normalizedKey) === promise) {
          inFlight.delete(normalizedKey);
        }
      });
    inFlight.set(normalizedKey, promise);
    return promise;
  };

  return { schedule };
};
