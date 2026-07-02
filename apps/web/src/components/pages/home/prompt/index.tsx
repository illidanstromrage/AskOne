import {
  useEffect,
  useMemo,
  useState,
  forwardRef,
  useImperativeHandle,
  useRef,
} from 'react';
import styled from 'styled-components';
import { PROCESS_STATE } from '@/utils/enum';
import PromptInput from '@/components/pages/home/prompt/Input';
import AskOneProcessingFloat from '@/components/pages/home/prompt/ProcessingFloat';
import PromptResult from '@/components/pages/home/prompt/Result';
import useAskProcessState, {
  getIsProcessing,
} from '@/hooks/useAskProcessState';
import { AskPromptData } from '@/hooks/useAskPrompt';
import {
  AskingTaskType,
  CreateThreadInput,
  CreateThreadResponseInput,
} from '@/apollo/client/graphql/__types__';
import {
  buildAskCreateResponsePayload,
  shouldAutoCreateThreadResponse,
} from '@/utils/askExecutionChain';
import {
  buildQuickAskMode,
  QuickAskModelContext,
} from '@/utils/quickAskContext';
import { GooseLikeComposerDock } from '@/components/pages/home/gooseLike/GooseLikeThread';

const shouldShowPromptResult = ({
  showResult,
  type,
  processState,
  error,
}: {
  showResult: boolean;
  type?: AskingTaskType;
  processState: PROCESS_STATE;
  error?: any;
}) => {
  if (!showResult) return false;
  if (error) return true;
  if (
    type === AskingTaskType.GENERAL ||
    type === AskingTaskType.MISLEADING_QUERY
  )
    return true;
  return processState !== PROCESS_STATE.FINISHED;
};

interface Props {
  onCreateResponse: (
    payload: CreateThreadInput | CreateThreadResponseInput,
  ) => Promise<void>;
  onStop: () => void;
  onSubmit: (
    value: string,
    options?: {
      quickAskModel?: QuickAskModelContext | null;
      threadId?: number | null;
    },
  ) => Promise<any>;
  onStopPolling: () => void;
  onStopStreaming: () => void;
  onStopRecommend: () => void;
  data: AskPromptData;
  loading: boolean;
  inputProps: {
    placeholder: string;
  };
  quickAskModel?: QuickAskModelContext | null;
  threadId?: number | null;
  conversationOnly?: boolean;
  externalProcessing?: boolean;
}

interface Attributes {
  submit: (value: string) => void;
  close: () => void;
}

const PromptStyle = styled(GooseLikeComposerDock)`
  transition:
    box-shadow 0.2s ease,
    transform 0.2s ease;

  &:focus-within {
    transform: translateX(-50%) translateY(-1px);
  }

  @media (max-width: 920px) {
    bottom: 14px;

    &:focus-within {
      transform: translateY(-1px);
    }
  }
`;

