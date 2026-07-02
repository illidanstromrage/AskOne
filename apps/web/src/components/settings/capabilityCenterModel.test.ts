import {
  capabilityKindLabel,
  capabilityLoadStateLabel,
  buildCapabilityTableRows,
  buildManifestTags,
} from './capabilityCenterModel';

describe('capability center view model', () => {
  const view: any = {
    capabilities: [
      {
        id: 'runtime.askdata.python',
        kind: 'runtime_tool',
        name: 'Python 数据科学沙箱',
        category: 'compute',
        loadState: 'loadable',
        toolIds: ['askdata.python'],
        skillIds: [],
      },
      {
        id: 'runtime.presentation.deck',
        kind: 'runtime_tool',
        name: '生成 PPT',
        category: 'office',
        loadState: 'blocked',
        blockedReason: '项目工具策略已停用',
        toolIds: ['presentation.deck'],
        skillIds: [],
      },
      {
        id: 'askone.result.sql',
        kind: 'result_product',
        name: 'SQL',
        category: 'ask_result',
        loadState: 'loadable',
        toolIds: [],
        skillIds: [],
      },
    ],
    manifest: {
      allowedToolIds: ['askdata.query', 'askdata.python'],
      runtimeToolIds: ['askdata.python'],
      gooseSkillIds: ['askone-data-analyst'],
      gooseExtensions: [],
      gooseBuiltinExtensions: ['skills'],
      optionalGooseBuiltinExtensions: ['todo'],
      blockedGooseBuiltinExtensions: ['developer'],
      pythonRuntimeProfileId: 'askone-data-science-v1',
      externalMcpServerKeys: [],
      resultProductIds: ['askone.result.sql', 'askone.result.table'],
      blockedCapabilityIds: ['runtime.presentation.deck'],
    },
  };

  test('labels capability kinds and load states in product language', () => {
    expect(capabilityKindLabel('result_product')).toBe('结果产品');
    expect(capabilityKindLabel('runtime_tool')).toBe('Runtime 工具');
    expect(capabilityLoadStateLabel('loadable')).toBe('会加载');
    expect(capabilityLoadStateLabel('blocked')).toBe('已阻断');
    expect(capabilityLoadStateLabel('not_in_mode')).toBe('当前模式不加载');
  });

  test('builds table rows with blocked capabilities first', () => {
    const rows = buildCapabilityTableRows(view);

    expect(rows.map((row) => row.id)).toEqual([
      'runtime.presentation.deck',
      'runtime.askdata.python',
      'askone.result.sql',
    ]);
    expect(rows[0]).toMatchObject({
      stateLabel: '已阻断',
      detail: '项目工具策略已停用',
    });
  });

  test('builds compact manifest tags for the runtime preview', () => {
    expect(buildManifestTags(view.manifest)).toEqual([
      { label: '可调用工具', value: '2' },
      { label: 'Runtime 工具', value: '1' },
      { label: 'Goose Skills', value: '1' },
      { label: 'Goose 扩展', value: '0' },
      { label: 'Goose Builtins', value: '1' },
      { label: 'Python Profile', value: 'askone-data-science-v1' },
      { label: '外部 MCP', value: '0' },
      { label: '结果产品', value: '2' },
      { label: '阻断项', value: '1' },
    ]);
  });
});
