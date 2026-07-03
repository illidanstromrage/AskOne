import type {
  IntelligentReportGooseTrace,
  IntelligentReportTraceStep,
} from './intelligentReportGooseTrace';

export type GooseTraceState = {
  currentActivity: string;
  processing: boolean;
  question: string;
  startedAt: number;
  status: IntelligentReportGooseTrace['status'];
  steps: IntelligentReportTraceStep[];
  textPreview: string;
  totalMs?: number;
};

const upsertTraceSteps = (
  currentSteps: IntelligentReportTraceStep[],
  nextSteps: IntelligentReportTraceStep[],
) => {
  const indexByKey = new Map(
    currentSteps.map((step, index) => [step.key, index] as const),
  );
  const merged = [...currentSteps];
  nextSteps.forEach((step) => {
    const currentIndex = indexByKey.get(step.key);
    if (currentIndex === undefined) {
      merged.push(step);
      return;
    }
    merged[currentIndex] = {
      ...merged[currentIndex],
      ...step,
    };
  });
  return merged;
};

const mergeTotalMs = (currentTotalMs = 0, nextTotalMs?: number) =>
  currentTotalMs + Number(nextTotalMs || 0);

export const markPendingSteps = (
  steps: IntelligentReportTraceStep[],
): IntelligentReportTraceStep[] =>
  steps.map((step, index) => ({
    ...step,
    status: index === 0 ? 'in_progress' : 'pending',
  }));

export const markFailedSteps = (
  steps: IntelligentReportTraceStep[],
  errorMessage: string,
): IntelligentReportTraceStep[] =>
  steps.map((step, index) => ({
    ...step,
    detail: index === 0 ? errorMessage : step.detail,
    status:
      index === 0
        ? 'failed'
        : step.status === 'completed'
          ? 'completed'
          : 'pending',
  }));

export const markFailedStepByKey = (
  steps: IntelligentReportTraceStep[],
  failedKey: string | undefined,
  errorMessage: string,
): IntelligentReportTraceStep[] => {
  if (!failedKey) return markFailedSteps(steps, errorMessage);
  return steps.map((step) => ({
    ...step,
    detail: step.key === failedKey ? errorMessage : step.detail,
    status:
      step.key === failedKey
        ? 'failed'
        : step.status === 'completed'
          ? 'completed'
          : 'pending',
  }));
};

export const startTraceStage = ({
  current,
  question,
  currentActivity,
  startedAt,
  pendingSteps,
  textPreview,
}: {
  current?: GooseTraceState | null;
  question: string;
  currentActivity: string;
  startedAt: number;
  pendingSteps: IntelligentReportTraceStep[];
  textPreview: string;
}): GooseTraceState => ({
  question: current?.question || question,
  currentActivity,
  processing: true,
  startedAt: current?.startedAt || startedAt,
  status: 'in_progress',
  steps: upsertTraceSteps(current?.steps || [], pendingSteps),
  textPreview,
  totalMs: current?.totalMs || 0,
});

export const completeTraceStage = ({
  current,
  question,
  currentActivity,
  startedAt,
  completedSteps,
  textPreview,
  totalMs,
}: {
  current?: GooseTraceState | null;
  question: string;
  currentActivity: string;
  startedAt: number;
  completedSteps: IntelligentReportTraceStep[];
  textPreview: string;
  totalMs?: number;
}): GooseTraceState => ({
  question: current?.question || question,
  currentActivity,
  processing: false,
  startedAt: current?.startedAt || startedAt,
  status: 'completed',
  steps: upsertTraceSteps(current?.steps || [], completedSteps),
  textPreview,
  totalMs: mergeTotalMs(current?.totalMs || 0, totalMs),
});

export const failTraceStage = ({
  current,
  question,
  currentActivity,
  startedAt,
  failedSteps,
  textPreview,
}: {
  current?: GooseTraceState | null;
  question: string;
  currentActivity: string;
  startedAt: number;
  failedSteps: IntelligentReportTraceStep[];
  textPreview: string;
}): GooseTraceState => ({
  question: current?.question || question,
  currentActivity,
  processing: false,
  startedAt: current?.startedAt || startedAt,
  status: 'failed',
  steps: upsertTraceSteps(current?.steps || [], failedSteps),
  textPreview,
  totalMs: current?.totalMs || 0,
});
