import { AskResultStatus, AskResultType } from '@/apollo/server/models/adaptor';

const hasSqlCandidate = (task: any) =>
  (task?.response || task?.candidates || []).some((candidate: any) =>
    Boolean(String(candidate?.sql || '').trim()),
  );

export const canCreateThreadResponseFromAskTask = (task: any) => {
  if (!task?.queryId) return false;
  if ([AskResultStatus.FAILED, AskResultStatus.STOPPED].includes(task.status)) {
    return false;
  }
  if (task.type === AskResultType.TEXT_TO_SQL) {
    return task.status === AskResultStatus.FINISHED && hasSqlCandidate(task);
  }
  return [AskResultType.GENERAL, AskResultType.MISLEADING_QUERY].includes(
    task.type,
  );
};

export const getAskTaskNotReadyMessage = (task: any) => {
  if (!task?.queryId) return 'Ask 任务不存在或尚未创建';
  if ([AskResultStatus.FAILED, AskResultStatus.STOPPED].includes(task.status)) {
    return 'Ask 任务已失败或已停止，请重新提问';
  }
  if (task.type === AskResultType.TEXT_TO_SQL) {
    return 'Ask 任务尚未生成可执行 SQL，请稍后重试';
  }
  return 'Ask 任务尚未准备好创建回答';
};

export const assertAskTaskReadyForThreadResponse = (task: any) => {
  if (canCreateThreadResponseFromAskTask(task)) return;
  throw new Error(getAskTaskNotReadyMessage(task));
};
