import { getStaticAskCapabilityReply } from './askCapabilityReply';
import { classifyAskPlusOutputRoute } from './askPlus/runtimeCapabilities';
import {
  buildAskNativeTurnPrompt,
  classifyAskNativeCapabilityBoundary,
} from './askNative/runtime';

describe('Ask and Ask+ behavior matrix', () => {
  test.each([
    ['你好', true],
    ['你还会做什么啊', true],
    ['你还能帮我分析什么', true],
    ['你会画图么', false],
    ['daily_prices 有几条数据', false],
    ['生成一个 PPT', false],
  ])(
    'classifies static capability entry without exact phrase matching: %s',
    (question, shouldAnswerStatically) => {
      const ask = getStaticAskCapabilityReply({ question, mode: 'ask' });
      const askPlus = getStaticAskCapabilityReply({
        question,
        mode: 'askPlus',
      });

      if (shouldAnswerStatically) {
        expect(ask).toContain('业务');
        expect(askPlus).toMatch(/业务|数据|产物/);
        return;
      }
      expect(ask).toBeNull();
      expect(askPlus).toBeNull();
    },
  );

  test.each([
    ['你会画图么', 'capability'],
    ['这份数据适合做什么分析', 'capability'],
    ['daily_prices 有几条数据', 'data'],
    ['我有哪些数据或者指标可以用', 'data'],
    ['生成一个 PPT', 'artifact'],
  ])(
    'routes representative questions through the shared intent layer: %s',
    (question, intent) => {
      expect(classifyAskPlusOutputRoute(question).intent).toBe(intent);
    },
  );

  test('keeps ordinary Ask capability exploration tool-free and conversational', () => {
    const prompt = buildAskNativeTurnPrompt({
      question: '你会画图么',
      projectId: 23,
      histories: [],
      projectMcp: {
        enabledServers: [],
        askOneToolNames: [],
      },
    } as any);

    expect(prompt).toContain('能力/可行性/开放探索');
    expect(prompt).toContain('不要调用任何工具');
    expect(prompt).toContain('最后只问 1 个确认问题');
    expect(prompt).not.toContain('通用能力入口');
  });

  test.each([
    ['帮我用 Python 做预测', '代码执行或 Python 计算'],
    ['帮我生成一个 PPT', '文档、PPT 或表格文件生成'],
    ['做机器学习模型评估', '机器学习或统计建模'],
  ])(
    'hands advanced ordinary Ask requests to deep analysis: %s',
    (question, label) => {
      expect(classifyAskNativeCapabilityBoundary(question)).toMatchObject({
        label,
      });
    },
  );
});
