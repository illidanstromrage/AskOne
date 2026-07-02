import {
  normalizeProjectRuntimePlacement,
  type RuntimeManagerNode,
  type RuntimePlacementConfig,
} from '@/server/askPlus/runtimePlacement';

export type ProjectBindingInput = {
  project: any;
  configValue?: any;
  datasource?: any;
  runtimeManagerNodes?: RuntimeManagerNode[];
};

export type ProjectBindingSaveInput = {
  projectId: number;
  runtimePlacement: RuntimePlacementConfig;
};

export const normalizeProjectBinding = ({
  project,
  configValue = {},
  datasource = null,
  runtimeManagerNodes = [],
}: ProjectBindingInput) => {
  const runtimePlacement = normalizeProjectRuntimePlacement(configValue);
  return {
    projectId: project.id,
    projectName: project.displayName,
    datasourceType: project.type,
    datasourceKey:
      datasource?.key ||
      configValue.datasourceId ||
      configValue.datasourceKey ||
      '',
    datasourceName: datasource?.value?.displayName || '',
    datasourceStatus: datasource
      ? datasource.value?.status || 'active'
      : 'missing',
    datasourceConfigExists: Boolean(datasource),
    llmProfile: configValue.llmProfile || 'default_generation',
    runtimePlacement,
    runtimeManagerNodeKey: runtimePlacement.nodeKey || '',
    runtimePlacementStatus: resolveRuntimePlacementStatus(
      runtimePlacement,
      runtimeManagerNodes,
    ),
  };
};

export function normalizeRuntimePlacementInput(item: any) {
  const placement = item?.runtimePlacement || {};
  const nodeKey = String(
    placement.nodeKey || item?.runtimeManagerNodeKey || '',
  ).trim();
  if (!nodeKey || placement.mode === 'auto') {
    return { mode: 'auto' as const, nodeKey: '' };
  }
  return { mode: 'node' as const, nodeKey };
}

export function validateRuntimePlacementNodeKeys(
  items: ProjectBindingSaveInput[],
  runtimeManagerNodes: RuntimeManagerNode[],
) {
  const enabledRuntimeNodeKeys = new Set(
    runtimeManagerNodes.filter((node) => node.enabled).map((node) => node.key),
  );
  return [
    ...new Set(
      items
        .map((item) => item.runtimePlacement.nodeKey)
        .filter(
          (nodeKey) =>
            Boolean(nodeKey) && !enabledRuntimeNodeKeys.has(String(nodeKey)),
        ),
    ),
  ];
}

function resolveRuntimePlacementStatus(
  runtimePlacement: RuntimePlacementConfig,
  runtimeManagerNodes: RuntimeManagerNode[],
) {
  const nodeKey = String(runtimePlacement.nodeKey || '').trim();
  if (!nodeKey || runtimePlacement.mode !== 'node') {
    return {
      status: 'auto',
      nodeKey: '',
      nodeLabel: '',
      reason: '跟随平台默认运行节点',
    };
  }
  const node = runtimeManagerNodes.find((item) => item.key === nodeKey);
  if (!node) {
    return {
      status: 'missing',
      nodeKey,
      nodeLabel: '',
      reason: '运行节点不存在',
    };
  }
  if (!node.enabled) {
    return {
      status: 'disabled',
      nodeKey,
      nodeLabel: node.label,
      reason: '运行节点已停用',
    };
  }
  return {
    status: 'ready',
    nodeKey,
    nodeLabel: node.label,
    reason: '运行节点可用',
  };
}
