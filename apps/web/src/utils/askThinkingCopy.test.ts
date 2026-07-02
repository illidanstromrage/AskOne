import { ASK_THINKING_LABEL } from './askThinkingCopy';

describe('ordinary Ask thinking copy', () => {
  test('uses a Goose-like Chinese running status without leaking thinking copy', () => {
    expect(ASK_THINKING_LABEL).toBe('模型正在组织回答');
    expect(ASK_THINKING_LABEL).not.toContain('thinking');
  });
});
