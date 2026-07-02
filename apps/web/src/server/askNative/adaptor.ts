import { Readable } from 'stream';
import {
  AskInput,
  AskResult,
  AskResultStatus,
  AskResultType,
  AsyncQueryResponse,
} from '@server/models/adaptor';
import * as Errors from '@server/utils/error';
import {
  buildAskNativeFailureResult,
  runAskNativeGoose,
} from '@/server/askNative/runtime';

type NativeTask = {
  queryId: string;
  input: AskInput;
  result: AskResult;
  cancelled: boolean;
  promise: Promise<void>;
  gooseSessionId?: string;
  trace?: Record<string, any>;
};

const makeQueryId = () =>
  `ask-native-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;

const runningResult = (): AskResult => ({
  type: null,
  status: AskResultStatus.UNDERSTANDING,
  response: [],
  error: null,
});

const stoppedResult = (traceId: string): AskResult => ({
  type: AskResultType.TEXT_TO_SQL,
  status: AskResultStatus.STOPPED,
  response: [],
  error: null,
  traceId,
});

const runningNativeResult = ({
  input,
  liveActivity,
  toolCalls,
  trace,
}: {
  input: AskInput;
  liveActivity: any;
  toolCalls: any[];
  trace: Record<string, any>;
}): AskResult =>
  ({
    ...runningResult(),
    askNative: {
      runtimeMode: 'ask_native_goose_acp',
      trace,
      toolCalls,
      artifacts: {
        status: 'RUNNING',
        question: input.query,
        liveActivity,
        toolCalls,
        trace,
      },
    },
  }) as AskResult;

export class NativeGooseAskAdaptor {
  private tasks = new Map<string, NativeTask>();

  async ask(input: AskInput): Promise<AsyncQueryResponse> {
    const queryId = makeQueryId();
    const task: NativeTask = {
      queryId,
      input,
      result: runningResult(),
      cancelled: false,
      promise: Promise.resolve(),
    };
    task.promise = this.execute(task);
    this.tasks.set(queryId, task);
    return { queryId };
  }

  async getAskResult(queryId: string): Promise<AskResult> {
    const task = this.tasks.get(queryId);
    if (!task) {
      return {
        type: AskResultType.TEXT_TO_SQL,
        status: AskResultStatus.FAILED,
        response: [],
        error: {
          code: Errors.GeneralErrorCodes.INTERNAL_SERVER_ERROR,
          message: `Ask native task ${queryId} not found`,
        },
        traceId: `ask-native:${queryId}:missing`,
      };
    }
    return task.result;
  }

  async cancelAsk(queryId: string): Promise<void> {
    const task = this.tasks.get(queryId);
    if (!task) return;
    task.cancelled = true;
    task.result = stoppedResult(`ask-native:${queryId}:stopped`);
  }

  async getAskStreamingResult(_queryId: string): Promise<Readable> {
    throw Errors.create(Errors.GeneralErrorCodes.INTERNAL_SERVER_ERROR, {
      customMessage:
        'Ask native runtime does not expose legacy streaming-result.',
    });
  }

  private async execute(task: NativeTask) {
    try {
      const result = await runAskNativeGoose(task.input, task.queryId, {
        onActivity: (liveActivity, toolCalls) => {
          if (task.cancelled) return;
          const trace = task.trace || {
            runtimeMode: 'ask_native_goose_acp',
            queryId: task.queryId,
          };
          task.result = runningNativeResult({
            input: task.input,
            liveActivity,
            toolCalls,
            trace,
          });
        },
      });
      task.gooseSessionId = result.gooseSessionId;
      task.trace = result.trace;
      if (task.cancelled) return;
      task.result = {
        askNative: {
          runtimeMode: 'ask_native_goose_acp',
          trace: result.trace,
          toolCalls: result.toolCalls,
          artifacts: result.artifacts,
        },
        ...result.askResult,
      } as AskResult;
    } catch (error: any) {
      if (task.cancelled) return;
      task.result = buildAskNativeFailureResult(
        error,
        `ask-native:${task.queryId}:failed`,
      );
    }
  }
}
