import { renderToStaticMarkup } from 'react-dom/server';
import PromptInput from './Input';

describe('PromptInput goose variant', () => {
  test('marks the composer as Goose-like without removing core controls or attachment formats', () => {
    const markup = renderToStaticMarkup(
      <PromptInput
        question=""
        isProcessing={false}
        onAsk={async () => {}}
        inputProps={{ placeholder: 'Ask Goose style' }}
        enableAttachments
        enableCapabilityMenu
        variant="goose"
      />,
    );

    expect(markup).toContain('data-askone-prompt-variant="goose"');
    expect(markup).toContain('data-askone-capability-boundary="ask-plus"');
    expect(markup).toContain('data-askone-attachment-dropzone="true"');
    expect(markup).toContain('Ask Goose style');
    expect(markup).toContain('aria-label="plus"');
    expect(markup).toContain('aria-label="send"');
    expect(markup).toContain('.xls');
    expect(markup).toContain('.xlsm');
    expect(markup).toContain('.ppt');
    expect(markup).toContain('.tsv');
  });

  test('keeps the Ask Lite composer Goose-like but capability-free', () => {
    const markup = renderToStaticMarkup(
      <PromptInput
        question=""
        isProcessing={false}
        onAsk={async () => {}}
        inputProps={{ placeholder: '问一下数据' }}
        enableAttachments={false}
        enableCapabilityMenu={false}
        enableMcpPlaceholder={false}
        variant="goose"
      />,
    );

    expect(markup).toContain('data-askone-prompt-variant="goose"');
    expect(markup).toContain('data-askone-capability-boundary="ask-lite"');
    expect(markup).toContain('问一下数据');
    expect(markup).toContain('aria-label="send"');
    expect(markup).not.toContain('data-askone-attachment-dropzone="true"');
    expect(markup).not.toContain('type="file"');
    expect(markup).not.toContain('aria-label="plus"');
    expect(markup).not.toContain('aria-label="paper-clip"');
  });
});
