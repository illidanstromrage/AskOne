import {
  getDefaultProviderForTool,
  getProjectRuntimeToolPolicy,
  listRuntimeTools,
} from './registry';
import { getPptMasterPromptCapability } from './pptMasterAdapter';

jest.mock('@/lib/platformConfig', () => ({
  getPlatformConfigValue: jest.fn().mockResolvedValue({}),
}));

describe('runtime tool registry defaults', () => {
  test('presents ppt-master as a Goose project-container tool', async () => {
    const provider = await getDefaultProviderForTool('presentation.deck');

    expect(provider).toMatchObject({
      provider: 'ppt-master',
      runtimeProfile: 'goose-project-container',
      runtimeImage: 'wren-askdata-goose',
      adapter: 'ppt_master_svg_runner',
    });
  });

  test('describes deck sourceText as model-authored intent context', async () => {
    const provider = await getDefaultProviderForTool('presentation.deck');
    expect(provider).toBeTruthy();

    const capability = getPptMasterPromptCapability(provider!);

    expect(capability.constraints.join('\n')).toContain('意图上下文');
    expect(capability.constraints.join('\n')).toContain('大模型');
    expect(capability.constraints.join('\n')).not.toContain('统一分析底稿');
  });

  test('keeps all default tools visible when no config override exists', async () => {
    const tools = await listRuntimeTools();

    expect(tools.map((tool) => tool.toolId)).toEqual(
      expect.arrayContaining([
        'askdata.metadata',
        'askdata.query',
        'askdata.python',
        'presentation.deck',
      ]),
    );
  });

  test('uses 15 minutes as the default project tool timeout', async () => {
    const policy = await getProjectRuntimeToolPolicy(32, 'askdata.query');

    expect(policy?.timeoutMs).toBe(15 * 60 * 1000);
  });
});
