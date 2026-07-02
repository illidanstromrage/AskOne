import { copyTextToClipboard } from './clipboard';

describe('copyTextToClipboard', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    'navigator',
  );
  const originalDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    'document',
  );

  afterEach(() => {
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    } else {
      Reflect.deleteProperty(globalThis, 'navigator');
    }
    if (originalDocument) {
      Object.defineProperty(globalThis, 'document', originalDocument);
    } else {
      Reflect.deleteProperty(globalThis, 'document');
    }
    jest.restoreAllMocks();
  });

  test('uses async clipboard when available', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText } },
    });

    await expect(copyTextToClipboard('select 1')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('select 1');
  });

  test('falls back to textarea copy when async clipboard is rejected', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: jest.fn().mockRejectedValue(new Error('blocked')),
        },
      },
    });
    const execCommand = jest.fn().mockReturnValue(true);
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        body: {
          appendChild: jest.fn(),
          removeChild: jest.fn(),
        },
        createElement: jest.fn().mockReturnValue({
          value: '',
          style: {},
          setAttribute: jest.fn(),
          focus: jest.fn(),
          select: jest.fn(),
          setSelectionRange: jest.fn(),
        }),
        execCommand,
        getSelection: jest.fn().mockReturnValue({ rangeCount: 0 }),
      },
    });

    await expect(copyTextToClipboard('select 1')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });
});
