import { getStaticAskCapabilityReply } from './askCapabilityReply';

describe('static Ask capability replies', () => {
  test('uses the same concise greeting style for Ask and Ask+', () => {
    const ask = getStaticAskCapabilityReply({ question: '你好', mode: 'ask' });
    const askPlus = getStaticAskCapabilityReply({
      question: '你好',
      mode: 'askPlus',
    });

    expect(ask).toContain('你好');
    expect(ask).toContain('收敛成可查的数据口径');
    expect(ask).toContain('生成 SQL');
    expect(askPlus).toContain('你好');
    expect(askPlus).toContain('查数据');
    expect(askPlus).toContain('生成 SQL');
    expect(askPlus).toContain('文件');
    expect(askPlus).toContain('PPT');
  });

  test('handles general capability intros without a brittle exact phrase', () => {
    const ask = getStaticAskCapabilityReply({
      question: '你还挺棒的呢，你还会做什么啊',
      mode: 'ask',
    });

    expect(ask).toContain('业务场景');
    expect(ask).toContain('数据对象');
    expect(ask).toContain('指标');
    expect(ask).not.toContain('你想先看哪张表或哪个指标');
  });

  test('keeps ordinary Ask capability boundaries narrower than Ask+', () => {
    const ask = getStaticAskCapabilityReply({
      question: '你能做什么',
      mode: 'ask',
    });

    expect(ask).toContain('基础图表建议');
    expect(ask).not.toContain('Python');
    expect(ask).not.toContain('PPT');
    expect(ask).not.toContain('附件');
    expect(ask).not.toContain('文件');
    expect(ask).not.toContain('普通 Ask');
    expect(ask).not.toContain('Ask+');
  });

  test('only handles pure greeting or capability intro turns', () => {
    expect(
      getStaticAskCapabilityReply({
        question: 'askdata_pg.stock_demo.sectors 查下这个数据',
        mode: 'ask',
      }),
    ).toBeNull();
    expect(
      getStaticAskCapabilityReply({
        question: '你会画图么',
        mode: 'ask',
      }),
    ).toBeNull();
  });
});
