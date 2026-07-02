export interface GroupedQuestion {
  category: string;
  question: string;
  sql: string;
}

export const askFirstUseGuidance = '';

export const askFastModelBoundary = '';

export default function useRecommendedQuestionsInstruction() {
  return {
    recommendedQuestions: [] as GroupedQuestion[],
    generating: false,
    showRetry: false,
    retryReason: askFirstUseGuidance,
    showRecommendedQuestionsPromptMode: false,
    buttonProps: undefined,
    guidanceText: askFirstUseGuidance,
    boundaryText: askFastModelBoundary,
  };
}
