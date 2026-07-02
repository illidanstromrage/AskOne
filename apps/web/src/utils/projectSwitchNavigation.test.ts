import { Path } from '@/utils/enum';
import {
  getProjectFallbackPath,
  getProjectSwitchDestination,
} from './projectSwitchNavigation';

describe('project switch navigation', () => {
  test('moves fast ask thread detail back to fast ask home', () => {
    expect(
      getProjectSwitchDestination({
        pathname: Path.Thread,
        asPath: '/home/123',
        modules: ['ask'],
      }),
    ).toBe(Path.Home);
  });

  test('moves ask plus session detail back to ask plus home', () => {
    expect(
      getProjectSwitchDestination({
        pathname: '/home/ask-plus/[id]',
        asPath: '/home/ask-plus/session-1',
        modules: ['ask'],
      }),
    ).toBe(Path.HomeAskPlus);
  });

  test('moves ask plus detail back even when next router pathname is stale', () => {
    expect(
      getProjectSwitchDestination({
        pathname: Path.Home,
        asPath: '/home/ask-plus/session-1',
        modules: ['ask'],
      }),
    ).toBe(Path.HomeAskPlus);
  });

  test('moves fast ask detail back even when next router pathname is stale', () => {
    expect(
      getProjectSwitchDestination({
        pathname: Path.Home,
        asPath: '/home/123',
        modules: ['ask'],
      }),
    ).toBe(Path.Home);
  });

  test('drops old dashboard id query on project switch', () => {
    expect(
      getProjectSwitchDestination({
        pathname: Path.HomeDashboard,
        asPath: '/home/dashboard?dashboardId=7',
        modules: ['dashboard'],
      }),
    ).toBe(Path.HomeDashboard);
  });

  test('falls back when current module is no longer available', () => {
    expect(
      getProjectSwitchDestination({
        pathname: Path.Home,
        asPath: Path.Home,
        modules: ['modeling'],
      }),
    ).toBe(Path.Modeling);
  });

  test('keeps module root when it has no project object id', () => {
    expect(
      getProjectSwitchDestination({
        pathname: Path.Home,
        asPath: Path.Home,
        modules: ['ask'],
      }),
    ).toBeNull();
  });

  test('uses dashboard before ask as default fallback', () => {
    expect(getProjectFallbackPath(['ask', 'dashboard'])).toBe(
      Path.HomeDashboard,
    );
  });

  test('uses api management as a fallback when it is the only available module', () => {
    expect(getProjectFallbackPath(['api-management'])).toBe(
      Path.APIManagementHistory,
    );
  });

  test('leaves api management when switched project no longer allows it', () => {
    expect(
      getProjectSwitchDestination({
        pathname: Path.APIManagementHistory,
        asPath: Path.APIManagementHistory,
        modules: ['dashboard'],
      }),
    ).toBe(Path.HomeDashboard);
  });
});
