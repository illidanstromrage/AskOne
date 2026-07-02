type ResponseLike = {
  id?: string | number | null;
};

type ScrollMetrics = Pick<
  HTMLElement,
  'clientHeight' | 'scrollHeight' | 'scrollTop'
>;

export type PromptThreadScrollSignature = {
  responseCount: number;
  lastResponseId: string | number | null;
};

export const getPromptThreadScrollSignature = (
  responses: ResponseLike[] = [],
): PromptThreadScrollSignature => {
  const lastResponse = responses[responses.length - 1];
  return {
    responseCount: responses.length,
    lastResponseId: lastResponse?.id ?? null,
  };
};

export const isNearScrollBottom = (
  container?: ScrollMetrics | null,
  threshold = 180,
) => {
  if (!container) return true;
  return (
    container.scrollHeight - container.scrollTop - container.clientHeight <=
    threshold
  );
};

export const shouldAutoScrollPromptThread = ({
  previous,
  next,
  wasNearBottom,
}: {
  previous?: PromptThreadScrollSignature | null;
  next: PromptThreadScrollSignature;
  wasNearBottom: boolean;
}) => {
  if (!previous) return true;
  if (previous.responseCount !== next.responseCount) return true;
  if (previous.lastResponseId !== next.lastResponseId) return true;
  return wasNearBottom;
};