export default forwardRef<Attributes, Props>(function Prompt(props, ref) {
  const {
    data,
    loading,
    onSubmit,
    onStop,
    onCreateResponse,
    onStopStreaming,
    onStopRecommend,
    inputProps,
    quickAskModel,
    threadId,
    conversationOnly = false,
    externalProcessing = false,
  } = props;
  const askProcessState = useAskProcessState();

  const {
    originalQuestion,
    historyQuestions,
    askingTask,
    askingStreamTask,
    recommendedQuestions,
  } = data;

  const result = useMemo(
    () => ({
      type: askingTask?.type,
      originalQuestion, // original question
      historyQuestions,
      askingStreamTask, // for general answer
      recommendedQuestions, // guiding user to ask
      intentReasoning: askingTask?.intentReasoning || '',
    }),
    [data],
  );
  const [showResult, setShowResult] = useState(false);
  const [question, setQuestion] = useState('');
  const [resultHeight, setResultHeight] = useState(360);
  const [submitError, setSubmitError] = useState(null);
  const [executionQuickAskModel, setExecutionQuickAskModel] =
    useState<QuickAskModelContext | null>(null);
  const autoCreatedTaskRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const lastSubmitRef = useRef<{ value: string; at: number } | null>(null);
  const error = useMemo(
    () => askingTask?.error || submitError,
    [askingTask?.error, submitError],
  );
  const currentProcessState = useMemo(
    () => askProcessState.currentState,
    [askProcessState.currentState],
  );
  const isProcessing = useMemo(
    () => getIsProcessing(currentProcessState) || externalProcessing,
    [currentProcessState, externalProcessing],
  );

  useEffect(() => {
    if (askingTask) {
      const processState = askProcessState.matchedState(askingTask);
      askProcessState.transitionTo(processState);
    }
  }, [askingTask]);

  useEffect(() => {
    if (error) {
      !askProcessState.isFailed() &&
        askProcessState.transitionTo(PROCESS_STATE.FAILED);
    }
  }, [error]);

  useEffect(() => {
    const queryId = askingTask?.queryId;
    const canAutoCreateForType = [
      AskingTaskType.TEXT_TO_SQL,
      AskingTaskType.GENERAL,
    ].includes(askingTask?.type);
    const shouldCreateResponse = shouldAutoCreateThreadResponse({
      showResult: showResult && canAutoCreateForType,
      askingTask,
      autoCreatedTaskId: autoCreatedTaskRef.current,
    });

    if (!shouldCreateResponse) return;

    autoCreatedTaskRef.current = queryId;
    const responseQuickAskModel = executionQuickAskModel ?? quickAskModel;
    onCreateResponse?.(
      buildAskCreateResponsePayload(question, queryId, responseQuickAskModel),
    ).finally(() => {
      setShowResult(false);
    });
  }, [
    askingTask?.queryId,
    askingTask?.status,
    askingTask?.type,
    executionQuickAskModel,
    onCreateResponse,
    question,
    quickAskModel,
    showResult,
  ]);

  // create thread response for recommended question
  const selectRecommendedQuestion = async (payload: {
    question: string;
    sql: string;
  }) => {
    onCreateResponse &&
      (await onCreateResponse({
        ...payload,
        mode: buildQuickAskMode(quickAskModel),
      }));
    closeResult();
  };

  // create thread response for text to sql
  const intentSQLAnswer = async () => {
    onCreateResponse &&
      (await onCreateResponse(
        buildAskCreateResponsePayload(
          question,
          askingTask?.queryId,
          executionQuickAskModel ?? quickAskModel,
        ),
      ));
    setShowResult(false);
  };

  const closeResult = () => {
    askProcessState.resetState();
    setShowResult(false);
    setQuestion('');
    setExecutionQuickAskModel(null);
    onStopStreaming && onStopStreaming();
    onStopRecommend && onStopRecommend();
  };

  const stopProcess = async () => {
    onStop && (await onStop());
    setShowResult(false);
    askProcessState.resetState();
  };

  const runAsk = async (
    value: string,
    options?: {
      quickAskModel?: QuickAskModelContext | null;
    },
  ) => {
    autoCreatedTaskRef.current = null;
    setExecutionQuickAskModel(options?.quickAskModel ?? quickAskModel ?? null);
    setSubmitError(null);
    askProcessState.transitionTo(PROCESS_STATE.UNDERSTANDING);
    setShowResult(true);
    if (conversationOnly && threadId) {
      await onCreateResponse?.(
        buildAskCreateResponsePayload(
          value,
          undefined,
          options?.quickAskModel ?? quickAskModel,
        ),
      );
    }
    await onSubmit?.(value, {
      quickAskModel,
      ...options,
    });
  };

  const submitAsk = async (value: string) => {
    const trimmedValue = value.trim();
    const now = Date.now();
    if (isProcessing || submittingRef.current || !trimmedValue) return;
    if (
      lastSubmitRef.current?.value === trimmedValue &&
      now - lastSubmitRef.current.at < 1200
    ) {
      return;
    }
    submittingRef.current = true;
    lastSubmitRef.current = { value: trimmedValue, at: now };
    setQuestion(trimmedValue);
    setSubmitError(null);
    try {
      await runAsk(trimmedValue, { quickAskModel });
    } catch (error: any) {
      setSubmitError({
        message: error.message || '提交问题失败',
        shortMessage: error.message || '提交问题失败',
      });
      askProcessState.transitionTo(PROCESS_STATE.FAILED);
    } finally {
      submittingRef.current = false;
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      submit: submitAsk,
      close: closeResult,
    }),
    [question, isProcessing, setQuestion, quickAskModel, onSubmit],
  );

  return (
    <PromptStyle
      className="d-flex align-end"
      data-askone-prompt-mode={conversationOnly ? 'ask-lite' : 'ask-classic'}
      processing={conversationOnly && isProcessing}
      processingStatus={
        <AskOneProcessingFloat label="问数助手正在执行" onStop={stopProcess} />
      }
    >
      <PromptInput
        question={question}
        isProcessing={isProcessing}
        onAsk={submitAsk}
        inputProps={inputProps}
        onStop={stopProcess}
        enableAttachments={false}
        enableCapabilityMenu={false}
        enableMcpPlaceholder={false}
        variant="goose"
      />

      {!conversationOnly &&
        shouldShowPromptResult({
          showResult,
          type: result.type,
          processState: currentProcessState,
          error,
        }) && (
          <PromptResult
            data={result}
            height={resultHeight}
            error={error}
            loading={loading}
            processState={currentProcessState}
            onSelectRecommendedQuestion={selectRecommendedQuestion}
            onIntentSQLAnswer={intentSQLAnswer}
            onClose={closeResult}
            onStop={stopProcess}
            onResize={setResultHeight}
          />
        )}
    </PromptStyle>
  );
});
