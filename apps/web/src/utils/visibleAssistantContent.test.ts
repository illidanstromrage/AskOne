import { sanitizeVisibleAssistantContent } from './visibleAssistantContent';

describe('visible assistant content sanitizer', () => {
  test('removes internal data image placeholders from assistant markdown', () => {
    const content = sanitizeVisibleAssistantContent(
      [
        '![各营业部交易量排名](data:image/png;base64,图表已生成并注册为 artifact)',
        '',
        '如需进一步分析，请告诉我。',
      ].join('\n'),
    );

    expect(content).toBe('如需进一步分析，请告诉我。');
    expect(content).not.toContain('data:image');
    expect(content).not.toContain('artifact');
  });

  test('uses user-facing wording for artifact mentions', () => {
    expect(sanitizeVisibleAssistantContent('最终给出可下载 artifact。')).toBe(
      '最终给出可下载 产物。',
    );
  });

  test('removes dangling incomplete stop phrases from visible answers', () => {
    expect(
      sanitizeVisibleAssistantContent('前 5 条数据如下：AAPL、MSFT。，已关'),
    ).toBe('前 5 条数据如下：AAPL、MSFT');

    expect(
      sanitizeVisibleAssistantContent(
        '可以画图。本项目支持折线图、柱状图、饼图、热力图等常见图表类型。 **需要您',
      ),
    ).toBe('可以画图。本项目支持折线图、柱状图、饼图、热力图等常见图表类型');

    expect(
      sanitizeVisibleAssistantContent(
        '请告诉我您想分析的具体表名或业务对象，我就可以帮您',
      ),
    ).toBe('请告诉我您想分析的具体表名或业务对象');
  });

  test('removes complete and partial reasoning blocks', () => {
    expect(
      sanitizeVisibleAssistantContent(
        '<think>internal reasoning</think>\n这是用户可见回答。',
      ),
    ).toBe('这是用户可见回答。');

    expect(
      sanitizeVisibleAssistantContent(
        '<think>\nThe model is still reasoning in English',
      ),
    ).toBe('');
  });

  test('removes common English reasoning prefixes from visible answers', () => {
    expect(
      sanitizeVisibleAssistantContent(
        [
          'Thought: I need to inspect the schema first.',
          'Action: askdata.metadata',
          'Final Answer: 已完成统计，订单金额为 100。',
        ].join('\n'),
      ),
    ).toBe('已完成统计，订单金额为 100。');
  });

  test('removes routine Chinese process narration from visible answers', () => {
    expect(
      sanitizeVisibleAssistantContent(
        [
          '这是一个简单查询请求，用户已明确指定表、字段和行数。我直接查询数据。',
          '让我先查看一下当前项目可用的数据表：',
          '前 5 条行情数据如下：',
          '',
          '| 日期 | 收盘价 |',
          '| --- | --- |',
          '| 2026-05-08 | 185.6 |',
        ].join('\n'),
      ),
    ).toBe(
      [
        '前 5 条行情数据如下：',
        '',
        '| 日期 | 收盘价 |',
        '| --- | --- |',
        '| 2026-05-08 | 185.6 |',
      ].join('\n'),
    );

    expect(
      sanitizeVisibleAssistantContent(
        [
          '直接执行查询，先确认字段后取值：',
          '字段已确认：trade_date（日期）、close_price（收盘价）。"股票"字段需要关联 stocks 表获取名称。',
          '',
          '已确认表结构。`stock_id` 需要关联 `stocks` 表获取股票名称，我来查询：',
          '',
          '| 日期 | 股票 | 收盘价 |',
          '| --- | --- | --- |',
          '| 2026-05-08 | Apple Inc. | 185.60 |',
        ].join('\n'),
      ),
    ).toBe(
      [
        '"股票"字段需要关联 stocks 表获取名称。',
        '',
        '`stock_id` 需要关联 `stocks` 表获取股票名称',
        '',
        '| 日期 | 股票 | 收盘价 |',
        '| --- | --- | --- |',
        '| 2026-05-08 | Apple Inc. | 185.60 |',
      ].join('\n'),
    );

    expect(
      sanitizeVisibleAssistantContent(
        [
          '这是一个简单预览请求，直接查字段后取数。',
          '需要先确认表结构中的时间字段，再查最新日期。',
          '`daily_prices` 最新交易日期为 **2026-05-08**。',
        ].join(' '),
      ),
    ).toBe('`daily_prices` 最新交易日期为 **2026-05-08**。');

    expect(
      sanitizeVisibleAssistantContent(
        [
          '：trade_date、close_price、stock_id。先查询小样本并生成趋势图。',
          '',
          '已完成收盘价趋势图。',
        ].join('\n'),
      ),
    ).toBe('已完成收盘价趋势图。');

    expect(
      sanitizeVisibleAssistantContent(
        [
          '',
          ' ：trade_date（交易日期）、close_price（收盘价）、stock_id（股票ID）。',
          '先查一个小样本看看数据分布。',
          '共3条记录（2026-05-06 至 2026-05-08）。用折线图画出收盘价趋势。',
          '收盘价趋势图已生成，数据范围为 2026-05-06 至 2026-05-08。',
        ].join('\n'),
      ),
    ).toBe(
      [
        '共3条记录（2026-05-06 至 2026-05-08）。用折线图画出收盘价趋势。',
        '收盘价趋势图已生成，数据范围为 2026-05-06 至 2026-05-08。',
      ].join('\n'),
    );

    expect(
      sanitizeVisibleAssistantContent(
        '好的字段，再生成收盘价趋势图（样例：AAPL & NVDA，2026年5月6日-8日）已生成。',
      ),
    ).toBe('收盘价趋势图（样例：AAPL & NVDA，2026年5月6日-8日）已生成。');

    expect(
      sanitizeVisibleAssistantContent(
        '我先确认字段和数据范围。小样本收盘价趋势图已生成。',
      ),
    ).toBe('小样本收盘价趋势图已生成。');

    expect(
      sanitizeVisibleAssistantContent('和数据范围。小样本收盘价趋势图已生成。'),
    ).toBe('小样本收盘价趋势图已生成。');

    expect(
      sanitizeVisibleAssistantContent(
        '数据中同一天有多只股票，需要先选一只股票再画趋势图。查一下有哪些股票可用： 小样本收盘价趋势图已生成。',
      ),
    ).toBe('小样本收盘价趋势图已生成。');

    expect(
      sanitizeVisibleAssistantContent(
        '查询完成，口径说明如下：**daily_prices** 表概况如下。',
      ),
    ).toBe('**daily_prices** 表概况如下。');

    expect(
      sanitizeVisibleAssistantContent(
        '字段说明：trade_date 是交易日期，close_price 是收盘价。',
      ),
    ).toBe('字段说明：trade_date 是交易日期，close_price 是收盘价。');
  });

  test('removes local image markdown from visible answers', () => {
    expect(
      sanitizeVisibleAssistantContent(
        [
          '已完成！图表如下：',
          '',
          '![收盘价趋势图](close_price_trend.png)',
          '',
          '**说明：** 数据已用于生成图表。',
        ].join('\n'),
      ),
    ).toBe('已完成！图表如下：\n\n**说明：** 数据已用于生成图表。');
  });
});
