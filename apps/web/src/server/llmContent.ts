import { stripReasoningContent } from '@/utils/visibleAssistantContent';

export const stripThinking = (content?: string) =>
  stripReasoningContent(content).trim();
