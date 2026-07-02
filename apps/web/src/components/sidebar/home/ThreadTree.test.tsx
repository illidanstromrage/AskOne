import { renderToStaticMarkup } from 'react-dom/server';
import ThreadTree from './ThreadTree';

jest.mock('next/navigation', () => ({
  useParams: jest.fn(() => ({})),
  useRouter: jest.fn(() => ({
    push: jest.fn(),
  })),
}));

const baseProps = {
  threads: [
    { id: '1', name: '本月销售额' },
    { id: '2', name: '客户增长分析' },
  ],
  selectedKeys: [],
  onSelect: jest.fn(),
  onRename: jest.fn(),
  onDeleteThread: jest.fn(),
  onCreate: jest.fn(),
};

describe('ThreadTree collapsible groups', () => {
  test('shows thread children and collapse action when expanded', () => {
    const markup = renderToStaticMarkup(
      <ThreadTree
        {...baseProps}
        groupName="通用问数"
        collapsed={false}
        onToggleCollapsed={jest.fn()}
      />,
    );

    expect(markup).toContain('通用问数');
    expect(markup).toContain('(2)');
    expect(markup).toContain('本月销售额');
    expect(markup).toContain('客户增长分析');
    expect(markup).toContain('aria-label="收起通用问数"');
  });

  test('keeps the group header visible and hides thread children when collapsed', () => {
    const markup = renderToStaticMarkup(
      <ThreadTree
        {...baseProps}
        groupName="深度分析"
        collapsed
        onToggleCollapsed={jest.fn()}
      />,
    );

    expect(markup).toContain('深度分析');
    expect(markup).toContain('(2)');
    expect(markup).not.toContain('本月销售额');
    expect(markup).not.toContain('客户增长分析');
    expect(markup).toContain('aria-label="展开深度分析"');
  });
});
