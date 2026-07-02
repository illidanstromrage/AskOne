import { RuntimeToolProvider } from './registry';

export type PptMasterAdapterInput = {
  projectId: number;
  userId?: string;
  sessionId: string;
  executionId?: string;
  title: string;
  sourceArtifactIds?: string[];
  sourceArtifacts?: Array<{
    id?: string;
    artifactId?: string;
    filename?: string;
    mimeType?: string;
    kind?: string;
    localPath?: string;
    role?: string;
    caption?: string;
  }>;
  sourceText?: string;
  templateArtifactId?: string;
  outputFormat?: 'pptx';
};

export type PptMasterExecutionSpec = {
  toolId: 'presentation.deck';
  toolApiVersion: string;
  providerId: string;
  provider: string;
  providerVersion: string;
  sourceType: string;
  sourceRef: string;
  sourceRevision: string;
  runtimeProfile: string;
  runtimeImage: string;
  runtimeImageVersion: string;
  adapter: 'ppt_master_svg_runner';
  input: PptMasterAdapterInput;
  outputContract: {
    artifactKinds: string[];
    primaryArtifactKind: 'pptx';
    requiresArtifactRegistration: true;
  };
};

export const buildPptMasterExecutionSpec = (
  provider: RuntimeToolProvider,
  input: PptMasterAdapterInput,
): PptMasterExecutionSpec => ({
  toolId: 'presentation.deck',
  toolApiVersion: provider.toolApiVersion,
  providerId: provider.id,
  provider: provider.provider,
  providerVersion: provider.providerVersion,
  sourceType: provider.sourceType,
  sourceRef: provider.sourceRef,
  sourceRevision: provider.sourceRevision,
  runtimeProfile: provider.runtimeProfile,
  runtimeImage: provider.runtimeImage,
  runtimeImageVersion: provider.runtimeImageVersion,
  adapter: 'ppt_master_svg_runner',
  input: {
    ...input,
    outputFormat: input.outputFormat || 'pptx',
  },
  outputContract: {
    artifactKinds: ['pptx', 'preview_image', 'source_svg', 'speaker_notes'],
    primaryArtifactKind: 'pptx',
    requiresArtifactRegistration: true,
  },
});

export const getPptMasterPromptCapability = (
  provider: RuntimeToolProvider,
) => ({
  toolId: 'presentation.deck',
  capability:
    '生成原生可编辑 PPTX，可接收 Markdown、PDF、DOCX、URL、Excel 或已有 PPTX 模板作为输入。',
  provider: provider.provider,
  providerVersion: provider.providerVersion,
  constraints: [
    '输出文件必须登记为 artifact。',
    '不要把文件只留在容器临时目录。',
    'sourceText 应由大模型根据用户意图组织成意图上下文包，包含任务目标、必要会话上下文、已核验数据口径、关键数据点、结论和演示重点。',
    '已有图表/图片产物应通过 sourceArtifacts 传入 localPath/filename/mimeType/role，避免重新生成口径不同的图。',
    '不要在运行时自行安装未登记依赖。',
    '如需要模板或品牌规范，应通过 artifact 或项目策略传入。',
  ],
});
