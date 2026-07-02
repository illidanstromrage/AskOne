import {
  formatAttachmentScopeGuardPrompt,
  formatArtifactToolPrompt,
  formatDemandMaturityPrompt,
} from './runtimeCapabilities';

describe('ask plus prompt execution quality guards', () => {
  test('keeps PPT generation on the presentation artifact path without exposing provider names', () => {
    const prompt = formatArtifactToolPrompt({
      question: '根据这份数据生成一个经营分析 PPT',
      context: {
        enabledTools: [
          { toolId: 'askdata.python', enabled: true },
          { toolId: 'presentation.deck', enabled: true },
        ],
      },
    });

    expect(prompt).toContain('PPT/PPTX 生成不得使用通用 Python');
    expect(prompt).toContain('不要降级为 Python 脚本手写 PPT');
    expect(prompt).toContain('演示文稿生成工具');
    expect(prompt).toContain('sourceArtifacts');
    expect(prompt).toContain('不要重新描述或重画成另一张图');
    expect(prompt).not.toContain('presentation.deck');
    expect(prompt).not.toContain('ppt-master');
  });

  test('requires complete python scripts, numeric chart guards, and bounded retries', () => {
    const prompt = formatArtifactToolPrompt({
      question: '读取附件数据，生成 Excel 并画一个资产分布图',
      context: {
        enabledTools: [{ toolId: 'askdata.python', enabled: true }],
      },
    });

    expect(prompt).toContain('每次 Python 调用都必须提交完整自包含脚本');
    expect(prompt).toContain('不要发送局部补丁');
    expect(prompt).toContain('pd/np/plt/sns/json/os/Path');
    expect(prompt).toContain('失败最多修正重试一次');
    expect(prompt).toContain('pd.to_numeric');
    expect(prompt).toContain('float(...)');
  });

  test('tells Word generation to reuse existing chart images through python-docx', () => {
    const prompt = formatArtifactToolPrompt({
      question: '写一个 Word 报告，把前面生成的图放进去',
      context: {
        enabledTools: [{ toolId: 'askdata.python', enabled: true }],
      },
    });

    expect(prompt).toContain('python-docx 的 add_picture()');
    expect(prompt).toContain('不要只在正文描述图片');
    expect(prompt).toContain('不要重新生成一张口径不同的图');
  });

  test('keeps the demand gate generic and avoids python for traditional queries', () => {
    const prompt = formatDemandMaturityPrompt(
      {},
      {
        intent: 'data',
        render: 'data',
        reason: 'data-or-chart-request',
      },
    );

    expect(prompt).toContain('Python 使用闸门');
    expect(prompt).toContain('传统问数能力优先');
    expect(prompt).toContain('不要因为 Python 已挂载就调用 Python');
  });

  test('prioritizes uploaded attachments for deictic data and sensitivity questions', () => {
    const prompt = formatAttachmentScopeGuardPrompt({
      question: '这里有敏感数据么，这里什么数据',
      context: {
        attachments: [
          {
            filename: '存量客户回访.xlsx',
            processingMode: 'goose',
            localPath: '/workspace/sessions/s/customer.xlsx',
          },
        ],
      },
    });

    expect(prompt).toContain('附件范围优先');
    expect(prompt).toContain('默认指向当前附件');
    expect(prompt).toContain('不要改答当前项目数据资产盘点');
    expect(prompt).toContain('不要列出项目模型');
    expect(prompt).toContain('无法读取附件正文');
  });

  test('does not add attachment scope guard without attachment context', () => {
    expect(
      formatAttachmentScopeGuardPrompt({
        question: '这里有什么数据',
        context: { attachments: [] },
      }),
    ).toBe('');
  });
});
