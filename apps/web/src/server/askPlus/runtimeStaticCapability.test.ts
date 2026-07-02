import { callNativeGoose } from './runtime';
import { callGooseAcpOnce } from '@/server/askPlus/gooseAcpClient';

jest.mock('@/server/askPlus/gooseAcpClient', () => ({
  GooseAcpClient: jest.fn(),
  callGooseAcpOnce: jest.fn(),
}));

jest.mock('@/common', () => ({
  components: {},
}));

describe('Ask+ static capability replies', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('answers greeting capability turns without calling Goose', async () => {
    const result = await callNativeGoose({
      question: '你好',
      projectId: 23,
      context: { projectName: 'trinoMac' },
    });

    expect(callGooseAcpOnce).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      mode: 'askPlus',
      runtimeMode: 'static_capability',
      status: 'FINISHED',
      sql: null,
      sqlResult: null,
      chartSchema: null,
      chartType: null,
      toolCalls: [],
    });
    expect(result.answer).toContain('查数据');
    expect(result.answer).toContain('文件');
    expect(result.answer).toContain('PPT');
    expect(result.answer).not.toContain('trinoMac');
    expect(result.answer).not.toContain('Ask+');
  });
});
