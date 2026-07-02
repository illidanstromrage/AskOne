import {
  ASK_PLUS_PENDING_INITIAL_PREFIX,
  ASK_PLUS_PROMPT_DRAFT_PREFIX,
  buildAskPlusPendingInitialEntry,
  buildAskPlusPendingInitialPayload,
  buildAskPlusPendingInitialKey,
  buildAskPlusPromptDraftKey,
  stashAskPlusPendingInitial,
  stripAskPlusAttachmentContent,
  takeAskPlusPendingInitial,
} from './askPlusPendingInitial';

describe('Ask+ pending initial helper', () => {
  afterEach(() => {
    delete (global as any).window;
  });

  test('builds a stable session-scoped storage key', () => {
    expect(ASK_PLUS_PENDING_INITIAL_PREFIX).toBe('askPlus:pendingInitial:');
    expect(buildAskPlusPendingInitialKey('apx_123')).toBe(
      'askPlus:pendingInitial:apx_123',
    );
    expect(ASK_PLUS_PROMPT_DRAFT_PREFIX).toBe('askPlus:promptDraft:');
    expect(buildAskPlusPromptDraftKey('new')).toBe('askPlus:promptDraft:new');
  });

  test('strips base64 attachment content from pending storage payloads', () => {
    const attachments = stripAskPlusAttachmentContent([
      {
        id: 'file-1',
        artifactId: 'art_1',
        filename: 'large.pdf',
        contentBase64: 'SHOULD_NOT_BE_STORED',
      },
    ]);

    expect(attachments).toEqual([
      {
        id: 'file-1',
        artifactId: 'art_1',
        filename: 'large.pdf',
      },
    ]);
    expect(
      JSON.stringify(
        buildAskPlusPendingInitialPayload({
          content: '请解析',
          attachments: [
            {
              id: 'file-1',
              artifactId: 'art_1',
              filename: 'large.pdf',
              contentBase64: 'SHOULD_NOT_BE_STORED',
            },
          ],
          pptEngine: 'presentation.deck',
        }),
      ),
    ).not.toContain('SHOULD_NOT_BE_STORED');
  });

  test('builds pending initial storage entries for immediate session navigation', () => {
    const entry = buildAskPlusPendingInitialEntry({
      sessionId: 'apx_123',
      content: '你好',
      attachments: [{ filename: 'a.pdf', contentBase64: 'BASE64' }],
      pptEngine: 'presentation.deck',
    });

    expect(entry.key).toBe('askPlus:pendingInitial:apx_123');
    expect(JSON.parse(entry.value)).toEqual({
      content: '你好',
      attachments: [{ filename: 'a.pdf' }],
      pptEngine: 'presentation.deck',
    });
    expect(entry.value).not.toContain('BASE64');
  });

  test('passes full attachment content through in-memory handoff only', () => {
    const storage: Record<string, string> = {};
    (global as any).window = {
      __askPlusPendingInitialStore: {},
      sessionStorage: {
        getItem: (key: string) => storage[key] || null,
        setItem: (key: string, value: string) => {
          storage[key] = value;
        },
        removeItem: (key: string) => {
          delete storage[key];
        },
      },
    };

    stashAskPlusPendingInitial({
      sessionId: 'apx_456',
      content: '解析附件',
      attachments: [{ filename: 'a.pdf', contentBase64: 'FULL_BASE64' }],
      pptEngine: 'presentation.deck',
    });

    expect(storage['askPlus:pendingInitial:apx_456']).not.toContain(
      'FULL_BASE64',
    );
    expect(takeAskPlusPendingInitial('apx_456')).toEqual({
      content: '解析附件',
      attachments: [{ filename: 'a.pdf', contentBase64: 'FULL_BASE64' }],
      pptEngine: 'presentation.deck',
    });
    expect(takeAskPlusPendingInitial('apx_456')).toBeNull();
  });
});
