const TERMINAL_ARTIFACT_STATUSES = new Set([
  'FINISHED',
  'SUCCEEDED',
  'SUCCESS',
  'FAILED',
  'ERROR',
  'CANCELLED',
  'CANCELED',
  'STOPPED',
]);

export const isTerminalAskPlusArtifacts = (artifacts: any = {}) => {
  const status = String(artifacts?.status || '').toUpperCase();
  if (TERMINAL_ARTIFACT_STATUSES.has(status)) return true;
  return artifacts?.processing === false;
};

export const mergeAskPlusLiveProgressArtifacts = ({
  artifacts,
  liveActivity,
  toolCalls,
}: {
  artifacts: any;
  liveActivity: any;
  toolCalls?: any[];
}) => {
  if (isTerminalAskPlusArtifacts(artifacts)) return null;
  return {
    ...artifacts,
    liveActivity,
    ...(toolCalls?.length ? { toolCalls } : {}),
  };
};
