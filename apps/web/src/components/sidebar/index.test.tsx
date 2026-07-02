import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Sidebar from './index';
import useAppContext from '@/hooks/useAppContext';

jest.mock('next/router', () => ({
  useRouter: jest.fn(() => ({
    pathname: '/home',
    push: jest.fn(),
  })),
}));

jest.mock('@/hooks/useAppContext', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('./Home', () => ({
  __esModule: true,
  default: () => React.createElement('div', null, 'Home sidebar'),
}));

jest.mock('./Modeling', () => ({
  __esModule: true,
  default: () => React.createElement('div', null, 'Modeling sidebar'),
}));

jest.mock('./APIManagement', () => ({
  __esModule: true,
  default: () => React.createElement('div', null, 'API sidebar'),
}));

const renderSidebar = (modules: string[]) => {
  (useAppContext as jest.Mock).mockReturnValue({
    data: {
      permissions: { modules },
    },
    loading: false,
    status: 200,
    error: null,
  });

  return renderToStaticMarkup(
    React.createElement(Sidebar, {
      data: { threads: [], askPlusSessions: [] },
      onSelect: jest.fn(),
      onDelete: jest.fn(),
      onRename: jest.fn(),
    }),
  );
};

describe('Sidebar permissions', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('hides settings entry when current project does not allow settings', () => {
    const html = renderSidebar(['ask']);

    expect(html).not.toContain('设置');
  });

  test('shows settings entry when current project allows settings', () => {
    const html = renderSidebar(['ask', 'settings']);

    expect(html).toContain('设置');
  });
});
