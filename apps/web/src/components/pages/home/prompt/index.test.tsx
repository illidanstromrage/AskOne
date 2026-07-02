import { renderToStaticMarkup } from 'react-dom/server';
import Prompt from './index';
import { PROCESS_STATE } from '@/utils/enum';

const mockPromptInputProps: any[] = [];

jest.mock('@/components/pages/home/prompt/Input', () => {
  return function MockPromptInput(props: any) {
    mockPromptInputProps.push(props);
    return (
      <div
        data-testid="prompt-input"
        data-variant={props.variant}
        data-enable-attachments={String(Boolean(props.enableAttachments))}
        data-enable-capability-menu={String(
          Boolean(props.enableCapabilityMenu),
        )}
        data-enable-mcp-placeholder={String(
          Boolean(props.enableMcpPlaceholder),
        )}
      />
    );
  };
});

jest.mock('@/components/pages/home/prompt/Result', () => {
  return function MockPromptResult() {
    return <div data-testid="prompt-result" />;
  };
});

jest.mock('@/hooks/useAskProcessState', () => {
  const actual = jest.requireActual('@/hooks/useAskProcessState');
  return {
    ...actual,
    __esModule: true,
    default: () => ({
      currentState: PROCESS_STATE.UNDERSTANDING,
      transitionTo: jest.fn(),
      matchedState: jest.fn(() => PROCESS_STATE.UNDERSTANDING),
      resetState: jest.fn(),
      isFailed: jest.fn(() => false),
    }),
  };
});

const baseProps = {
  onCreateResponse: jest.fn(),
  onStop: jest.fn(),
  onSubmit: jest.fn(),
  onStopPolling: jest.fn(),
  onStopStreaming: jest.fn(),
  onStopRecommend: jest.fn(),
  data: {
    originalQuestion: '',
    historyQuestions: [],
    askingTask: undefined,
    askingStreamTask: '',
    recommendedQuestions: undefined,
  },
  loading: false,
  inputProps: {
    placeholder: 'Ask',
  },
};

describe('Prompt', () => {
  beforeEach(() => {
    mockPromptInputProps.length = 0;
  });

  test('shows the shared floating stop action for ordinary Ask conversation mode', () => {
    const markup = renderToStaticMarkup(
      <Prompt {...baseProps} conversationOnly externalProcessing />,
    );

    expect(markup).toContain('askone-processing-float');
    expect(markup).toContain('data-goose-like-composer="true"');
    expect(markup).toContain('data-processing="true"');
    expect(markup).toContain('问数助手正在执行');
    expect(markup).toContain('停止');
  });

  test('renders ordinary Ask as a Goose-like composer without deep-analysis capabilities', () => {
    const markup = renderToStaticMarkup(
      <Prompt {...baseProps} conversationOnly />,
    );
    const inputProps = mockPromptInputProps[0];

    expect(markup).toContain('data-askone-prompt-mode="ask-lite"');
    expect(markup).toContain('data-variant="goose"');
    expect(markup).toContain('data-enable-attachments="false"');
    expect(markup).toContain('data-enable-capability-menu="false"');
    expect(markup).toContain('data-enable-mcp-placeholder="false"');
    expect(inputProps).toMatchObject({
      enableAttachments: false,
      enableCapabilityMenu: false,
      enableMcpPlaceholder: false,
      variant: 'goose',
    });
  });
});
