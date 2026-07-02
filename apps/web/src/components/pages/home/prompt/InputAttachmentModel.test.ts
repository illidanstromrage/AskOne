import {
  ASK_PLUS_ATTACHMENT_ACCEPT,
  formatAttachmentSize,
  getAttachmentFingerprint,
  getAttachmentVisualKind,
  inferAttachmentFilename,
  isAskPlusAttachmentAccepted,
} from './Input';

describe('PromptInput attachment model', () => {
  test('accepts common business attachment formats', () => {
    expect(ASK_PLUS_ATTACHMENT_ACCEPT).toContain('.xls');
    expect(ASK_PLUS_ATTACHMENT_ACCEPT).toContain('.xlsx');
    expect(ASK_PLUS_ATTACHMENT_ACCEPT).toContain('.xlsm');
    expect(ASK_PLUS_ATTACHMENT_ACCEPT).toContain('.pptx');
    expect(ASK_PLUS_ATTACHMENT_ACCEPT).toContain('.docx');
    expect(ASK_PLUS_ATTACHMENT_ACCEPT).toContain('.pdf');

    expect(isAskPlusAttachmentAccepted({ name: 'legacy.xls' })).toBe(true);
    expect(isAskPlusAttachmentAccepted({ name: 'macro.xlsm' })).toBe(true);
    expect(isAskPlusAttachmentAccepted({ name: 'sample.tsv' })).toBe(true);
    expect(isAskPlusAttachmentAccepted({ name: 'deck.ppt' })).toBe(true);
    expect(isAskPlusAttachmentAccepted({ type: 'image/png' })).toBe(true);
    expect(
      isAskPlusAttachmentAccepted({
        type: 'application/vnd.ms-excel',
      }),
    ).toBe(true);
    expect(isAskPlusAttachmentAccepted({ name: 'unknown.exe' })).toBe(false);
  });

  test('formats attachment chip sizes compactly', () => {
    expect(formatAttachmentSize(512)).toBe('512 B');
    expect(formatAttachmentSize(2048)).toBe('2 KB');
    expect(formatAttachmentSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });

  test('infers filenames for pasted files without stable names', () => {
    expect(inferAttachmentFilename({ name: '', type: 'image/png' }, 0)).toBe(
      'pasted-image-1.png',
    );
    expect(inferAttachmentFilename({ type: 'text/csv' }, 2)).toBe(
      'pasted-file-3.csv',
    );
    expect(inferAttachmentFilename({ name: 'report.XLS' }, 0)).toBe(
      'report.XLS',
    );
  });

  test('classifies attachment visual kinds for chips', () => {
    expect(getAttachmentVisualKind('report.xls')).toBe('excel');
    expect(getAttachmentVisualKind('slides.pptx')).toBe('ppt');
    expect(getAttachmentVisualKind('memo.doc')).toBe('word');
    expect(getAttachmentVisualKind('contract.pdf')).toBe('pdf');
    expect(getAttachmentVisualKind('screen.png')).toBe('image');
    expect(getAttachmentVisualKind('query.sql')).toBe('text');
  });

  test('builds stable attachment fingerprints for duplicate filtering', () => {
    expect(
      getAttachmentFingerprint({
        filename: 'Sales.XLS',
        size: 2048,
        lastModified: 123,
      }),
    ).toBe('sales.xls:2048:123');
    expect(
      getAttachmentFingerprint({
        name: 'Sales.XLS',
        size: 2048,
        lastModified: 123,
      }),
    ).toBe('sales.xls:2048:123');
  });
});
