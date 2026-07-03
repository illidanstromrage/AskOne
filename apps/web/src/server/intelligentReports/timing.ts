export type IntelligentReportTimingSteps = Record<string, number>;

export type IntelligentReportTimings = {
  totalMs: number;
  steps: IntelligentReportTimingSteps;
};

export const measureStep = async <T>(
  steps: IntelligentReportTimingSteps,
  key: string,
  fn: () => Promise<T>,
) => {
  const startedAt = Date.now();
  try {
    return await fn();
  } finally {
    steps[key] = Math.max(0, Date.now() - startedAt);
  }
};

export const buildTimings = (
  startedAt: number,
  steps: IntelligentReportTimingSteps,
): IntelligentReportTimings => ({
  totalMs: Math.max(0, Date.now() - startedAt),
  steps,
});

export const withTimingFailure = ({
  error,
  startedAt,
  steps,
  failedStep,
}: {
  error: any;
  startedAt: number;
  steps: IntelligentReportTimingSteps;
  failedStep: string;
}) => {
  const failure = error instanceof Error ? error : new Error(String(error));
  return Object.assign(failure, {
    intelligentReport: {
      failedStep,
      timings: buildTimings(startedAt, steps),
    },
  });
};
