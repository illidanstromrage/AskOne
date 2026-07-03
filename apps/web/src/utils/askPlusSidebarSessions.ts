export type AskPlusSidebarSession = {
  id: string;
  name: string;
  status?: string;
  runtimeStatus?: string;
  workStatus?: string | null;
  isRunning?: boolean;
  sessionKind?: string | null;
};

export const mergeAskPlusSidebarSession = (
  sessions: AskPlusSidebarSession[] = [],
  patch: AskPlusSidebarSession,
) => {
  const id = String(patch.id || '');
  if (!id) return sessions;
  const nextPatch = {
    ...patch,
    id,
  };
  const index = sessions.findIndex((session) => String(session.id) === id);
  if (index < 0) return [nextPatch, ...sessions];
  return sessions.map((session, currentIndex) =>
    currentIndex === index ? { ...session, ...nextPatch } : session,
  );
};
