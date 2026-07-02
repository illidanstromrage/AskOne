import axios from 'axios';
import type { RuntimeManagerNode } from './runtimePlacement';

export type RuntimeInspectionInput = {
  sessionId?: string;
  runtimeKey?: string;
  containerId?: string;
  tail?: string | string[] | number;
};

type RuntimeInspectionResponse = Promise<{ data: any }>;

export const managerBaseForNode = (node: RuntimeManagerNode) =>
  node.endpoint.replace(/\/$/, '');

export const withRuntimeManagerNode = (
  summary: any,
  node: RuntimeManagerNode,
) => ({
  ...summary,
  runtimeManagerNodeKey: summary.runtimeManagerNodeKey || node.key,
  runtimeManagerNodeLabel: summary.runtimeManagerNodeLabel || node.label,
  runtimeManagerEndpoint: summary.runtimeManagerEndpoint || node.endpoint,
});

export async function resolveRuntimeManagerNodeForProject({
  projectId,
  nodes,
  requestedNode,
  resolvePlacement,
}: {
  projectId?: number;
  nodes: RuntimeManagerNode[];
  requestedNode?: RuntimeManagerNode | null;
  resolvePlacement: (input: {
    projectId?: number;
    nodes: RuntimeManagerNode[];
  }) => Promise<{ node: RuntimeManagerNode | null }>;
}) {
  if (requestedNode) return requestedNode;
  const placement = await resolvePlacement({
    projectId,
    nodes,
  });
  return placement.node || nodes[0];
}

export async function findRuntimeInspectionAcrossNodes({
  nodes,
  input,
  inspectNode = readRuntimeInspectionFromNode,
}: {
  nodes: RuntimeManagerNode[];
  input: RuntimeInspectionInput;
  inspectNode?: (
    node: RuntimeManagerNode,
    input: RuntimeInspectionInput,
  ) => RuntimeInspectionResponse;
}) {
  let lastError: any = null;
  for (const node of nodes) {
    try {
      return {
        node,
        response: await inspectNode(node, input),
      };
    } catch (error: any) {
      if (error?.response?.status === 404) continue;
      lastError = error;
      if (nodes.length === 1) throw error;
    }
  }
  if (lastError) throw lastError;
  return null;
}

export async function readRuntimeInspectionFromNode(
  node: RuntimeManagerNode,
  input: RuntimeInspectionInput,
) {
  const managerBase = managerBaseForNode(node);
  const tail = input.tail || 240;
  if (input.containerId) {
    return axios.get(
      `${managerBase}/containers/${encodeURIComponent(input.containerId)}/inspect`,
      { params: { tail }, timeout: 8000 },
    );
  }
  if (!input.sessionId && !input.runtimeKey) {
    const error: any = new Error(
      'sessionId, runtimeKey or containerId is required',
    );
    error.response = { status: 400 };
    throw error;
  }
  return axios.get(
    `${managerBase}/sessions/${encodeURIComponent(
      input.sessionId || 'by-runtime-key',
    )}/inspect`,
    {
      params: {
        runtimeKey: input.runtimeKey || undefined,
        tail,
      },
      timeout: 8000,
    },
  );
}
