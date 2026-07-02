import {
  EMPTY_LLM_OUTPUT_USER_MESSAGE,
  formatAskPlusExecutionError,
} from './executionError';

describe('ask plus execution error formatting', () => {
  test('maps empty model output and unavailable channels to a configuration hint', () => {
    expect(
      formatAskPlusExecutionError(
        new Error('LLM_EMPTY_RESPONSE: 当前模型没有返回可展示文本'),
      ),
    ).toBe(EMPTY_LLM_OUTPUT_USER_MESSAGE);

    expect(
      formatAskPlusExecutionError(
        new Error(
          'No available channel for model MiniMax-M3 under group default',
        ),
      ),
    ).toBe(EMPTY_LLM_OUTPUT_USER_MESSAGE);
  });

  test('maps provider authentication failures to an actionable LLM profile hint', () => {
    expect(
      formatAskPlusExecutionError(
        new Error(
          'Authentication error: Authentication failed for http://example/v1/chat/completions. Status: 401 Unauthorized. Response: Invalid token.',
        ),
      ),
    ).toContain('模型渠道鉴权失败');
  });
});
