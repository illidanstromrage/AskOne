import {
  getDefaultLandingPathForModules,
  getFunctionalModuleForApiPath,
  getFunctionalModuleForPath,
  normalizeFunctionalModules,
} from './functionalModules';

describe('functionalModules', () => {
  it('normalizes aliases and removes unknown modules', () => {
    expect(
      normalizeFunctionalModules([
        'ask-plus',
        'api',
        'digital-employees',
        'unknown',
        'ask',
      ]),
    ).toEqual(['ask', 'api-management', 'runtime']);
  });

  it('resolves guarded pages to functional modules', () => {
    expect(getFunctionalModuleForPath('/home/dashboard')).toBe('dashboard');
    expect(getFunctionalModuleForPath('/home/ask-plus/apx_1')).toBe('ask');
    expect(getFunctionalModuleForPath('/home/thread_1')).toBe('ask');
    expect(getFunctionalModuleForPath('/modeling?readonly=1')).toBe('modeling');
    expect(getFunctionalModuleForPath('/knowledge/instructions')).toBe(
      'knowledge',
    );
    expect(getFunctionalModuleForPath('/digital-employees')).toBe('runtime');
    expect(getFunctionalModuleForPath('/api-management/history')).toBe(
      'api-management',
    );
    expect(getFunctionalModuleForPath('/settings')).toBe('settings');
    expect(getFunctionalModuleForPath('/login')).toBeNull();
  });

  it('chooses the first allowed landing page by product priority', () => {
    expect(getDefaultLandingPathForModules(['settings', 'ask'])).toBe('/home');
    expect(getDefaultLandingPathForModules(['runtime'])).toBe(
      '/digital-employees',
    );
    expect(getDefaultLandingPathForModules([])).toBeNull();
  });

  it('resolves public v1 API paths to functional modules', () => {
    expect(getFunctionalModuleForApiPath('/api/v1/unknown')).toBeNull();
    expect(getFunctionalModuleForApiPath('/api/v1/stream/generate_sql')).toBe(
      'ask',
    );
    expect(getFunctionalModuleForApiPath('/api/v1/run_sql')).toBe('ask');
    expect(getFunctionalModuleForApiPath('/api/v1/models')).toBe('modeling');
    expect(getFunctionalModuleForApiPath('/api/v1/knowledge/sql_pairs')).toBe(
      'knowledge',
    );
    expect(
      getFunctionalModuleForApiPath('/api/api-management/usage-analytics'),
    ).toBe('api-management');
    expect(getFunctionalModuleForApiPath('/api/auth/me')).toBeNull();
  });
});
