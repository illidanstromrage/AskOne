import {
  ASK_PLUS_CAPABILITY_ACTIONS,
  ASK_PLUS_CAPABILITY_GROUPS,
  ASK_PLUS_UPLOAD_ACTIONS,
  appendCapabilityPrompt,
  defaultCapabilityGroupId,
  defaultAskPlusPptEngine,
  getCapabilityAction,
} from './CapabilityMenuModel';

describe('Ask+ capability menu model', () => {
  test('exposes one PPT action backed by the registered presentation deck tool by default', () => {
    expect(defaultAskPlusPptEngine).toBe('presentation.deck');
    const pptActions = ASK_PLUS_CAPABILITY_ACTIONS.filter(
      (action) => action.kind === 'ppt',
    );
    expect(pptActions).toHaveLength(1);
    expect(pptActions[0]).toMatchObject({
      id: 'ppt',
      label: 'PPT',
      pptEngine: 'presentation.deck',
    });
  });

  test('appends capability prompts without overwriting the user draft', () => {
    const action = getCapabilityAction('excel');

    expect(appendCapabilityPrompt('分析 daily_prices', action)).toContain(
      '分析 daily_prices',
    );
    expect(appendCapabilityPrompt('分析 daily_prices', action)).toContain(
      'Excel',
    );
  });

  test('opens the attachment group by default', () => {
    expect(defaultCapabilityGroupId).toBe('upload');
  });

  test('lists Goose data analysis upload before vision parsing', () => {
    const uploadGroup = ASK_PLUS_CAPABILITY_GROUPS.find(
      (group) => group.id === 'upload',
    );

    expect(uploadGroup?.actionIds).toEqual(['upload-goose', 'upload-docling']);
  });

  test('keeps Docling vision parsing reserved but unavailable', () => {
    expect(ASK_PLUS_UPLOAD_ACTIONS.docling).toMatchObject({
      label: '视觉解析',
      disabled: true,
    });
    expect(ASK_PLUS_UPLOAD_ACTIONS.goose.disabled).toBe(false);
  });
});
