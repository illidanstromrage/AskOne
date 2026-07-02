const {
  hasLocalImageMarkdown,
  hasIncompleteTail,
  hasChartIntentMismatch,
  hasUnexpectedFullScopeClaim,
  hasPreviewTotalLeak,
  hasProcessNarration,
  hasUnsupportedSampleClaim,
  hasUnexpectedFreshnessClaim,
  hasUnexpectedRangeClaim,
  isRateLimitedText,
  nextRateLimitState,
} = require('./ask-plus-138-eval-lib');

describe('ask plus 1.38 eval helpers', () => {
  test('detects provider token plan limits in model answers', () => {
    expect(
      isRateLimitedText(
        'Ran into this error: Rate limit exceeded: 已达到 Token Plan 用量上限 (2056)',
      ),
    ).toBe(true);
  });

  test('detects process narration leaks', () => {
    expect(
      hasProcessNarration(
        '已确认表结构。`stock_id` 需要关联 `stocks` 表，我来查询：',
      ),
    ).toBe(true);
    expect(
      hasProcessNarration(
        '字段已确认：trade_date、close_price。直接执行查询。',
      ),
    ).toBe(true);
    expect(
      hasProcessNarration('这是一个简单预览请求，直接查字段后取数。'),
    ).toBe(true);
    expect(
      hasProcessNarration('需要先确认表结构中的时间字段，再查最新日期。'),
    ).toBe(true);
    expect(
      hasProcessNarration('：trade_date、close_price。先查询小样本并生成趋势图。'),
    ).toBe(true);
    expect(
      hasProcessNarration('我需要关联 stocks 表获取股票代码，再绘图。'),
    ).toBe(true);
    expect(
      hasProcessNarration(
        '包含 price_id, stock_id, trade_date, close_price。查询是否有库存相关表。',
      ),
    ).toBe(true);
    expect(
      hasProcessNarration(
        '需要确认股票维度是否可通过关联表补齐名称/代码。已关联 stocks 主数据。',
      ),
    ).toBe(true);
    expect(
      hasProcessNarration(
        '好的字段，再收盘价趋势图（样例：AAPL & NVDA）已生成。',
      ),
    ).toBe(true);
    expect(hasProcessNarration('和数据范围。小样本收盘价趋势图已生成。')).toBe(
      true,
    );
    expect(
      hasProcessNarration(
        '数据中同一天有多只股票，需要先选一只股票再画趋势图。查一下有哪些股票可用：',
      ),
    ).toBe(true);
    expect(hasProcessNarration('查询完成，口径说明如下：')).toBe(true);
    expect(
      hasProcessNarration(
        '请先确认关键口径：1. 统计时段？2. 样本限制？',
      ),
    ).toBe(false);
    expect(
      hasProcessNarration(
        '需要确认以下关键口径：股票范围是全部股票还是特定股票代码？',
      ),
    ).toBe(false);
    expect(hasProcessNarration('查询结果如下：')).toBe(false);
  });

  test('detects local image markdown leaks', () => {
    expect(hasLocalImageMarkdown('![收盘价趋势图](close_price_trend.png)')).toBe(
      true,
    );
    expect(hasLocalImageMarkdown('![chart](https://example.com/chart.png)')).toBe(
      false,
    );
  });

  test('detects preview total count leaks', () => {
    expect(hasPreviewTotalLeak('数据按日期倒序排列，共覆盖 24 条记录。')).toBe(
      true,
    );
    expect(hasPreviewTotalLeak('数据共 24 条。')).toBe(true);
    expect(hasPreviewTotalLeak('前 5 条记录如下。')).toBe(false);
  });

  test('detects relative range claims not present in the prompt', () => {
    expect(
      hasUnexpectedRangeClaim(
        '已生成趋势图，展示近 30 个交易日的走势。',
        '帮我画收盘价趋势图，先小样本即可。',
      ),
    ).toBe(true);
    expect(
      hasUnexpectedRangeClaim(
        '已生成趋势图，展示近 30 个交易日的走势。',
        '帮我画近30个交易日的收盘价趋势图。',
      ),
    ).toBe(false);
  });

  test('detects unsupported sample coverage claims', () => {
    expect(
      hasUnsupportedSampleClaim(
        '样例数据中其余股票在此区间内仅有零星数据，因此选取了一只。',
      ),
    ).toBe(true);
    expect(
      hasUnsupportedSampleClaim('本图为小样本展示，选取 stock_id=5。'),
    ).toBe(false);
  });

  test('detects unrequested freshness claims', () => {
    expect(
      hasUnexpectedFreshnessClaim(
        '数据仅覆盖 2026 年 5 月上旬，距今较远。',
        '请查询记录数、日期范围和股票数量。',
      ),
    ).toBe(true);
    expect(
      hasUnexpectedFreshnessClaim(
        '截止日期为 2026-05-08，与当前日期差距较大，若需要近期行情请确认数据同步情况。',
        '请查询记录数、日期范围和股票数量。',
      ),
    ).toBe(true);
    expect(
      hasUnexpectedFreshnessClaim(
        '数据仅覆盖 2026 年 5 月上旬，距今较远。',
        '这份数据时效怎么样？',
      ),
    ).toBe(false);
  });

  test('detects incomplete answer tails', () => {
    expect(hasIncompleteTail('当前支持多种图表。 想')).toBe(true);
    expect(hasIncompleteTail('可以画图。**需要您')).toBe(true);
    expect(hasIncompleteTail('请告诉我具体表名，我就可以帮您')).toBe(true);
    expect(hasIncompleteTail('您想先画哪一种？')).toBe(false);
  });

  test('detects trend chart intent mismatches', () => {
    expect(
      hasChartIntentMismatch(
        '已完成小样本收盘价对比图，展示了5只股票在 2026-05-06 的收盘价。',
        '帮我画收盘价趋势图，先小样本即可。',
      ),
    ).toBe(true);
    expect(
      hasChartIntentMismatch(
        '已完成收盘价趋势图，x 轴为交易日期。',
        '帮我画收盘价趋势图，先小样本即可。',
      ),
    ).toBe(false);
  });

  test('detects full-scope claims on sample requests', () => {
    expect(
      hasUnexpectedFullScopeClaim(
        '展示全部数据（3 个交易日，4 只股票）。',
        '帮我画收盘价趋势图，先小样本即可。',
      ),
    ).toBe(true);
    expect(
      hasUnexpectedFullScopeClaim(
        '展示样本数据（3 个交易日，4 只股票）。',
        '帮我画收盘价趋势图，先小样本即可。',
      ),
    ).toBe(false);
  });

  test('aborts after consecutive rate limited results', () => {
    const first = nextRateLimitState(
      { consecutiveRateLimits: 0 },
      [{ rateLimited: true }],
      2,
    );
    expect(first).toEqual({
      consecutiveRateLimits: 1,
      shouldAbort: false,
    });

    expect(
      nextRateLimitState(first, [{ rateLimited: true }], 2),
    ).toEqual({
      consecutiveRateLimits: 2,
      shouldAbort: true,
    });
  });

  test('resets consecutive rate limit count after a useful result', () => {
    expect(
      nextRateLimitState(
        { consecutiveRateLimits: 1 },
        [{ rateLimited: false }],
        2,
      ),
    ).toEqual({
      consecutiveRateLimits: 0,
      shouldAbort: false,
    });
  });
});
