import { classifyAskPlusFailure } from './failureClassification';

describe('Ask+ failure classification', () => {
  test.each([
    ['MCP policy denied', 'TOOL_POLICY_DENIED'],
    ['SQL safety blocked: only SELECT is allowed', 'SQL_SAFETY_BLOCKED'],
    [
      'askdata.python 安全检查未通过：import os blocked',
      'PYTHON_SAFETY_BLOCKED',
    ],
    ['Python timed out after 120000ms', 'PYTHON_TIMEOUT'],
    ['Artifact registration failed: HTTP 500', 'ARTIFACT_REGISTRATION_FAILED'],
    ['Ask+ runtime 未就绪：health check failed', 'RUNTIME_NOT_READY'],
    ['OpenAI provider error: invalid api key', 'LLM_PROVIDER_FAILED'],
  ])('classifies %s as %s', (message, code) => {
    expect(classifyAskPlusFailure(message).code).toBe(code);
  });

  test('returns a stable user message and technical detail', () => {
    expect(classifyAskPlusFailure('Python timed out after 120000ms')).toEqual({
      code: 'PYTHON_TIMEOUT',
      title: 'Python 执行超时',
      userMessage: '分析代码运行时间超过限制，请缩小数据范围或拆分任务。',
      technicalDetail: 'Python timed out after 120000ms',
    });
  });
});
