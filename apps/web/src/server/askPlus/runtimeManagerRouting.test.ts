import {
  findRuntimeInspectionAcrossNodes,
  managerBaseForNode,
  withRuntimeManagerNode,
  type RuntimeInspectionInput,
} from './runtimeManagerRouting';
import type { RuntimeManagerNode } from './runtimePlacement';

const nodes: RuntimeManagerNode[] = [
  {
    key: 'default',
    label: '默认运行节点',
    endpoint: 'http://runtime-default:3200/',
    enabled: true,
  },
  {
    key: 'gpu-a',
    label: 'GPU 分析节点 A',
    endpoint: 'http://gpu-a:3200',
    enabled: true,
  },
];

describe('runtime manager routing helpers', () => {
  test('normalizes manager base URLs', () => {
    expect(managerBaseForNode(nodes[0])).toBe('http://runtime-default:3200');
  });

  test('preserves container node labels and fills missing routing metadata', () => {
    expect(
      withRuntimeManagerNode(
        {
          id: 'container-a',
          runtimeManagerNodeKey: 'actual-node',
          runtimeManagerNodeLabel: '实际节点',
        },
        nodes[1],
      ),
    ).toMatchObject({
      id: 'container-a',
      runtimeManagerNodeKey: 'actual-node',
      runtimeManagerNodeLabel: '实际节点',
      runtimeManagerEndpoint: 'http://gpu-a:3200',
    });

    expect(
      withRuntimeManagerNode({ id: 'container-b' }, nodes[1]),
    ).toMatchObject({
      id: 'container-b',
      runtimeManagerNodeKey: 'gpu-a',
      runtimeManagerNodeLabel: 'GPU 分析节点 A',
      runtimeManagerEndpoint: 'http://gpu-a:3200',
    });
  });

  test('scans nodes until it finds a runtime inspection', async () => {
    const inspectNode = jest
      .fn()
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({ data: { summary: { runtimeKey: 'rk-1' } } });

    await expect(
      findRuntimeInspectionAcrossNodes({
        nodes,
        input: { runtimeKey: 'rk-1', tail: 40 },
        inspectNode,
      }),
    ).resolves.toMatchObject({
      node: { key: 'gpu-a' },
      response: { data: { summary: { runtimeKey: 'rk-1' } } },
    });
    expect(inspectNode).toHaveBeenCalledTimes(2);
  });

  test('surfaces manager errors when no node contains the runtime', async () => {
    const managerDown = new Error('manager default down');
    const inspectNode = jest
      .fn()
      .mockRejectedValueOnce(managerDown)
      .mockRejectedValueOnce({ response: { status: 404 } });

    await expect(
      findRuntimeInspectionAcrossNodes({
        nodes,
        input: { containerId: 'missing-container' },
        inspectNode,
      }),
    ).rejects.toThrow('manager default down');
  });

  test('returns null when every node reports not found', async () => {
    const inspectNode = jest
      .fn()
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockRejectedValueOnce({ response: { status: 404 } });

    await expect(
      findRuntimeInspectionAcrossNodes({
        nodes,
        input: { sessionId: 'apx_missing' } satisfies RuntimeInspectionInput,
        inspectNode,
      }),
    ).resolves.toBeNull();
  });
});
