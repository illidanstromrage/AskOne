export type AskPlusPptEngine = string;

export type CapabilityAction = {
  id: string;
  label: string;
  description: string;
  kind: 'ppt' | 'excel' | 'word' | 'chart' | 'python' | 'mcp';
  prompt: string;
  pptEngine?: AskPlusPptEngine;
  disabled?: boolean;
};

export type CapabilityGroup = {
  id: 'upload' | 'target-generation' | 'analysis-tools' | 'external-capability';
  label: string;
  actionIds: string[];
};

export type UploadCapabilityMode = 'docling' | 'goose';

export const ASK_PLUS_UPLOAD_ACTIONS: Record<
  UploadCapabilityMode,
  { label: string; description: string; disabled: boolean }
> = {
  goose: {
    label: '附件分析',
    description: 'CSV、Excel、JSON、文本、PDF 和图片，交给深度分析容器处理',
    disabled: false,
  },
  docling: {
    label: '视觉解析',
    description: 'Docling/OCR 解析链路已停用，暂作为预留能力保留',
    disabled: true,
  },
};

export const defaultAskPlusPptEngine: AskPlusPptEngine = 'presentation.deck';

export const ASK_PLUS_CAPABILITY_ACTIONS: CapabilityAction[] = [
  {
    id: 'ppt',
    label: 'PPT',
    description: '生成可下载演示文稿',
    kind: 'ppt',
    pptEngine: defaultAskPlusPptEngine,
    prompt: '请生成一个可下载的 PPTX 文件，并在对话中展示文件卡片。',
  },
  {
    id: 'excel',
    label: 'Excel',
    description: '生成工作簿或 CSV',
    kind: 'excel',
    prompt: '请生成一个可下载的 Excel 工作簿，并在对话中展示文件卡片。',
  },
  {
    id: 'word',
    label: 'Word',
    description: '生成 DOCX 报告',
    kind: 'word',
    prompt: '请生成一个可下载的 Word 报告，并在对话中展示文件卡片。',
  },
  {
    id: 'chart',
    label: '图表',
    description: '生成图表图片或可视化',
    kind: 'chart',
    prompt: '请生成图表或可视化素材，并在对话中展示结果和可下载文件。',
  },
  {
    id: 'python',
    label: 'Python/机器学习',
    description: '计算、建模、分析文件',
    kind: 'python',
    prompt: '请使用 Python 进行深度分析、计算或机器学习，并输出关键结论。',
  },
  {
    id: 'mcp',
    label: '外部 MCP',
    description: '连接外部工具',
    kind: 'mcp',
    disabled: true,
    prompt: '',
  },
];

export const ASK_PLUS_CAPABILITY_GROUPS: CapabilityGroup[] = [
  {
    id: 'upload',
    label: '上传附件',
    actionIds: ['upload-goose', 'upload-docling'],
  },
  {
    id: 'target-generation',
    label: '目标生成',
    actionIds: ['ppt', 'excel', 'word', 'chart'],
  },
  {
    id: 'analysis-tools',
    label: '分析工具',
    actionIds: ['python'],
  },
  {
    id: 'external-capability',
    label: '外部能力',
    actionIds: ['mcp'],
  },
];

export const defaultCapabilityGroupId: CapabilityGroup['id'] = 'upload';

export const getCapabilityAction = (id: string) =>
  ASK_PLUS_CAPABILITY_ACTIONS.find((action) => action.id === id);

export const appendCapabilityPrompt = (
  currentValue: string,
  action?: CapabilityAction,
) => {
  const current = String(currentValue || '').trim();
  const prompt = String(action?.prompt || '').trim();
  if (!prompt) return current;
  if (!current) return prompt;
  if (current.includes(prompt)) return current;
  return `${current}\n${prompt}`;
};
