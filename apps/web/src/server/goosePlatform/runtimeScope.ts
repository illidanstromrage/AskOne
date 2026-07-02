export type DeepAnalysisRuntimeScope = 'project' | 'user_project' | 'session';

export type GooseRuntimeMode = 'askLite' | 'deepAnalysis';

export type GooseRuntimeKeyInput = {
  mode: GooseRuntimeMode;
  scope: DeepAnalysisRuntimeScope;
  userId: string | number;
  projectId: string | number;
  sessionId?: string | number | null;
};

export const sanitizeRuntimeKeyPart = (value: string | number) =>
  String(value)
    .replace(/[^a-zA-Z0-9_.-]/g, '-')
    .slice(0, 48);

export const normalizeDeepAnalysisRuntimeScope = (
  value?: string | null,
): DeepAnalysisRuntimeScope => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');
  if (['project', 'project_shared', 'shared_project'].includes(normalized)) {
    return 'project';
  }
  if (
    ['session', 'user_project_session', 'user_session', 'per_session'].includes(
      normalized,
    )
  ) {
    return 'session';
  }
  if (
    ['user', 'user_project', 'project_user', 'per_user_project'].includes(
      normalized,
    )
  ) {
    return 'user_project';
  }
  return 'user_project';
};

export const resolveDeepAnalysisRuntimeScope = (
  env: Record<string, string | undefined> = process.env,
) => normalizeDeepAnalysisRuntimeScope(env.ASK_PLUS_RUNTIME_SCOPE);

export const buildGooseRuntimeKey = ({
  mode,
  scope,
  userId,
  projectId,
  sessionId,
}: GooseRuntimeKeyInput) => {
  if (mode === 'askLite') return 'ask-lite-service';
  const normalizedScope = normalizeDeepAnalysisRuntimeScope(scope);
  const parts = [
    normalizedScope === 'project'
      ? ''
      : `user-${sanitizeRuntimeKeyPart(userId)}`,
    `project-${sanitizeRuntimeKeyPart(projectId)}`,
    normalizedScope === 'session' && sessionId
      ? `session-${sanitizeRuntimeKeyPart(sessionId)}`
      : '',
  ].filter(Boolean);
  return parts.join('-');
};
