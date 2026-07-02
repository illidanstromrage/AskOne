import {
  buildGooseRuntimeKey,
  resolveDeepAnalysisRuntimeScope,
} from './runtimeScope';

describe('goose platform runtime scope', () => {
  const originalRuntimeScope = process.env.ASK_PLUS_RUNTIME_SCOPE;

  afterEach(() => {
    if (originalRuntimeScope === undefined) {
      delete process.env.ASK_PLUS_RUNTIME_SCOPE;
    } else {
      process.env.ASK_PLUS_RUNTIME_SCOPE = originalRuntimeScope;
    }
  });

  test('defaults Deep Analysis to user and project isolation', () => {
    delete process.env.ASK_PLUS_RUNTIME_SCOPE;

    expect(resolveDeepAnalysisRuntimeScope()).toBe('user_project');
    expect(
      buildGooseRuntimeKey({
        mode: 'deepAnalysis',
        scope: resolveDeepAnalysisRuntimeScope(),
        userId: 'analyst@example.com',
        projectId: 23,
        sessionId: 'apx_1',
      }),
    ).toBe('user-analyst-example.com-project-23');
  });

  test('keeps project sharing explicit and session hard isolation explicit', () => {
    expect(
      buildGooseRuntimeKey({
        mode: 'deepAnalysis',
        scope: 'project',
        userId: 'u1',
        projectId: 23,
        sessionId: 'apx_1',
      }),
    ).toBe('project-23');
    expect(
      buildGooseRuntimeKey({
        mode: 'deepAnalysis',
        scope: 'session',
        userId: 'u1',
        projectId: 23,
        sessionId: 'apx_1',
      }),
    ).toBe('user-u1-project-23-session-apx_1');
  });

  test('falls back to the safe user-project scope for unknown env values', () => {
    process.env.ASK_PLUS_RUNTIME_SCOPE = 'projectish';

    expect(resolveDeepAnalysisRuntimeScope()).toBe('user_project');
  });
});
