type AskNativeEvidenceInput = {
  askNative?: any;
  traceId?: string | null;
  queryId?: string | null;
};

const uniq = (items: string[]) => [...new Set(items.filter(Boolean))];

const isFailedToolCall = (toolCall: any) => {
  const status = String(toolCall?.status || '').toLowerCase();
  return (
    toolCall?.result?.ok === false ||
    Boolean(toolCall?.result?.error) ||
    ['failed', 'error', 'cancelled', 'canceled', 'stopped'].includes(status)
  );
};

export const buildAskNativeEvidence = ({
  askNative,
  traceId,
  queryId,
}: AskNativeEvidenceInput) => {
  if (!askNative) return undefined;

  const trace = askNative.trace || {};
  const artifacts = askNative.artifacts || {};
  const toolCalls = Array.isArray(askNative.toolCalls)
    ? askNative.toolCalls
    : Array.isArray(artifacts.toolCalls)
      ? artifacts.toolCalls
      : [];
  const mcpTags = Array.isArray(trace.mcpServers)
    ? trace.mcpServers.map((server: any) =>
        server?.name ? `mcp:${server.name}` : '',
      )
    : [];
  const toolTags = toolCalls.map((toolCall: any) =>
    toolCall?.name ? `tool:${toolCall.name}` : '',
  );

  return {
    runtimeStatus:
      artifacts.status ||
      askNative.runtimeMode ||
      trace.runtimeMode ||
      trace.runtimeStatus,
    runtimeKey: trace.runtimeKey || trace.containerName || '',
    executionId: queryId || trace.gooseSessionId || '',
    traceId: traceId || trace.traceId || '',
    question: artifacts.question || trace.question || '',
    liveActivity: artifacts.liveActivity || trace.liveActivity,
    toolCalls,
    artifactKinds: uniq([...mcpTags, ...toolTags]),
    failedToolCallCount: toolCalls.filter(isFailedToolCall).length,
  };
};
