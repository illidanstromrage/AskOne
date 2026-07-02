export type UserFacingExecutionStatus =
  | 'pending'
  | 'active'
  | 'done'
  | 'failed';

const compactText = (value: any, limit = 220) => {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  return text.length > limit ? `${text.slice(0, limit)}...` : text;
};

export const humanizeExecutionText = (value: any, limit = 220) => {
  const text = compactText(value, limit * 2)
    .replace(/Goose (service )?loop\s*[:：]\s*/gi, '')
    .replace(/Goose ask loop\s*[:：]\s*/gi, '')
    .replace(/Thought|Action|Observation|Final Answer/gi, '')
    .replace(/语义模型/g, '数据范围')
    .replace(/候选数据模型/g, '候选数据范围')
    .replace(/SQL 语句/g, '查询语句')
    .replace(/\bSQL\b/g, '查询语句')
    .replace(/\bMCP\b/g, '工具')
    .replace(/\bruntime\b/gi, '运行环境')
    .replace(/traceId|executionId|gooseSessionId/gi, '调试标识');
  return compactText(text, limit);
};

export const humanizeExecutionToolLabel = (tool: any, index = 0) => {
  const text = [
    tool?.toolName,
    tool?.toolId,
    tool?.name,
    tool?.providerId,
    tool?.argumentsSummary?.toolName,
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/^askone__/, 'askdata.')
    .replace(/__/g, '.')
    .toLowerCase();

  if (
    /attachment|document|parse|\bpdf\b|\bpptx?\b|\bdocx?\b|\bxlsx?\b|file/.test(
      text,
    )
  ) {
    return '解析附件';
  }
  if (/\bquery\b|\bsql\b|trino|engine|warehouse|preview/.test(text)) {
    return '查询数据';
  }
  if (/metadata|schema|catalog|model|table|knowledge/.test(text)) {
    return '查找数据';
  }
  if (/\bpython\b|analysis|chart|visual|image/.test(text)) {
    return '分析计算';
  }
  if (/presentation|deck|\bppt\b/.test(text)) return '生成演示文稿';
  if (/excel|spreadsheet|\bxlsx?\b/.test(text)) return '生成表格';
  if (/word|document|\bdocx?\b/.test(text)) return '生成文档';
  if (/artifact|download|upload/.test(text)) return '生成文件';

  return String(
    tool?.toolName ||
      tool?.toolId ||
      tool?.name ||
      tool?.providerId ||
      `步骤 ${index + 1}`,
  );
};

export const executionStatusText = (status: UserFacingExecutionStatus) => {
  const map: Record<UserFacingExecutionStatus, string> = {
    pending: '等待',
    active: '进行中',
    done: '完成',
    failed: '失败',
  };
  return map[status] || '等待';
};
