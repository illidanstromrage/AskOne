import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef } from 'react';
import styled from 'styled-components';
import { nextTick } from '@/utils/time';
import usePromptThreadStore from './store';
import AnswerResult from './AnswerResult';
import { makeIterable, IterableComponent } from '@/utils/iteration';
import { getIsFinished } from '@/hooks/useAskPrompt';
import { getAnswerIsFinished } from '@/components/pages/home/promptThread/TextBasedAnswer';
import {
  RecommendedQuestionsTask,
  ThreadResponse,
} from '@/apollo/client/graphql/__types__';
import { SelectQuestionProps } from '@/components/pages/home/RecommendedQuestions';
import {
  getPromptThreadScrollSignature,
  isNearScrollBottom,
  PromptThreadScrollSignature,
  shouldAutoScrollPromptThread,
} from '@/utils/promptThreadScroll';
import { GooseLikeThreadSurface } from '@/components/pages/home/gooseLike/GooseLikeThread';

export interface RecommendedQuestionsProps {
  data: RecommendedQuestionsTask;
  show: boolean;
  onSelect: ({ question, sql }: SelectQuestionProps) => void;
}

const StyledPromptThread = styled(GooseLikeThreadSurface)`
  margin: 0 auto 184px;
  padding-top: 28px;
  font-size: 13px;
  line-height: 1.6;

  h4.ant-typography {
    margin-top: 10px;
  }

  .ant-typography pre {
    border: none;
    border-radius: 4px;
  }

  button {
    vertical-align: middle;
  }

  @media (max-width: 920px) {
    width: calc(100vw - 32px);
    margin-bottom: 168px;
    padding-top: 22px;
  }
`;

const AnswerResultTemplate: React.FC<
  IterableComponent<ThreadResponse> & {
    motion: boolean;
    onInitPreviewDone: () => void;
  }
> = ({ data, index, motion, onInitPreviewDone, ...threadResponse }) => {
  const { id } = threadResponse;
  const lastResponseId = data[data.length - 1].id;
  const isLastThreadResponse = id === lastResponseId;

  return (
    <div
      key={`${id}-${index}`}
      data-guideid={isLastThreadResponse ? `last-answer-result` : undefined}
    >
      <AnswerResult
        motion={motion}
        isOpeningQuestion={index === 0}
        isLastThreadResponse={isLastThreadResponse}
        onInitPreviewDone={onInitPreviewDone}
        threadResponse={threadResponse}
      />
    </div>
  );
};

const AnswerResultIterator = makeIterable(AnswerResultTemplate);

export default function PromptThread() {
  const router = useRouter();
  const divRef = useRef<HTMLElement>(null);
  const scrollSignatureRef = useRef<PromptThreadScrollSignature | null>(null);
  const store = usePromptThreadStore();
  const { data } = store;

  const responses = useMemo(() => data?.responses || [], [data?.responses]);

  const getScrollContainer = () => divRef.current?.parentElement || null;

  const triggerScrollToBottom = (behavior?: ScrollBehavior) => {
    const contentLayout = getScrollContainer();

    if (contentLayout) {
      contentLayout.scrollTo({
        top: contentLayout.scrollHeight,
        behavior,
      });
    }
  };

  useEffect(() => {
    scrollSignatureRef.current = null;
    nextTick().then(() => triggerScrollToBottom('auto'));
  }, [router.query]);

  useEffect(() => {
    const contentLayout = getScrollContainer();
    const previous = scrollSignatureRef.current;
    const next = getPromptThreadScrollSignature(responses);
    const wasNearBottom = isNearScrollBottom(contentLayout);
    const lastResponse = responses[responses.length - 1];
    const isLastResponseFinished =
      getIsFinished(lastResponse?.askingTask?.status) ||
      getAnswerIsFinished(lastResponse?.answerDetail?.status);
    scrollSignatureRef.current = next;

    nextTick().then(() => {
      if (
        !shouldAutoScrollPromptThread({
          previous,
          next,
          wasNearBottom,
        })
      )
        return;
      triggerScrollToBottom(isLastResponseFinished ? 'auto' : 'smooth');
    });
  }, [responses]);

  const onInitPreviewDone = () => {
    if (!isNearScrollBottom(getScrollContainer())) return;
    triggerScrollToBottom();
  };

  return (
    <StyledPromptThread ref={divRef}>
      <AnswerResultIterator
        data={responses}
        onInitPreviewDone={onInitPreviewDone}
      />
    </StyledPromptThread>
  );
}
