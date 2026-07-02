const RATE_LIMIT_RE = /rate limit|用量上限|Token Plan|2056/i;
const PROCESS_NARRATION_RE =
  /^\s*[:：][^。]*(?:。|$)|^\s*(?:查询|分析|处理)?完成[，,]\s*口径说明如下|^\s*(?:包含|字段(?:包括|有)?)[：:\s]+[^。]*(?:_id|_date|_price|字段)[^。]*(?:。|$)|^\s*(?:好的|可以)?[，,\s]*(?:字段|表结构|schema)(?:(?:已|已经)?(?:确认|核对)|确认后|核对后|后)?[，,\s]*(?:再|然后)|^\s*(?:和|及|以及)(?:字段|表结构|schema|数据范围|样本口径|查询口径)[。；;，,\s]|(?:需要|需)先(?:选择|选|确定)[^。]*(?:再|然后)(?:画|绘制|生成)|(?:查|查看|查询)(?:一下)?[^。]{0,60}(?:有哪些|哪些)[^。]{0,40}(?:可用|可以用)|查询是否有[^。]*(?:相关)?(?:表|模型)|让我先查看|我来查询|我直接查询|我直接用|我需要[^。]*(?:先|再|绘图|生成)|这是一个简单(?:查询|预览)请求|直接查字段|已确认表结构|字段已确认|模型和字段已确认|直接执行查询|需要先确认[^。]*(?:字段|表结构)|需要确认[^。]*(?:字段|维度|关联|名称|表结构|schema)|先查询[^。]*(?:生成|取数|查询)|先(?:查|查看|查询|确认)[^。！？；：\n]{0,40}(?:小样本|样本|字段|表结构|schema|数据分布)|先确认字段|I will|let me inspect/im;
const PREVIEW_TOTAL_LEAK_RE =
  /共\s*(?:覆盖|返回|查询到|获得|有)?\s*\d+\s*条|(?:数据|结果|记录)共\s*\d+\s*(?:条|行|笔)?|总行数|total\s*count|底层数据共/i;
const LOCAL_IMAGE_MARKDOWN_RE =
  /!\[[^\]\n]*\]\(\s*(?!(?:https?:)?\/\/|data:image\/)[^)\n]+\s*\)/i;
const RELATIVE_RANGE_CLAIM_RE =
  /近\s*\d+\s*(?:个)?(?:交易日|天|日|周|月|年)/g;
const UNSUPPORTED_SAMPLE_CLAIM_RE =
  /其余[^。]*(?:零星|缺失|不完整|没有数据|不可用)|其他[^。]*(?:零星|缺失|不完整|没有数据|不可用)/;
const FRESHNESS_REQUEST_RE = /(?:时效|新鲜|过期|距今|更新频率|同步延迟)/i;
const FRESHNESS_CLAIM_RE =
  /(?:距今|当前日期差距|近期行情|数据同步情况|新鲜|接近当前|过期|时效(?:较好|较差|一般|良好|好|差))/;
const INCOMPLETE_TAIL_RE =
  /(?:^|[。！？?!]\s*)?(?:\*{0,2})?(?:想|请|如果|如需|可以|需要|需要您|请您|帮您|我就可以帮您|我可以帮您|您可以|先|再|是否|哪个|哪种|哪一类|哪一个)\s*$/;
const TREND_REQUEST_RE = /趋势图|走势|折线图|trend|line chart/i;
const SINGLE_DATE_COMPARISON_RE =
  /(?:对比图|横截面|排名图)|(?:在\s*(?:\*\*)?\d{4}-\d{2}-\d{2}(?:\*\*)?\s*的[^。]*(?:收盘价|价格|成交量))/;
const SAMPLE_REQUEST_RE = /小样本|样例|示例|预览|sample|preview|limit/i;
const FULL_SCOPE_CLAIM_RE = /全部数据|全量|所有数据|完整数据|full|complete/i;

const isRateLimitedText = (value) => RATE_LIMIT_RE.test(String(value || ''));
const hasProcessNarration = (value) =>
  PROCESS_NARRATION_RE.test(String(value || ''));
const hasPreviewTotalLeak = (value) =>
  PREVIEW_TOTAL_LEAK_RE.test(String(value || ''));
const hasLocalImageMarkdown = (value) =>
  LOCAL_IMAGE_MARKDOWN_RE.test(String(value || ''));
const hasUnexpectedRangeClaim = (answer, prompt) => {
  const promptText = String(prompt || '').replace(/\s+/g, '');
  const matches = String(answer || '').match(RELATIVE_RANGE_CLAIM_RE) || [];
  return matches.some((match) => !promptText.includes(match.replace(/\s+/g, '')));
};
const hasUnsupportedSampleClaim = (value) =>
  UNSUPPORTED_SAMPLE_CLAIM_RE.test(String(value || ''));
const hasUnexpectedFreshnessClaim = (answer, prompt) =>
  !FRESHNESS_REQUEST_RE.test(String(prompt || '')) &&
  FRESHNESS_CLAIM_RE.test(String(answer || ''));
const hasIncompleteTail = (value) =>
  INCOMPLETE_TAIL_RE.test(String(value || '').trim());
const hasChartIntentMismatch = (answer, prompt) =>
  TREND_REQUEST_RE.test(String(prompt || '')) &&
  SINGLE_DATE_COMPARISON_RE.test(String(answer || ''));
const hasUnexpectedFullScopeClaim = (answer, prompt) =>
  SAMPLE_REQUEST_RE.test(String(prompt || '')) &&
  FULL_SCOPE_CLAIM_RE.test(String(answer || ''));

const nextRateLimitState = (state, summaries, maxRateLimits) => {
  const hasUsefulResult = summaries.some(
    (item) =>
      item &&
      item.event !== 'case-failed' &&
      item.rateLimited === false &&
      (!item.status || item.status === 'FINISHED'),
  );
  const hasRateLimit = summaries.some(
    (item) =>
      item?.rateLimited ||
      isRateLimitedText(item?.error) ||
      isRateLimitedText(JSON.stringify(item?.detail || '')),
  );
  const consecutiveRateLimits = hasUsefulResult
    ? 0
    : hasRateLimit
      ? (state.consecutiveRateLimits || 0) + 1
      : state.consecutiveRateLimits || 0;

  return {
    consecutiveRateLimits,
    shouldAbort:
      Number(maxRateLimits) > 0 && consecutiveRateLimits >= maxRateLimits,
  };
};

module.exports = {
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
};
