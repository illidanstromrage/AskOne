import {
  buildRuntimeManagerProxyEndpointForNode,
  listRuntimeManagerNodesFromEnv,
  resolveProjectRuntimePlacement,
} from './runtimePlacement';

describe('ask plus runtime placement', () => {
  test('keeps the existing single manager endpoint as the default node', () => {
    expect(
      listRuntimeManagerNodesFromEnv({
        GOOSE_MANAGER_ENDPOINT: 'http://runtime-default:3200/',
      }),
    ).toEqual([
      {
        key: 'default',
        label: '默认运行节点',
        endpoint: 'http://runtime-default:3200',
        enabled: true,
        default: true,
      },
    ]);
  });

  test('parses JSON runtime manager nodes and marks the first enabled node as default', () => {
    expect(
      listRuntimeManagerNodesFromEnv({
        GOOSE_MANAGER_ENDPOINTS: JSON.stringify([
          {
            key: 'node-a',
            label: '机器 A',
            endpoint: 'http://node-a:3200/',
          },
          {
            key: 'node-b',
            label: '机器 B',
            endpoint: 'http://node-b:3200',
            enabled: false,
          },
        ]),
      }),
    ).toEqual([
      {
        key: 'node-a',
        label: '机器 A',
        endpoint: 'http://node-a:3200',
        enabled: true,
        default: true,
      },
      {
        key: 'node-b',
        label: '机器 B',
        endpoint: 'http://node-b:3200',
        enabled: false,
        default: false,
      },
    ]);
  });

  test('parses compact semicolon node declarations', () => {
    expect(
      listRuntimeManagerNodesFromEnv({
        GOOSE_MANAGER_ENDPOINTS:
          'default=http://runtime-default:3200;gpu-a=http://gpu-a:3200',
      }).map((node) => [node.key, node.endpoint, node.default]),
    ).toEqual([
      ['default', 'http://runtime-default:3200', true],
      ['gpu-a', 'http://gpu-a:3200', false],
    ]);
  });

  test('falls back to the legacy manager endpoint when multi-node config is malformed', () => {
    expect(
      listRuntimeManagerNodesFromEnv({
        GOOSE_MANAGER_ENDPOINT: 'http://runtime-default:3200',
        GOOSE_MANAGER_ENDPOINTS: '{not-json',
      }),
    ).toEqual([
      {
        key: 'default',
        label: '默认运行节点',
        endpoint: 'http://runtime-default:3200',
        enabled: true,
        default: true,
      },
    ]);
  });

  test('resolves project placement to the configured node and falls back safely', async () => {
    const nodes = listRuntimeManagerNodesFromEnv({
      GOOSE_MANAGER_ENDPOINTS:
        'default=http://runtime-default:3200;gpu-a=http://gpu-a:3200',
    });

    await expect(
      resolveProjectRuntimePlacement({
        projectId: 23,
        nodes,
        readProjectConfig: async () => ({
          runtimePlacement: { mode: 'node', nodeKey: 'gpu-a' },
        }),
      }),
    ).resolves.toMatchObject({
      node: { key: 'gpu-a', endpoint: 'http://gpu-a:3200' },
      requestedNodeKey: 'gpu-a',
      fallback: false,
    });

    await expect(
      resolveProjectRuntimePlacement({
        projectId: 24,
        nodes,
        readProjectConfig: async () => ({
          runtimePlacement: { mode: 'node', nodeKey: 'missing' },
        }),
      }),
    ).resolves.toMatchObject({
      node: { key: 'default', endpoint: 'http://runtime-default:3200' },
      requestedNodeKey: 'missing',
      fallback: true,
    });
  });

  test('builds proxy endpoints against the selected node', () => {
    expect(
      buildRuntimeManagerProxyEndpointForNode({
        runtimeKey: 'user-u1-project-23',
        node: {
          key: 'gpu-a',
          label: 'GPU A',
          endpoint: 'http://gpu-a:3200/',
          enabled: true,
        },
      }),
    ).toBe('http://gpu-a:3200/runtimes/user-u1-project-23/proxy/3100');
  });
});
