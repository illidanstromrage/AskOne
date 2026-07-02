export type AskPlusFailureCode =
  | 'TOOL_POLICY_DENIED'
  | 'SQL_SAFETY_BLOCKED'
  | 'PYTHON_SAFETY_BLOCKED'
  | 'PYTHON_TIMEOUT'
  | 'ARTIFACT_REGISTRATION_FAILED'
  | 'RUNTIME_NOT_READY'
  | 'LLM_PROVIDER_FAILED'
  | 'UNKNOWN';

type ClassifiedFailure = {
  code: AskPlusFailureCode;
  title: string;
  userMessage: string;
  technicalDetail: string;
};

const rules: Array<{
  code: AskPlusFailureCode;
  pattern: RegExp;
  title: string;
  userMessage: string;
}> = [
  {
    code: 'TOOL_POLICY_DENIED',
    pattern: /policy denied|not allowed|tool.*denied|权限|未授权/i,
    title: '工具策略阻止',
    userMessage: '当前项目策略不允许执行这个工具，请联系管理员调整授权。',
  },
  {
    code: 'SQL_SAFETY_BLOCKED',
    pattern: /sql safety|only select|read-only|只读|非查询/i,
    title: 'SQL 安全检查未通过',
    userMessage: '系统只允许执行安全的只读查询，请检查 SQL 或缩小请求范围。',
  },
  {
    code: 'PYTHON_SAFETY_BLOCKED',
    pattern: /python.*安全检查|安全检查未通过|blocked.*python/i,
    title: 'Python 安全检查未通过',
    userMessage: '分析代码包含受限操作，已被沙箱安全策略阻止。',
  },
  {
    code: 'PYTHON_TIMEOUT',
    pattern: /python.*timeout|timed out|超时/i,
    title: 'Python 执行超时',
    userMessage: '分析代码运行时间超过限制，请缩小数据范围或拆分任务。',
  },
  {
    code: 'ARTIFACT_REGISTRATION_FAILED',
    pattern:
      /artifact registration|register.*artifact|产物.*登记|artifact.*500/i,
    title: '产物登记失败',
    userMessage: '分析结果已生成但产物登记失败，请重试或查看执行日志。',
  },
  {
    code: 'RUNTIME_NOT_READY',
    pattern: /runtime.*not ready|runtime 未就绪|未就绪|health check/i,
    title: '分析运行时未就绪',
    userMessage: 'Ask+ 分析运行时暂不可用，请稍后重试或检查运行时状态。',
  },
  {
    code: 'LLM_PROVIDER_FAILED',
    pattern: /provider|api key|model|token|openai|deepseek|llm/i,
    title: '模型服务调用失败',
    userMessage: '大模型服务调用失败，请检查模型配置或稍后重试。',
  },
];

export const classifyAskPlusFailure = (error: unknown): ClassifiedFailure => {
  const technicalDetail =
    error instanceof Error ? error.message : String(error || '');
  const matched = rules.find((rule) => rule.pattern.test(technicalDetail));
  if (!matched) {
    return {
      code: 'UNKNOWN',
      title: 'Ask+ 执行失败',
      userMessage: '分析助手执行失败，请展开技术详情查看原因。',
      technicalDetail,
    };
  }
  return {
    code: matched.code,
    title: matched.title,
    userMessage: matched.userMessage,
    technicalDetail,
  };
};
