import { renderToStaticMarkup } from 'react-dom/server';
import AskOneProcessingFloat from './ProcessingFloat';

describe('AskOneProcessingFloat', () => {
  test.each(['问数助手正在执行', '深度分析正在执行'])(
    'renders the shared processing stop affordance for %s',
    (label) => {
      const markup = renderToStaticMarkup(
        <AskOneProcessingFloat label={label} onStop={jest.fn()} />,
      );

      expect(markup).toContain(label);
      expect(markup).toContain('askone-processing-label');
      expect(markup).toContain('askone-processing-dot');
      expect(markup).toContain('askone-stop-action');
      expect(markup).toContain('停止');
    },
  );
});
