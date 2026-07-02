import { Path } from '@/utils/enum';
import { FunctionalModule } from '@/lib/functionalModules';

export function canUseProjectPath(pathname: string, modules: string[]) {
  const functionalModule = getProjectModuleForPath(pathname);
  return !functionalModule || modules.includes(functionalModule);
}

export function getProjectModuleForPath(
  pathname: string,
): FunctionalModule | null {
  if (pathname === Path.HomeDashboard) return 'dashboard';
  if (pathname.startsWith(Path.Home)) return 'ask';
  if (pathname.startsWith(Path.Modeling)) return 'modeling';
  if (pathname.startsWith(Path.DigitalEmployees)) return 'runtime';
  if (pathname.startsWith(Path.APIManagement)) return 'api-management';
  if (pathname.startsWith(Path.Settings)) return 'settings';
  return null;
}

export function getProjectFallbackPath(modules: string[]) {
  const modulePathMap: Array<{ module: FunctionalModule; path: string }> = [
    { module: 'dashboard', path: Path.HomeDashboard },
    { module: 'ask', path: Path.Home },
    { module: 'modeling', path: Path.Modeling },
    { module: 'runtime', path: Path.DigitalEmployees },
    { module: 'api-management', path: Path.APIManagementHistory },
    { module: 'settings', path: Path.Settings },
  ];
  return (
    modulePathMap.find((item) => modules.includes(item.module))?.path ||
    Path.Home
  );
}

export function getProjectSwitchDestination({
  pathname,
  asPath,
  modules,
}: {
  pathname: string;
  asPath?: string;
  modules: string[];
}) {
  const currentPath = String(asPath || pathname || '').split(/[?#]/)[0];

  if (!canUseProjectPath(pathname, modules)) {
    return getProjectFallbackPath(modules);
  }

  if (
    pathname === Path.Thread ||
    (/^\/home\/[^/]+$/.test(currentPath) &&
      currentPath !== Path.Home &&
      currentPath !== Path.HomeDashboard &&
      currentPath !== Path.HomeAskPlus)
  )
    return Path.Home;
  if (
    pathname.startsWith(`${Path.HomeAskPlus}/`) ||
    currentPath.startsWith(`${Path.HomeAskPlus}/`)
  )
    return Path.HomeAskPlus;
  if (pathname === Path.HomeDashboard && asPath !== Path.HomeDashboard) {
    return Path.HomeDashboard;
  }

  return null;
}
