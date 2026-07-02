import { renderToStaticMarkup } from 'react-dom/server';
import AskingWorkbenchModeBar from './ModeBar';

describe('AskingWorkbenchModeBar', () => {
  test('renders a quieter Goose-like session header variant', () => {
    const markup = renderToStaticMarkup(
      <AskingWorkbenchModeBar
        mode="analyst"
        title="客户增长分析"
        runtimeStatus="RUNNING"
        runtimeName="askone-runtime"
        onModeChange={() => {}}
        variant="goose"
      />,
    );

    expect(markup).toContain('data-askone-modebar-variant="goose"');
    expect(markup).toContain('客户增长分析');
    expect(markup).toContain('运行中');
    expect(markup).not.toContain('linear-gradient(90deg');
  });
});
