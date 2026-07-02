import { renderToStaticMarkup } from 'react-dom/server';
import AskOneSqlResultTab from './AskOneSqlResultTab';

jest.mock('@/components/pages/home/result/ResultSqlPanel', () => ({
  __esModule: true,
  default: ({ code }: { code: string }) => (
    <pre data-testid="sql-panel">{code}</pre>
  ),
}));

jest.mock('@/components/pages/home/result/ResultActionBar', () => ({
  __esModule: true,
  default: () => <div data-testid="result-actions" />,
}));

const baseProps = {
  answer: { sql: 'select * from orders' },
  executedSql: '',
  hasExecutedSql: false,
  canPreviewSql: false,
  canAdjustSql: false,
  canPersistSql: false,
  canSaveAsView: false,
  canPinResult: false,
  previewingSql: false,
  adjustingSql: false,
  savingSqlPair: false,
  savingView: false,
  pinningDashboard: false,
  sqlPairSaved: false,
  viewSaved: false,
  dashboardPinned: false,
  onPreviewSql: jest.fn(),
  onOpenSqlModal: jest.fn(),
  onSaveSqlPair: jest.fn(),
  onOpenSaveViewModal: jest.fn(),
  onPinToDashboard: jest.fn(),
};

describe('AskOneSqlResultTab', () => {
  test('keeps SQL visible while suppressing the default explanation in goose mode', () => {
    const markup = renderToStaticMarkup(
      <AskOneSqlResultTab {...baseProps} variant="goose" />,
    );

    expect(markup).toContain('data-askone-sql-tab-variant="goose"');
    expect(markup).toContain('select * from orders');
    expect(markup).not.toContain('默认展示 AskOne SQL');
  });

  test('keeps the explanatory banner in the default variant', () => {
    const markup = renderToStaticMarkup(<AskOneSqlResultTab {...baseProps} />);

    expect(markup).toContain('data-askone-sql-tab-variant="default"');
    expect(markup).toContain('默认展示 AskOne SQL');
  });
});
