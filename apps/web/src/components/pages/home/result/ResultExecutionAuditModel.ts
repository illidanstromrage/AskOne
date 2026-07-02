export const getMessageRuntimeInspection = (message: any) =>
  message?.artifacts?.runtimeInspection ||
  message?.execution?.outputArtifacts?.runtimeInspection ||
  null;

export const hasExecutionAudit = ({
  message,
  execution,
  toolLogs,
  runtimeInspection,
}: {
  message?: any;
  execution?: any;
  toolLogs?: any[];
  runtimeInspection?: any;
}) =>
  Boolean(
    execution ||
      message?.execution ||
      toolLogs?.length ||
      message?.toolLogs?.length ||
      message?.artifacts?.executionId ||
      runtimeInspection ||
      getMessageRuntimeInspection(message),
  );
