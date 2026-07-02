import { AskResultStatus, AskResultType } from '@/apollo/server/models/adaptor';
import {
  assertAskTaskReadyForThreadResponse,
  canCreateThreadResponseFromAskTask,
} from './askTaskReadiness';

describe('ask task readiness', () => {
  test('allows text-to-sql responses only after executable SQL is ready', () => {
    expect(
      canCreateThreadResponseFromAskTask({
        queryId: 'ask-1',
        type: AskResultType.TEXT_TO_SQL,
        status: AskResultStatus.SEARCHING,
      }),
    ).toBe(false);
    expect(
      canCreateThreadResponseFromAskTask({
        queryId: 'ask-1',
        type: AskResultType.TEXT_TO_SQL,
        status: AskResultStatus.UNDERSTANDING,
      }),
    ).toBe(false);
    expect(
      canCreateThreadResponseFromAskTask({
        queryId: 'ask-1',
        type: AskResultType.TEXT_TO_SQL,
        status: AskResultStatus.FINISHED,
        response: [{ sql: 'select 1' }],
      }),
    ).toBe(true);
  });

  test('blocks failed and stopped tasks', () => {
    expect(
      canCreateThreadResponseFromAskTask({
        queryId: 'ask-1',
        type: AskResultType.TEXT_TO_SQL,
        status: AskResultStatus.FAILED,
      }),
    ).toBe(false);
    expect(() =>
      assertAskTaskReadyForThreadResponse({
        queryId: 'ask-1',
        type: AskResultType.TEXT_TO_SQL,
        status: AskResultStatus.STOPPED,
      }),
    ).toThrow('Ask 任务已失败或已停止');
  });
});
