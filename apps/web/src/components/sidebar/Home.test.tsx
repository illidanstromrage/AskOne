import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Home from './Home';
import useAppContext from '@/hooks/useAppContext';
import { useDashboardsQuery } from '@/apollo/client/graphql/dashboard.generated';

jest.mock('next/link', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const React = require('react');
  return React.forwardRef(
    (
      {
        href,
        children,
        ...props
      }: {
        href: string | { pathname?: string };
        children: React.ReactNode;
      },
      ref,
    ) =>
      React.createElement(
        'a',
        {
          ...props,
          ref,
          href: typeof href === 'string' ? href : href?.pathname || '',
        },
        children,
      ),
  );
});

jest.mock('next/router', () => ({
  useRouter: jest.fn(() => ({
    pathname: '/home',
    query: {},
    push: jest.fn(),
  })),
}));

jest.mock('next/navigation', () => ({
  useParams: jest.fn(() => ({})),
  useRouter: jest.fn(() => ({
    push: jest.fn(),
  })),
}));

jest.mock('@/hooks/useAppContext', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('@/apollo/client/graphql/dashboard.generated', () => ({
  useCreateDashboardMutation: jest.fn(() => [jest.fn()]),
  useDashboardsQuery: jest.fn(() => ({ data: { dashboards: [] } })),
  useUpdateDashboardMutation: jest.fn(() => [jest.fn(), { loading: false }]),
}));

jest.mock('./home/ThreadTree', () => ({
  __esModule: true,
  default: (props: any) => (
    <section
      data-thread-tree={props.groupName}
      data-collapsed={String(Boolean(props.collapsed))}
      data-smart-report-count={String(
        (props.threads || []).filter(
          (item: any) => item.sessionKind === 'intelligent_report',
        ).length,
      )}
    />
  ),
}));

const renderHome = (
  modules: string[],
  data: { threads?: any[]; askPlusSessions?: any[] } = {},
) => {
  (useAppContext as jest.Mock).mockReturnValue({
    data: {
      permissions: { modules },
    },
    loading: false,
    status: 200,
    error: null,
  });

  return renderToStaticMarkup(
    React.createElement(Home, {
      data: {
        threads: data.threads || [],
        askPlusSessions: data.askPlusSessions || [],
      },
      onSelect: jest.fn(),
      onDelete: jest.fn(),
      onRename: jest.fn(),
    }),
  );
};

describe('Home sidebar permissions', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('hides modeling and knowledge shortcuts when current project only allows ask', () => {
    const html = renderHome(['ask']);

    expect(html).not.toContain('数据模型');
    expect(html).not.toContain('业务术语');
    expect(html).not.toContain('问题与 SQL');
  });

  test('shows modeling and knowledge shortcuts when current project allows them', () => {
    const html = renderHome(['ask', 'modeling', 'knowledge']);

    expect(html).toContain('数据模型');
    expect(html).toContain('业务术语');
    expect(html).toContain('问题与 SQL');
  });

  test('skips dashboard query when current project does not allow dashboard', () => {
    renderHome(['ask']);

    expect(useDashboardsQuery).toHaveBeenCalledWith({ skip: true });
  });

  test('loads dashboards when current project allows dashboard', () => {
    renderHome(['ask', 'dashboard']);

    expect(useDashboardsQuery).toHaveBeenCalledWith({ skip: false });
  });

  test('renders collapsible groups for Ask Lite and Deep Analysis histories', () => {
    const html = renderHome(['ask']);

    expect(html).toContain('data-thread-tree="通用问数"');
    expect(html).toContain('data-thread-tree="深度分析"');
    expect(html).toContain('data-collapsed="false"');
  });

  test('passes intelligent report sessions into the Ask+ history group', () => {
    const html = renderHome(['ask'], {
      askPlusSessions: [
        {
          id: 'apx_report_1',
          name: '智能报表',
          sessionKind: 'intelligent_report',
        },
      ],
    });

    expect(html).toContain('data-thread-tree="深度分析"');
    expect(html).toContain('data-smart-report-count="1"');
  });
});
