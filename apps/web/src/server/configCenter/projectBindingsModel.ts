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
  supersetTarget?: {
    datasetId?: number;
    databaseId?: number;
    datasetName?: string;
  };
};

const readOptionalNumber = (value: any) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
};

const normalizeSupersetTarget = (value: any = {}) => {
  const superset = value?.superset || value?.supersetTarget || {};
  return {
    datasetId: readOptionalNumber(
      superset.datasetId || value?.supersetDatasetId,
    ),
    databaseId: readOptionalNumber(
      superset.databaseId || value?.supersetDatabaseId,
    ),
    datasetName: String(
      superset.datasetName || value?.supersetDatasetName || '',
    ).trim(),
  };
};

export const normalizeProjectBinding = ({
  project,
  configValue = {},
  datasource = null,
  runtimeManagerNodes = [],
}: ProjectBindingInput) => {
  const runtimePlacement = normalizeProjectRuntimePlacement(configValue);
  const supersetTarget = normalizeSupersetTarget(configValue);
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
    supersetTarget,
    supersetConfigured: Boolean(
      supersetTarget.datasetId || supersetTarget.databaseId,
    ),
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

export function normalizeSupersetTargetInput(item: any) {
  const target = normalizeSupersetTarget(item);
  return {
    datasetId: target.datasetId,
    databaseId: target.databaseId,
    datasetName: target.datasetName || '',
  };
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
