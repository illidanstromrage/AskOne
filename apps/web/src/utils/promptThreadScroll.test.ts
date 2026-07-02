import {
  getPromptThreadScrollSignature,
  isNearScrollBottom,
  shouldAutoScrollPromptThread,
} from './promptThreadScroll';

describe('promptThreadScroll', () => {
  it('detects whether the user is close enough to the bottom to follow updates', () => {
    expect(
      isNearScrollBottom({
        scrollHeight: 1200,
        scrollTop: 860,
        clientHeight: 260,
      } as HTMLElement),
    ).toBe(true);

    expect(
      isNearScrollBottom({
        scrollHeight: 1200,
        scrollTop: 400,
        clientHeight: 260,
      } as HTMLElement),
    ).toBe(false);
  });

  it('keeps following when a new response appears', () => {
    const previous = getPromptThreadScrollSignature([{ id: 1 }]);
    const next = getPromptThreadScrollSignature([{ id: 1 }, { id: 2 }]);

    expect(
      shouldAutoScrollPromptThread({
        previous,
        next,
        wasNearBottom: false,
      }),
    ).toBe(true);
  });

  it('does not pull the user away from history for same-turn updates', () => {
    const previous = getPromptThreadScrollSignature([{ id: 1 }, { id: 2 }]);
    const next = getPromptThreadScrollSignature([{ id: 1 }, { id: 2 }]);

    expect(
      shouldAutoScrollPromptThread({
        previous,
        next,
        wasNearBottom: false,
      }),
    ).toBe(false);
  });
});
