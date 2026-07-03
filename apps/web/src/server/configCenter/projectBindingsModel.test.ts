import {
  normalizeProjectBinding,
  normalizeRuntimePlacementInput,
  normalizeSupersetTargetInput,
  validateRuntimePlacementNodeKeys,
} from './projectBindingsModel';
import type { RuntimeManagerNode } from '@/server/askPlus/runtimePlacement';

const nodes: RuntimeManagerNode[] = [
  {
    key: 'default',
    label: '默认运行节点',
    endpoint: 'http://default:3200',
    enabled: true,
    default: true,
  },
  {
    key: 'gpu-a',
    label: 'GPU 分析节点 A',
    endpoint: 'http://gpu-a:3200',
    enabled: true,
  },
  {
    key: 'cold-b',
    label: '冷备节点 B',
    endpoint: 'http://cold-b:3200',
    enabled: false,
  },
];

describe('project binding model', () => {
  test('normalizes project runtime placement with ready node metadata', () => {
    expect(
      normalizeProjectBinding({
        project: { id: 23, displayName: '销售项目', type: 'postgres' },
        configValue: {
          llmProfile: 'llm-blue',
          runtimePlacement: { mode: 'node', nodeKey: 'gpu-a' },
          superset: {
            datasetId: 19,
            databaseId: 7,
            datasetName: 'sales_orders',
          },
        },
        datasource: {
          key: 'sales-ds',
          value: { displayName: '销售数仓', status: 'active' },
        },
        runtimeManagerNodes: nodes,
      }),
    ).toMatchObject({
      projectId: 23,
      projectName: '销售项目',
      datasourceKey: 'sales-ds',
      llmProfile: 'llm-blue',
      supersetTarget: {
        datasetId: 19,
        databaseId: 7,
        datasetName: 'sales_orders',
      },
      supersetConfigured: true,
      runtimePlacement: { mode: 'node', nodeKey: 'gpu-a' },
      runtimeManagerNodeKey: 'gpu-a',
      runtimePlacementStatus: {
        status: 'ready',
        nodeKey: 'gpu-a',
        nodeLabel: 'GPU 分析节点 A',
      },
    });
  });

  test('marks missing and disabled runtime nodes without dropping the saved project config', () => {
    expect(
      normalizeProjectBinding({
        project: { id: 24, displayName: '旧项目', type: 'postgres' },
        configValue: {
          runtimePlacement: { mode: 'node', nodeKey: 'missing-node' },
        },
        runtimeManagerNodes: nodes,
      }).runtimePlacementStatus,
    ).toMatchObject({
      status: 'missing',
      nodeKey: 'missing-node',
    });

    expect(
      normalizeProjectBinding({
        project: { id: 25, displayName: '冷备项目', type: 'postgres' },
        configValue: {
          runtimePlacement: { mode: 'node', nodeKey: 'cold-b' },
        },
        runtimeManagerNodes: nodes,
      }).runtimePlacementStatus,
    ).toMatchObject({
      status: 'disabled',
      nodeKey: 'cold-b',
      nodeLabel: '冷备节点 B',
    });
  });

  test('normalizes runtime placement payloads from the UI', () => {
    expect(
      normalizeRuntimePlacementInput({ runtimeManagerNodeKey: ' gpu-a ' }),
    ).toEqual({ mode: 'node', nodeKey: 'gpu-a' });
    expect(
      normalizeRuntimePlacementInput({
        runtimePlacement: { mode: 'auto', nodeKey: 'gpu-a' },
      }),
    ).toEqual({ mode: 'auto', nodeKey: '' });
    expect(
      normalizeRuntimePlacementInput({ runtimeManagerNodeKey: '' }),
    ).toEqual({ mode: 'auto', nodeKey: '' });
  });

  test('normalizes Superset target payloads from the UI', () => {
    expect(
      normalizeSupersetTargetInput({
        supersetTarget: {
          datasetId: ' 13 ',
          databaseId: '8',
          datasetName: ' regional_targets ',
        },
      }),
    ).toEqual({
      datasetId: 13,
      databaseId: 8,
      datasetName: 'regional_targets',
    });

    expect(
      normalizeSupersetTargetInput({
        supersetDatasetId: '',
        supersetDatabaseId: '0',
        supersetDatasetName: '',
      }),
    ).toEqual({
      datasetId: undefined,
      databaseId: undefined,
      datasetName: '',
    });
  });

  test('rejects missing or disabled runtime nodes when saving project bindings', () => {
    expect(
      validateRuntimePlacementNodeKeys(
        [
          {
            projectId: 23,
            runtimePlacement: { mode: 'node', nodeKey: 'gpu-a' },
          },
          { projectId: 24, runtimePlacement: { mode: 'auto', nodeKey: '' } },
        ],
        nodes,
      ),
    ).toEqual([]);

    expect(
      validateRuntimePlacementNodeKeys(
        [
          {
            projectId: 25,
            runtimePlacement: { mode: 'node', nodeKey: 'missing-node' },
          },
          {
            projectId: 26,
            runtimePlacement: { mode: 'node', nodeKey: 'cold-b' },
          },
        ],
        nodes,
      ),
    ).toEqual(['missing-node', 'cold-b']);

    expect(
      validateRuntimePlacementNodeKeys(
        [
          {
            projectId: 27,
            runtimePlacement: { mode: 'node', nodeKey: 'gpu-a' },
          },
        ],
        [],
      ),
    ).toEqual(['gpu-a']);
  });
});
