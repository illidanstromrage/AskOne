const INTERNAL_IMAGE_MARKDOWN_RE =
  /!\[[^\]\n]*\]\(\s*(?:data:image\/[^)]*|[^)]*(?:artifact|图表已生成|已注册|注册为)[^)]*)\s*\)/gi;

const LOCAL_IMAGE_MARKDOWN_RE =
  /!\[[^\]\n]*\]\(\s*(?!(?:https?:)?\/\/|data:image\/)[^)\n]+\s*\)/gi;

const ROUTINE_CHINESE_PROCESS_LINE_RE =
  /^\s*直接(?:执行查询|查字段后取数)(?:，先确认字段后取值)?[：:。.!！]?\s*$|^\s*(?:我|我们|让我|让我们|现在我|接下来我|下面我)(?:先|来|会|将|直接|准备)?[^。\n]{0,60}(?:查询|查看|确认|执行|调用|读取|检索|分析|处理)[^。\n]*(?:[。.!！:：]|$)/gim;

const ROUTINE_CHINESE_PROCESS_PHRASE_RE =
  /^\s*[：:][^。\n]{0,160}(?:。|$)\s*|^\s*(?:查询|分析|处理)?完成[，,]\s*口径说明如下[：:]?\s*|这是(?:一个|本轮)?.{0,40}(?:请求|任务).{0,80}(?:查询|执行|查看|确认|处理|分析|预览|查字段|取数)[^。\n]*(?:。|$)\s*|(?:需要|需)先确认[^。\n]*(?:字段|表结构|schema)[^。\n]*(?:再查|查询|取数)[^。\n]*(?:。|$)\s*|先查询[^。\n]*(?:生成|取数|查询)[^。\n]*(?:。|$)\s*|(?:先)?(?:查|查看|查询|确认|读取)(?:一个|一下|下)?[^。\n]{0,40}(?:小样本|样本|字段|表结构|schema|数据分布)[^。\n]*(?:。|$)\s*|(?:模型和字段|字段|表结构)(?:已|已经)确认[：:][^。\n]*(?:。|$)\s*|已(?:经)?确认(?:了)?(?:表结构|字段|schema)[。；;，,]?\s*|(?:，|,|\s)*(?:我来|我直接|我会|我将|我先|现在我|接下来我|下面我)(?:先|直接|开始)?(?:查询|执行|查看|确认|处理|分析|生成)(?:一下|数据|图表)?[^。\n]{0,60}[：:。.!！]?/gim;

const LEFTOVER_PROCESS_PREFIX_RE =
  /^\s*(?:好的|可以)?[，,\s]*(?:字段|表结构|schema)(?:(?:已|已经)?(?:确认|核对)|确认后|核对后|后)?[，,\s]*(?:再|然后)\s*/i;

const LEFTOVER_PROCESS_FRAGMENT_RE =
  /^\s*(?:和|及|以及)(?:字段|表结构|schema|数据范围|样本口径|查询口径)[。；;，,\s]*/i;

const LEADING_SELECTION_PROCESS_RE =
  /^\s*(?:数据中|表中)?[^。\n]{0,40}(?:需要|需)先(?:选择|选|确定)[^。\n]{0,80}(?:再|然后)(?:画|绘制|生成)[^。\n]*(?:[。.!！:：]|$)\s*/i;

const LEADING_AVAILABILITY_PROBE_RE =
  /^\s*(?:查|查看|查询)(?:一下)?[^。\n]{0,60}(?:有哪些|哪些)[^。\n]{0,40}(?:可用|可以用)[：:。.!！]?\s*/i;

const LEADING_ARTIFACT_VERB_RE =
  /^\s*(?:生成|绘制|创建)(?=[^。\n]{0,80}(?:图|图表|文件|PPT|Excel|表格|报告))/i;

const DANGLING_CHINESE_HELP_TAIL_RE =
  /[，,。；;\s]*(?:\*{0,2})?(?:我就可以帮您|我可以帮您|可以帮您|帮您|需要您|请您|您可以|如需|如果|可以|需要|想|请)\s*$/;

export const stripReasoningContent = (value: string) => {
  const text = String(value || '');
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .replace(/<thinking>[\s\S]*$/gi, '')
    .replace(/<\/think>/gi, '')
    .replace(/<\/thinking>/gi, '');
};

export const sanitizeVisibleAssistantContent = (value: string) => {
  const text = stripReasoningContent(value);
  return text
    .replace(/\r\n/g, '\n')
    .replace(INTERNAL_IMAGE_MARKDOWN_RE, '')
    .replace(LOCAL_IMAGE_MARKDOWN_RE, '')
    .replace(
      /^\s*(Thought|Action|Observation|Reasoning|Analysis)\s*:\s*.*$/gim,
      '',
    )
    .replace(ROUTINE_CHINESE_PROCESS_LINE_RE, '')
    .replace(LEADING_SELECTION_PROCESS_RE, '')
    .replace(LEADING_AVAILABILITY_PROBE_RE, '')
    .replace(ROUTINE_CHINESE_PROCESS_PHRASE_RE, '')
    .replace(LEFTOVER_PROCESS_PREFIX_RE, '')
    .replace(LEFTOVER_PROCESS_FRAGMENT_RE, '')
    .replace(LEADING_ARTIFACT_VERB_RE, '')
    .replace(/^\s*(Final Answer|Answer)\s*:\s*/gim, '')
    .replace(/^\s*Here is (the )?(final )?(answer|result)\s*:?\s*$/gim, '')
    .replace(/^\s*I (will|need to|am going to)\s+.*$/gim, '')
    .replace(/\bartifact\b/gi, '产物')
    .replace(/[，,。；;\s]*(?:已关|已关闭|已结束)\s*$/g, '')
    .replace(DANGLING_CHINESE_HELP_TAIL_RE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
