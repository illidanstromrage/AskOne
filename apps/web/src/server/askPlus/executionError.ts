export const EMPTY_LLM_OUTPUT_USER_MESSAGE =
  '模型未返回内容，请检查 LLM 配置或渠道状态。';

export const formatError = (error: any) =>
  error?.response?.data?.error ||
  error?.response?.data?.message ||
  error?.response?.data?.detail ||
  error?.message ||
  String(error || '未知错误');

export const formatAskPlusExecutionError = (error: any) => {
  const message = formatError(error);
  if (
    /Authentication error|Invalid token|401\s*Unauthorized|Unauthorized|status:\s*401/i.test(
      message,
    )
  ) {
    return '模型渠道鉴权失败：当前项目绑定的 LLM Profile 密钥或 API 地址不可用。请在配置中心检查项目运行绑定和大模型配置后重试。';
  }
  if (
    /LLM_EMPTY_RESPONSE|模型未返回内容|没有返回可展示文本|No available channel|可用渠道失败|无权访问任何可用渠道|Token Plan|quota|rate limit|status code (?:429|5\d\d)/i.test(
      message,
    )
  ) {
    return EMPTY_LLM_OUTPUT_USER_MESSAGE;
  }
  if (
    /ask_plus_session_goose_session_id_unique|duplicate key value/i.test(
      message,
    )
  ) {
    return '分析助手会话状态已自动修复，请重新提交本轮问题。';
  }
  if (/had no activity within \d+s/i.test(message)) {
    return '分析助手启动后长时间没有任何执行动作，已提前结束。请检查 Goose runtime、模型连接或项目工具配置后重试。';
  }
  if (/Goose ACP request \d+ timed out/i.test(message)) {
    return '分析助手执行超过等待上限，已提前结束。请缩小任务范围，或检查模型/工具调用是否卡住。';
  }
  if (
    /Failed to create session|Resource temporarily unavailable|os error 11|database.*locked/i.test(
      message,
    )
  ) {
    return '分析助手运行时正在创建会话，底层会话数据库短暂繁忙。系统已保护其他会话不被中断，请稍后重试本轮问题。';
  }
  return message;
};
