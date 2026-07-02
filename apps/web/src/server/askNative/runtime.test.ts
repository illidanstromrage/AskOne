import { AskResultType } from '@server/models/adaptor';
import {
  buildAskNativeMcpServers,
  buildAskNativePreviewSql,
  buildAskNativeResultFromGoose,
  buildAskNativeSimpleFactSql,
  buildAskNativeSessionSystemPrompt,
  buildAskNativeTurnPrompt,
  extractAskNativeSqlFromToolCalls,
  extractAskNativeSqlFromText,
  extractAskNativeToolCalls,
  runAskNativeGoose,
} from './runtime';
import {
  callGooseAcpCustomRequest,
  callGooseAcpOnce,
} from '@/server/askPlus/gooseAcpClient';
import { callAskDataTool } from '@/pages/api/internal/mcp/tools/call';
import { withRequestContext } from '@/lib/requestContext';
import axios from 'axios';
import { verifyMcpContextToken } from '@/server/mcpContextToken';
import { readProjectMcpRuntimeConfig } from '@/server/projectMcpRegistry';

jest.mock('axios', () => ({
  get: jest.fn(async () => ({ data: { value: {} } })),
  post: jest.fn(async () => ({ data: {} })),
  put: jest.fn(async () => ({ data: {} })),
}));

jest.mock('@/apollo/server/config', () => ({
  getConfig: () => ({
    wrenMetadataEndpoint: process.env.WREN_METADATA_ENDPOINT,
    wrenMetadataServiceToken: process.env.WREN_METADATA_SERVICE_TOKEN,
  }),
}));

jest.mock('@/server/askPlus/gooseAcpClient', () => ({
  callGooseAcpOnce: jest.fn(),
  callGooseAcpCustomRequest: jest.fn(),
}));

jest.mock('@/pages/api/internal/mcp/tools/call', () => ({
  callAskDataTool: jest.fn(),
}));

jest.mock('@/server/projectMcpRegistry', () => {
  const actual = jest.requireActual('@/server/projectMcpRegistry');
  return {
    ...actual,
    readProjectMcpRuntimeConfig: jest.fn(async (projectId: number) => ({
      projectId,
      servers: [],
      enabledServers: [],
      allowedToolNames: [
        'askdata.metadata',
        'askdata.query',
        'askdata.python',
        'presentation.deck',
      ],
      askOneToolNames: [
        'askdata.metadata',
        'askdata.query',
        'askdata.python',
        'presentation.deck',
      ],
      enabledSkills: ['askone-data-analyst', 'askone-artifact-producer'],
      externalServers: [],
    })),
  };
});

jest.mock('@/server/runtimeTools/registry', () => ({
  readProjectRuntimeToolPolicy: jest.fn(async () => []),
}));

const mockReadProjectMcpRuntimeConfig =
  readProjectMcpRuntimeConfig as jest.Mock;

const buildDefaultProjectMcpRuntimeConfig = (projectId: number) => ({
  projectId,
  servers: [],
  enabledServers: [],
  allowedToolNames: [
    'askdata.metadata',
    'askdata.query',
    'askdata.python',
    'presentation.deck',
  ],
  askOneToolNames: [
    'askdata.metadata',
    'askdata.query',
    'askdata.python',
    'presentation.deck',
  ],
  enabledSkills: ['askone-data-analyst', 'askone-artifact-producer'],
  externalServers: [],
});

const decodeRecipeDeeplink = (value: string) =>
  JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));

describe('ask native runtime', () => {
  const originalMcpContextTokenSecret = process.env.MCP_CONTEXT_TOKEN_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.MCP_CONTEXT_TOKEN_SECRET = 'test-context-secret';
    (axios.get as jest.Mock).mockResolvedValue({ data: { value: {} } });
    (axios.post as jest.Mock).mockResolvedValue({ data: {} });
    (axios.put as jest.Mock).mockResolvedValue({ data: {} });
    (globalThis as any).__askNativeProviderEnsureCache?.clear?.();
    (globalThis as any).__askNativeProviderEnsureLocks?.clear?.();
    (callAskDataTool as jest.Mock).mockReset();
    mockReadProjectMcpRuntimeConfig.mockImplementation(
      async (projectId: number) =>
        buildDefaultProjectMcpRuntimeConfig(projectId),
    );
    delete process.env.ASK_NATIVE_GOOSE_API_ENDPOINT;
    delete process.env.ASK_NATIVE_MAX_CONCURRENT_REQUESTS;
    delete process.env.WREN_METADATA_ENDPOINT;
  });

  afterEach(() => {
    if (originalMcpContextTokenSecret === undefined) {
      delete process.env.MCP_CONTEXT_TOKEN_SECRET;
    } else {
      process.env.MCP_CONTEXT_TOKEN_SECRET = originalMcpContextTokenSecret;
    }
  });

  test('builds a project MCP server with only ordinary Ask data tools', () => {
    const servers = buildAskNativeMcpServers(
      {
        question: 'daily_prices 有几条数据',
        projectId: 23,
        userId: 'u1',
        userEmail: 'analyst@example.com',
        userRoles: ['analyst'],
        projectMcp: {
          projectId: 23,
          servers: [],
          enabledServers: [],
          allowedToolNames: [],
          askOneToolNames: [
            'askdata.metadata',
            'askdata.query',
            'askdata.python',
            'presentation.deck',
          ],
          enabledSkills: [],
          externalServers: [],
        },
        toolPolicy: [],
      },
      'native-session-1',
    );

    expect(servers).toHaveLength(1);
    expect(servers[0].url).toContain('tools=metadata%2Cquery');
    expect(servers[0].headers).toContainEqual({
      name: 'x-askdata-enabled-tools',
      value: 'askdata.metadata,askdata.query',
    });
    const contextToken = servers[0].headers.find(
      (header: any) => header.name === 'x-askdata-context-token',
    )?.value;
    expect(contextToken).toEqual(expect.any(String));
    expect(
      verifyMcpContextToken(contextToken as string, 'test-context-secret'),
    ).toMatchObject({
      projectId: 23,
      sessionId: 'native-session-1',
      userId: 'u1',
      userEmail: 'analyst@example.com',
      userRoles: ['analyst'],
      allowedServerKeys: ['askone'],
      allowedTools: ['askdata.metadata', 'askdata.query'],
    });
    expect(servers[0].url).not.toContain('python');
    expect(servers[0].url).not.toContain('deck');
  });

  test('does not attach arbitrary external MCP servers to ordinary Ask Lite', () => {
    const servers = buildAskNativeMcpServers({
      question: '查一下数据',
      projectId: 23,
      projectMcp: {
        projectId: 23,
        servers: [],
        enabledServers: [],
        allowedToolNames: ['askdata.metadata', 'askdata.query', 'web.search'],
        askOneToolNames: ['askdata.metadata', 'askdata.query'],
        enabledSkills: [],
        externalServers: [
          {
            key: 'external-search',
            name: 'External Search',
            endpoint: 'http://external-mcp/mcp',
            transport: 'http',
            authType: 'none',
            secretRef: '',
            toolNames: ['web.search'],
          },
        ],
      },
      toolPolicy: [],
    } as any);

    expect(servers).toHaveLength(1);
    expect(servers[0].name).toBe('askone');
    expect(servers[0].url).not.toContain('external-mcp');
  });

  test('session prompt keeps ordinary Ask away from artifacts and sandbox tools', () => {
    const prompt = buildAskNativeSessionSystemPrompt({
      question: '这个表能画图么',
      projectId: 23,
      projectMcp: {
        projectId: 23,
        servers: [],
        enabledServers: [],
        allowedToolNames: [],
        askOneToolNames: [],
        enabledSkills: ['askone-artifact-producer'],
        externalServers: [],
      },
      toolPolicy: [],
    });

    expect(prompt).toContain('普通 Ask');
    expect(prompt).toContain('Ask Lite 内置 skill 流程');
    expect(prompt).toContain('意图路由、元数据对齐、SQL 只读核验、结果摘要');
    expect(prompt).toContain('项目、用户、会话隔离');
    expect(prompt).toContain('AskOne 范围守卫');
    expect(prompt).toContain('严禁使用或暗示附件');
    expect(prompt).toContain('高级能力边界');
    expect(prompt).toContain('引导用户切换到深度分析');
    expect(prompt).toContain('表数据预览规则');
    expect(prompt).toContain('默认 10');
    expect(prompt).toContain('不要改成 COUNT、MIN/MAX');
    expect(prompt).toContain('多指标/多计数结果契约');
    expect(prompt).toContain('一条 SQL 返回一张结果表');
    expect(prompt).toContain('不要调用 Goose load_skill');
    expect(prompt).not.toContain('askone-data-analyst');
    expect(prompt).not.toContain('askone-artifact-producer');
    expect(prompt).not.toContain('askone-sql-author');
    expect(prompt).not.toContain('askone-data-sampler');
  });

  test('session prompt grounds project data catalog questions in metadata', () => {
    const prompt = buildAskNativeSessionSystemPrompt({
      question: '财务指标',
      projectId: 23,
      projectMcp: {
        projectId: 23,
        servers: [],
        enabledServers: [],
        allowedToolNames: [],
        askOneToolNames: ['askdata.metadata', 'askdata.query'],
        enabledSkills: [],
        externalServers: [],
      },
      toolPolicy: [],
    });

    expect(prompt).toContain('数据资产盘点问题');
    expect(prompt).toContain('当前项目 metadata');
    expect(prompt).toContain('不要用行业常识泛泛列方向');
    expect(prompt).toContain('不要为了凑 SQL 编造查询');
  });

  test('extracts executed SQL from Goose query tool calls', () => {
    const toolCalls = [
      {
        name: 'query',
        arguments: { sql: 'select count(*) from daily_prices' },
        result: {
          ok: true,
          data: {
            executedSql: 'select count(*) as count from daily_prices',
          },
        },
      },
    ];

    expect(extractAskNativeSqlFromToolCalls(toolCalls)).toBe(
      'select count(*) as count from daily_prices',
    );
    expect(
      buildAskNativeResultFromGoose({
        text: '共有 24 条。',
        toolCalls,
        traceId: 'trace-1',
        routeReason: 'data-or-chart-request',
      }),
    ).toMatchObject({
      type: AskResultType.TEXT_TO_SQL,
      response: [
        {
          sql: 'select count(*) as count from daily_prices',
        },
      ],
      sqlGenerationReasoning: '共有 24 条。',
    });
  });

  test('falls back to a SQL candidate when the model writes a SQL code block', () => {
    const text = [
      '可以用下面的候选 SQL：',
      '```sql',
      'SELECT COUNT(*) AS row_count FROM askdata_pg.stock_demo.daily_prices;',
      '```',
      '口径：统计整表行数。',
    ].join('\n');

    expect(extractAskNativeSqlFromText(text)).toBe(
      'SELECT COUNT(*) AS row_count FROM askdata_pg.stock_demo.daily_prices;',
    );
    expect(
      buildAskNativeResultFromGoose({
        text,
        toolCalls: [],
        traceId: 'trace-sql-text',
        routeReason: 'data-or-chart-request',
      }),
    ).toMatchObject({
      type: AskResultType.TEXT_TO_SQL,
      response: [
        {
          sql: 'SELECT COUNT(*) AS row_count FROM askdata_pg.stock_demo.daily_prices;',
        },
      ],
    });
  });

  test('builds a generic count SQL fallback for clear table row-count questions', () => {
    expect(
      buildAskNativeSimpleFactSql(
        'askdata_pg.stock_demo.daily_prices 有几条数据',
      ),
    ).toBe(
      'SELECT COUNT(*) AS row_count FROM askdata_pg.stock_demo.daily_prices;',
    );
    expect(
      buildAskNativeResultFromGoose({
        text: '',
        toolCalls: [],
        traceId: 'trace-count-fallback',
        routeReason: 'data-or-chart-request',
        question: 'askdata_pg.stock_demo.daily_prices 有几条数据',
      }),
    ).toMatchObject({
      type: AskResultType.TEXT_TO_SQL,
      sqlGenerationReasoning: '按明确表名统计整表行数。',
      response: [
        {
          sql: 'SELECT COUNT(*) AS row_count FROM askdata_pg.stock_demo.daily_prices;',
        },
      ],
    });
  });

  test('builds a detail preview SQL for table data shorthand', () => {
    expect(
      buildAskNativePreviewSql({
        question: 'askdata_pg_stock_demo_stock_trades这个数据',
      }),
    ).toBe('SELECT * FROM askdata_pg_stock_demo_stock_trades LIMIT 10;');

    expect(
      buildAskNativePreviewSql({
        question: '查看 askdata_pg.stock_demo.stock_trades 前 3 条数据',
        sql: 'SELECT trade_id, trade_time FROM askdata_pg_stock_demo_stock_trades',
      }),
    ).toBe(
      'SELECT trade_id, trade_time FROM askdata_pg_stock_demo_stock_trades LIMIT 3;',
    );
  });

  test('replaces aggregate SQL with detail preview SQL for table preview questions', () => {
    const result = buildAskNativeResultFromGoose({
      text: '',
      toolCalls: [
        {
          name: 'askdata.query',
          arguments: {
            sql: 'SELECT COUNT(*) AS total_rows, MIN(trade_time) AS earliest_trade_time FROM askdata_pg_stock_demo_stock_trades',
          },
          result: {
            ok: true,
            data: {
              executedSql:
                'SELECT COUNT(*) AS total_rows, MIN(trade_time) AS earliest_trade_time FROM askdata_pg_stock_demo_stock_trades',
            },
          },
        },
      ],
      traceId: 'trace-preview-replacement',
      routeReason: 'data-or-chart-request',
      routeIntent: 'data',
      question: 'askdata_pg_stock_demo_stock_trades这个数据',
    });

    expect(result.response?.[0]?.sql).toBe(
      'SELECT * FROM askdata_pg_stock_demo_stock_trades LIMIT 10;',
    );
    expect(result.sqlGenerationReasoning).toContain('明细样例');
  });

  test('returns a concise general answer when no SQL was produced', () => {
    const result = buildAskNativeResultFromGoose({
      text: '可以。建议先选收盘价趋势、成交量柱状图或涨跌幅对比。你想先看哪一种？',
      toolCalls: [],
      traceId: 'trace-2',
    });

    expect(result).toMatchObject({
      type: AskResultType.GENERAL,
      response: [],
      isImmediateAnswer: true,
    });
    expect(result.intentReasoning).toContain('你想先看哪一种');
  });

  test('returns a capability fallback when exploration model output is empty', () => {
    const result = buildAskNativeResultFromGoose({
      text: '',
      toolCalls: [],
      traceId: 'trace-capability-empty',
      routeReason: 'capability-question',
      routeIntent: 'capability',
    });

    expect(result).toMatchObject({
      type: AskResultType.GENERAL,
      isImmediateAnswer: true,
    });
    expect(result.intentReasoning).toContain('收敛成可查的数据口径');
    expect(result.intentReasoning).toContain('基础图表建议');
    expect(result.intentReasoning).not.toContain('文件/附件线索');
    expect(result.intentReasoning).not.toContain('普通 Ask');
    expect(result.intentReasoning).not.toContain('Python 图表');
  });

  test('normalizes unsupported Lite artifact requests to a deep analysis handoff', () => {
    const result = buildAskNativeResultFromGoose({
      text: '当然可以，我可以生成 PPT，并提供 Python 脚本和文件下载。',
      toolCalls: [],
      traceId: 'trace-lite-artifact-boundary',
      routeReason: 'artifact-request',
      routeIntent: 'artifact',
      question: '帮我用 Python 生成一个 PPT 下载',
    });

    expect(result).toMatchObject({
      type: AskResultType.GENERAL,
      isImmediateAnswer: true,
    });
    expect(result.intentReasoning).toContain('只支持查数据、生成 SQL');
    expect(result.intentReasoning).toContain('深度分析');
    expect(result.intentReasoning).not.toContain('当然可以');
  });

  test('hands off advanced analysis capability questions to deep analysis', () => {
    const result = buildAskNativeResultFromGoose({
      text: '',
      toolCalls: [],
      traceId: 'trace-lite-advanced-boundary',
      routeReason: 'capability-question',
      routeIntent: 'capability',
      question: '能做机器学习预测么',
    });

    expect(result.intentReasoning).toContain('深度分析');
    expect(result.intentReasoning).toContain('机器学习');
    expect(result.intentReasoning).not.toContain('我可以帮你查数据、生成 SQL');
  });

  test('hands off executable Python or code-analysis requests to deep analysis', () => {
    const result = buildAskNativeResultFromGoose({
      text: '',
      toolCalls: [],
      traceId: 'trace-lite-python-boundary',
      routeReason: 'capability-question',
      routeIntent: 'capability',
      question: '帮我用 pandas 写代码清洗数据并做相关性分析',
    });

    expect(result.intentReasoning).toContain('深度分析');
    expect(result.intentReasoning).toContain('代码执行');
    expect(result.intentReasoning).not.toContain('我可以帮你查数据、生成 SQL');
  });

  test('hands off computation-heavy analysis even when Python is only implied', () => {
    const result = buildAskNativeResultFromGoose({
      text: '',
      toolCalls: [],
      traceId: 'trace-lite-computation-boundary',
      routeReason: 'capability-question',
      routeIntent: 'capability',
      question: '能不能做显著性检验并输出相关性热力图',
    });

    expect(result.intentReasoning).toContain('深度分析');
    expect(result.intentReasoning).toContain('高级分析');
    expect(result.intentReasoning).not.toContain('基础图表建议。你想先看');
  });

  test('keeps ordinary data taxonomy questions inside ordinary Ask', () => {
    const result = buildAskNativeResultFromGoose({
      text: '',
      toolCalls: [],
      traceId: 'trace-lite-taxonomy-question',
      routeReason: 'capability-question',
      routeIntent: 'capability',
      question: '行业分类有哪些数据可以查',
    });

    expect(result.intentReasoning).toContain('收敛成可查的数据口径');
    expect(result.intentReasoning).toContain('基础图表建议');
    expect(result.intentReasoning).not.toContain('深度分析');
  });

  test('normalizes native greeting answers to a concise Lite response', () => {
    const result = buildAskNativeResultFromGoose({
      text: [
        '你好！我是数据助手。',
        '1. 问数查询',
        '2. 业务术语对齐',
        '3. 数据验证',
      ].join('\n'),
      toolCalls: [],
      traceId: 'trace-greeting',
      routeReason: 'capability-general-intro',
      routeIntent: 'capability',
      question: '你好',
    });

    expect(result).toMatchObject({
      type: AskResultType.GENERAL,
      isImmediateAnswer: true,
    });
    expect(result.intentReasoning).toContain('收敛成可查的数据口径');
    expect(result.intentReasoning).toContain(
      '业务场景、数据对象、指标或时间范围',
    );
    expect(result.intentReasoning).not.toContain('1.');
    expect(result.intentReasoning).not.toContain('普通 Ask');
    expect(result.intentReasoning).not.toContain('文件');
  });

  test.each([
    '你好',
    '您好',
    'hello',
    '你能做什么',
    '你还挺棒的呢，你还会做什么啊',
    '帮我介绍一下能力',
  ])('keeps native greeting prompts generic: %s', (question) => {
    const prompt = buildAskNativeTurnPrompt({
      question,
      projectId: 23,
      histories: [],
      projectMcp: {
        enabledServers: [],
        askOneToolNames: [],
      },
    } as any);

    expect(prompt).toContain('通用能力入口');
    expect(prompt).toContain('不要绑定当前项目名');
    expect(prompt).toContain('不要调用任何工具');
    expect(prompt).toContain('不要编号清单');
    expect(prompt).toContain('只说查数据、生成 SQL、解释结果和基础图表建议');
    expect(prompt).toContain('业务场景、数据对象、指标或时间范围');
    expect(prompt).toContain('不要只问表名或指标');
    expect(prompt).not.toContain('文件/附件');
    expect(prompt).not.toContain('普通 Ask 上下文种子');
  });

  test('copies Ask+ style conversation memory for short table-selection follow-ups', () => {
    const prompt = buildAskNativeTurnPrompt({
      question: 'financial_reports 这个吧',
      projectId: 23,
      histories: [
        {
          id: 1,
          threadId: 1,
          question: '看下这个表的数据',
          sql: null,
          answerDetail: {
            status: 'FINISHED',
            content:
              '当前项目有 daily_prices、financial_reports、sectors、stock_trades。请问您想查看哪张表的数据？',
          },
        },
      ],
      projectMcp: {
        enabledServers: [],
        askOneToolNames: ['askdata.metadata', 'askdata.query'],
      },
      modelContext: [
        {
          referenceName: 'financial_reports',
          sourceTableName: 'askdata_pg.stock_demo.financial_reports',
          fields: [{ referenceName: 'report_id' }],
        },
      ],
    } as any);

    expect(prompt).toContain('Ask+ 同源历史会话种子上下文');
    expect(prompt).toContain('financial_reports 这个吧');
    expect(prompt).toContain('看下这个表的数据');
    expect(prompt).toContain('请问您想查看哪张表的数据');
    expect(prompt).toContain('必须把本轮理解为对上一轮澄清问题的回答');
    expect(prompt).toContain('继续完成上一轮任务');
    expect(prompt).toContain('重新通过 AskOne MCP 校验');
  });

  test('uses the previously confirmed object for short execution follow-ups', () => {
    const prompt = buildAskNativeTurnPrompt({
      question: '查一下数据吧',
      projectId: 23,
      histories: [
        {
          id: 1,
          threadId: 1,
          question: '财务报告 (financial_reports) 就这个吧',
          sql: null,
          answerDetail: {
            status: 'FINISHED',
            content:
              '好的，已确认使用 财务报告（financial_reports）表。请告诉我想查的具体指标、时间范围或股票。',
          },
        },
      ],
      projectMcp: {
        enabledServers: [],
        askOneToolNames: ['askdata.metadata', 'askdata.query'],
      },
      modelContext: [
        {
          referenceName: 'financial_reports',
          sourceTableName: 'askdata_pg.stock_demo.financial_reports',
          fields: [{ referenceName: 'revenue' }],
        },
      ],
    } as any);

    expect(prompt).toContain('Ask+ 同源历史会话种子上下文');
    expect(prompt).toContain('财务报告 (financial_reports) 就这个吧');
    expect(prompt).toContain('已确认使用 财务报告');
    expect(prompt).toContain('上一轮 assistant 已确认或选定某个表');
    expect(prompt).toContain('短执行语');
    expect(prompt).toContain('沿用上一轮已确认对象继续执行默认数据预览');
    expect(prompt).toContain('不要退回数据目录介绍');
  });

  test('keeps table rewrite follow-ups at the previous detail grain', () => {
    const prompt = buildAskNativeTurnPrompt({
      question: '上面这个表格，多加一个名称字段',
      projectId: 23,
      histories: [
        {
          id: 1,
          threadId: 1,
          question: '看下 stock_trades 这个表',
          sql: 'SELECT * FROM stock_trades LIMIT 10',
          answerDetail: {
            status: 'FINISHED',
            content: '已展示 stock_trades 前 10 条明细。',
          },
        },
      ],
      projectMcp: {
        enabledServers: [],
        askOneToolNames: [],
      },
    } as any);

    expect(prompt).toContain('上方表格基础上要求加列');
    expect(prompt).toContain('默认保持上一轮明细粒度');
    expect(prompt).toContain('过滤条件、排序和 LIMIT');
    expect(prompt).toContain('不要改成 GROUP BY 聚合');
  });

  test('does not use capability fallback for data routes that mention charts', () => {
    const result = buildAskNativeResultFromGoose({
      text: '',
      toolCalls: [],
      traceId: 'trace-data-empty',
      routeReason: 'data-or-chart-request',
      routeIntent: 'data',
    });

    expect(result).toMatchObject({
      type: AskResultType.GENERAL,
      isImmediateAnswer: true,
    });
    expect(result.intentReasoning).toContain('请补充要查询的数据范围');
    expect(result.intentReasoning).not.toContain('Ask+ 深度分析');
  });

  test('treats Goose execution errors as failed Ask tasks', () => {
    const result = buildAskNativeResultFromGoose({
      text: 'Ran into this error: Execution error: Invalid base URL',
      toolCalls: [],
      traceId: 'trace-error',
    });

    expect(result).toMatchObject({
      type: AskResultType.TEXT_TO_SQL,
      status: 'FAILED',
      response: [],
      error: {
        code: 'INTERNAL_SERVER_ERROR',
      },
    });
  });

  test('maps Goose provider auth errors to an LLM profile hint', () => {
    const result = buildAskNativeResultFromGoose({
      text: 'Ran into this error: Authentication error: Status: 401 Unauthorized. Response: Invalid token.',
      toolCalls: [],
      traceId: 'trace-auth-error',
    });

    expect(result).toMatchObject({
      type: AskResultType.TEXT_TO_SQL,
      status: 'FAILED',
      error: {
        message: expect.stringContaining('模型渠道鉴权失败'),
      },
    });
  });

  test('does not attach MCP servers for capability exploration', async () => {
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-1',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: '可以。先选一个图表方向？',
      response: { result: {} },
      toolList: [],
    });

    await runAskNativeGoose(
      {
        query: '这份数据适合做什么分析',
        deployId: 'deploy-1',
        projectId: 23,
      },
      'ask-native-test',
    );

    expect(callGooseAcpOnce).toHaveBeenCalledWith(
      expect.objectContaining({
        mcpServers: [],
      }),
    );
  });

  test('uses the independent Ask Lite service before prompting', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-1',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: '可以。先选一个图表方向？',
      response: { result: {} },
      toolList: [],
    });

    await runAskNativeGoose(
      {
        query: 'daily_prices 有几条数据',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
        threadId: 99,
        configurations: { llmProfile: 'llm-blue' },
      } as any,
      'ask-native-test',
    );

    expect(callGooseAcpOnce).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'http://ask:3100',
        sessionId: 'ask-native-project-23-user-user-main-thread-99',
        sessionMeta: expect.objectContaining({
          projectId: '23',
          userId: 'user-main',
          provider: expect.any(String),
          model: expect.any(String),
        }),
      }),
    );
  });

  test('answers greeting capability turns without calling Goose', async () => {
    const result = await runAskNativeGoose(
      {
        query: '你好',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
      } as any,
      'ask-native-static-capability-test',
    );

    expect(callGooseAcpOnce).not.toHaveBeenCalled();
    expect(result.askResult).toMatchObject({
      type: AskResultType.GENERAL,
      isImmediateAnswer: true,
    });
    expect(result.askResult.intentReasoning).toContain('收敛成可查的数据口径');
    expect(result.askResult.intentReasoning).toContain(
      '业务场景、数据对象、指标或时间范围',
    );
    expect(result.artifacts.answer).toContain('可查的数据口径');
    expect(result.artifacts.answer).not.toContain('PPT');
    expect(result.toolCalls).toEqual([]);
  });

  test('executes corrected detail preview when Goose summarized a table preview', async () => {
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-preview',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [
        {
          params: {
            update: {
              sessionUpdate: 'tool_call',
              toolCall: {
                id: 'tool-aggregate',
                rawInput: {
                  sql: 'SELECT COUNT(*) AS total_rows, MIN(trade_time) AS earliest_trade_time FROM askdata_pg_stock_demo_stock_trades',
                },
                _meta: {
                  goose: {
                    toolCall: {
                      toolName: 'query',
                      extensionName: 'askone',
                    },
                  },
                },
              },
            },
          },
        },
        {
          params: {
            update: {
              sessionUpdate: 'tool_call_update',
              toolCallUpdate: {
                id: 'tool-aggregate',
                fields: {
                  status: 'completed',
                  structuredContent: {
                    ok: true,
                    data: {
                      executedSql:
                        'SELECT COUNT(*) AS total_rows, MIN(trade_time) AS earliest_trade_time FROM askdata_pg_stock_demo_stock_trades',
                      records: [
                        {
                          total_rows: 16,
                          earliest_trade_time: '2026-05-08T09:35:00',
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      ],
      text: '',
      response: { result: {} },
      toolList: [{ name: 'askdata.query' }],
    });
    (callAskDataTool as jest.Mock).mockResolvedValue({
      columns: [{ name: 'trade_id', type: 'number' }],
      records: [{ trade_id: 1 }, { trade_id: 2 }],
      rowCount: { returned: 2, total: 16 },
      executedSql: 'SELECT * FROM askdata_pg_stock_demo_stock_trades LIMIT 10;',
    });

    const result = await runAskNativeGoose(
      {
        query: 'askdata_pg_stock_demo_stock_trades这个数据',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
      } as any,
      'ask-native-preview-correction',
    );

    expect(result.askResult.response?.[0]?.sql).toBe(
      'SELECT * FROM askdata_pg_stock_demo_stock_trades LIMIT 10;',
    );
    expect(callAskDataTool).toHaveBeenCalledWith(
      expect.objectContaining({
        tool: 'askdata.query',
        args: expect.objectContaining({
          sql: 'SELECT * FROM askdata_pg_stock_demo_stock_trades LIMIT 10;',
        }),
      }),
    );
    expect(result.artifacts.sql).toBe(
      'SELECT * FROM askdata_pg_stock_demo_stock_trades LIMIT 10;',
    );
    expect(result.artifacts.sqlResult.data.records).toEqual([
      { trade_id: 1 },
      { trade_id: 2 },
    ]);
    expect(result.trace.fallbackQuery).toMatchObject({
      attempted: true,
      succeeded: true,
    });
  });

  test('answers general capability intros with the static Ask template without calling Goose', async () => {
    const result = await runAskNativeGoose(
      {
        query: '你还挺棒的呢，你还会做什么啊',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
      } as any,
      'ask-native-general-capability-test',
    );

    expect(callGooseAcpOnce).not.toHaveBeenCalled();
    expect(result.askResult.intentReasoning).toContain('业务场景');
    expect(result.askResult.intentReasoning).toContain('数据对象');
    expect(result.askResult.intentReasoning).not.toContain(
      '你想先看哪张表或哪个指标',
    );
    expect(result.toolCalls).toEqual([]);
  });

  test('routes open capability turns through the shared Ask prompt without tools', async () => {
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-chart-capability',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: '可以。先确认想看的对象、指标和时间范围，我再判断适合趋势、对比还是分布。',
      response: { result: {} },
      toolList: [],
    });

    const result = await runAskNativeGoose(
      {
        query: '你会画图么',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
      } as any,
      'ask-native-open-capability-test',
    );

    expect(callGooseAcpOnce).toHaveBeenCalledWith(
      expect.objectContaining({
        mcpServers: [],
      }),
    );
    expect(result.askResult).toMatchObject({
      type: AskResultType.GENERAL,
      isImmediateAnswer: true,
    });
    expect(result.askResult.intentReasoning).toContain('对象、指标和时间范围');
    expect(result.toolCalls).toEqual([]);
  });

  test('executes a fallback query when Goose returns only a SQL candidate for data ask', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-1',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: [
        '根据上下文，您想查看 askdata_pg.stock_demo.sectors 表的数据。',
        '```sql',
        'SELECT sector_id, sector_code, sector_name FROM askdata_pg.stock_demo.sectors;',
        '```',
        '需要执行查询吗？',
      ].join('\n'),
      response: { result: {} },
      toolList: [],
    });
    (callAskDataTool as jest.Mock).mockResolvedValue({
      columns: [
        { name: 'sector_id', type: 'integer' },
        { name: 'sector_code', type: 'varchar' },
        { name: 'sector_name', type: 'varchar' },
      ],
      records: [
        { sector_id: 1, sector_code: 'TECH', sector_name: 'Technology' },
      ],
      returnedRows: 1,
      rowCount: { returned: 1, total: 1 },
      executedSql:
        'SELECT sector_id, sector_code, sector_name FROM askdata_pg.stock_demo.sectors LIMIT 10;',
    });

    const result = await runAskNativeGoose(
      {
        query: 'askdata_pg.stock_demo.sectors 查下这个数据',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
      },
      'ask-native-fallback-query-test',
    );

    expect(callAskDataTool).toHaveBeenCalledWith({
      tool: 'askdata.query',
      args: {
        sql: 'SELECT sector_id, sector_code, sector_name FROM askdata_pg.stock_demo.sectors LIMIT 10;',
        limit: 50,
      },
      projectId: 23,
      userContext: {
        userId: 'user-main',
        email: undefined,
        roles: undefined,
      },
    });
    expect(result.artifacts.sqlResult.data.records).toEqual([
      { sector_id: 1, sector_code: 'TECH', sector_name: 'Technology' },
    ]);
    expect(result.artifacts.toolCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'askdata.query',
          result: expect.objectContaining({
            ok: true,
          }),
        }),
      ]),
    );
  });

  test('isolates the global Ask Lite service by project, user, and thread', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-1',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: 'OK',
      response: { result: {} },
      toolList: [],
    });

    await withRequestContext(
      { userId: 'user-A', email: 'a@example.com', roles: ['analyst'] },
      () =>
        runAskNativeGoose(
          {
            query: 'daily_prices 有几条数据',
            deployId: 'deploy-1',
            projectId: 23,
            threadId: 99,
          } as any,
          'ask-native-test-user-a',
        ),
    );
    await withRequestContext(
      { userId: 'user-B', email: 'b@example.com', roles: ['analyst'] },
      () =>
        runAskNativeGoose(
          {
            query: 'daily_prices 有几条数据',
            deployId: 'deploy-1',
            projectId: 23,
            threadId: 99,
          } as any,
          'ask-native-test-user-b',
        ),
    );

    expect(callGooseAcpOnce).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        sessionId: 'ask-native-project-23-user-user-A-thread-99',
        sessionMeta: expect.objectContaining({
          projectId: '23',
          userId: 'user-A',
        }),
        mcpServers: [
          expect.objectContaining({
            url: expect.stringContaining('userId=user-A'),
            headers: expect.arrayContaining([
              { name: 'x-askdata-user-id', value: 'user-A' },
            ]),
          }),
        ],
      }),
    );
    expect(callGooseAcpOnce).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        sessionId: 'ask-native-project-23-user-user-B-thread-99',
        sessionMeta: expect.objectContaining({
          projectId: '23',
          userId: 'user-B',
        }),
        mcpServers: [
          expect.objectContaining({
            url: expect.stringContaining('userId=user-B'),
            headers: expect.arrayContaining([
              { name: 'x-askdata-user-id', value: 'user-B' },
            ]),
          }),
        ],
      }),
    );
  });

  test('isolates concurrent ordinary Ask runs across users, projects, and threads', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    (callGooseAcpOnce as jest.Mock).mockImplementation(async (payload) => {
      await new Promise((resolve) =>
        setTimeout(resolve, payload.sessionMeta?.projectId === '23' ? 20 : 5),
      );
      return {
        sessionId: payload.sessionId,
        createdSession: true,
        loadedSession: false,
        sessionSystemPromptApplied: true,
        notifications: [],
        text: 'OK',
        response: { result: {} },
        toolList: [],
      };
    });

    const cases = [
      {
        queryId: 'ask-native-p23-uA-t101',
        projectId: 23,
        threadId: 101,
        userId: 'user-A',
        email: 'a@example.com',
      },
      {
        queryId: 'ask-native-p24-uB-t202',
        projectId: 24,
        threadId: 202,
        userId: 'user-B',
        email: 'b@example.com',
      },
      {
        queryId: 'ask-native-p23-uC-t303',
        projectId: 23,
        threadId: 303,
        userId: 'user-C',
        email: 'c@example.com',
      },
    ];

    const results = await Promise.all(
      cases.map((item) =>
        withRequestContext(
          {
            userId: item.userId,
            email: item.email,
            roles: ['analyst'],
          },
          () =>
            runAskNativeGoose(
              {
                query: 'askdata_pg.stock_demo.daily_prices 有几条数据',
                deployId: `deploy-${item.projectId}`,
                projectId: item.projectId,
                threadId: item.threadId,
              } as any,
              item.queryId,
            ),
        ),
      ),
    );

    const calls = (callGooseAcpOnce as jest.Mock).mock.calls.map(
      ([payload]) => payload,
    );
    expect(calls).toHaveLength(cases.length);
    expect(new Set(calls.map((payload) => payload.sessionId)).size).toBe(
      cases.length,
    );

    for (const item of cases) {
      const expectedSessionId = `ask-native-project-${item.projectId}-user-${item.userId}-thread-${item.threadId}`;
      const call = calls.find(
        (payload) => payload.sessionId === expectedSessionId,
      );
      expect(call).toBeTruthy();
      expect(call).toMatchObject({
        sessionId: expectedSessionId,
        sessionMeta: {
          projectId: String(item.projectId),
          userId: item.userId,
        },
      });
      expect(call.mcpServers).toHaveLength(1);
      expect(call.mcpServers[0].url).toContain(`projectId=${item.projectId}`);
      expect(call.mcpServers[0].url).toContain(`userId=${item.userId}`);
      expect(call.mcpServers[0].url).toContain(
        `userEmail=${encodeURIComponent(item.email)}`,
      );
      expect(call.mcpServers[0].headers).toEqual(
        expect.arrayContaining([
          { name: 'x-askdata-project-id', value: String(item.projectId) },
          { name: 'x-askdata-session-id', value: expectedSessionId },
          { name: 'x-askdata-user-id', value: item.userId },
          { name: 'x-askdata-user-email', value: item.email },
        ]),
      );
      expect(results.map((result) => result.gooseSessionId)).toContain(
        expectedSessionId,
      );
    }
  });

  test('recomputes ordinary Ask MCP tools per project on the shared service', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    mockReadProjectMcpRuntimeConfig.mockImplementation(
      async (projectId: number) => {
        const askOneToolNames =
          projectId === 23
            ? ['askdata.metadata']
            : ['askdata.metadata', 'askdata.query'];
        return {
          projectId,
          servers: [],
          enabledServers: askOneToolNames.map((toolName) => ({
            key: `askdata-project-${projectId}-${toolName.split('.').pop()}`,
            toolNames: [toolName],
          })),
          allowedToolNames: askOneToolNames,
          askOneToolNames,
          enabledSkills:
            projectId === 23
              ? ['askone-metadata-grounding']
              : ['askone-data-analyst'],
          externalServers: [],
        };
      },
    );
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-1',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: 'OK',
      response: { result: {} },
      toolList: [],
    });

    await Promise.all([
      withRequestContext(
        { userId: 'same-user', email: 'same@example.com', roles: ['analyst'] },
        () =>
          runAskNativeGoose(
            {
              query: 'daily_prices 有几条数据',
              deployId: 'deploy-23',
              projectId: 23,
              threadId: 99,
            } as any,
            'ask-native-project-23-tools',
          ),
      ),
      withRequestContext(
        { userId: 'same-user', email: 'same@example.com', roles: ['analyst'] },
        () =>
          runAskNativeGoose(
            {
              query: 'daily_prices 有几条数据',
              deployId: 'deploy-24',
              projectId: 24,
              threadId: 99,
            } as any,
            'ask-native-project-24-tools',
          ),
      ),
    ]);

    const calls = (callGooseAcpOnce as jest.Mock).mock.calls.map(
      ([payload]) => payload,
    );
    const project23Call = calls.find(
      (payload) => payload.sessionMeta?.projectId === '23',
    );
    const project24Call = calls.find(
      (payload) => payload.sessionMeta?.projectId === '24',
    );
    expect(project23Call?.sessionId).toBe(
      'ask-native-project-23-user-same-user-thread-99',
    );
    expect(project24Call?.sessionId).toBe(
      'ask-native-project-24-user-same-user-thread-99',
    );
    expect(project23Call?.mcpServers[0].url).toContain('projectId=23');
    expect(project23Call?.mcpServers[0].url).toContain('tools=metadata');
    expect(project23Call?.mcpServers[0].url).not.toContain('query');
    expect(project24Call?.mcpServers[0].url).toContain('projectId=24');
    expect(project24Call?.mcpServers[0].url).toContain(
      'tools=metadata%2Cquery',
    );

    const readContextToken = (call: any) =>
      call.mcpServers[0].headers.find(
        (header: any) => header.name === 'x-askdata-context-token',
      )?.value;
    expect(
      verifyMcpContextToken(
        readContextToken(project23Call),
        'test-context-secret',
      ),
    ).toMatchObject({
      projectId: 23,
      userId: 'same-user',
      allowedServerKeys: ['askdata-project-23-metadata'],
      allowedTools: ['askdata.metadata'],
    });
    expect(
      verifyMcpContextToken(
        readContextToken(project24Call),
        'test-context-secret',
      ),
    ).toMatchObject({
      projectId: 24,
      userId: 'same-user',
      allowedServerKeys: [
        'askdata-project-24-metadata',
        'askdata-project-24-query',
      ],
      allowedTools: ['askdata.metadata', 'askdata.query'],
    });
  });

  test('uses the project-bound LLM profile and raw config-center secretRef for Ask Lite', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    process.env.WREN_METADATA_ENDPOINT = 'http://metadata-service:8090';
    (axios.get as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          value: {
            provider: ' OpenAI Compatible ',
            model: ' MiniMax-M2.7-highspeed ',
            apiBase: ' https://token.juda.dev/v1 ',
            secretRef: ' sk-project-minimax-key ',
            temperature: 0,
            maxTokens: 4096,
          },
        },
      })
      .mockRejectedValueOnce({ response: { status: 404 } });
    (axios.post as jest.Mock).mockResolvedValueOnce({
      data: { provider_name: 'custom_askone_ask_minimax_synced' },
    });
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-1',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: 'OK',
      response: { result: {} },
      toolList: [],
    });

    await runAskNativeGoose(
      {
        query: '不要调用任何工具，只回答两个字：OK',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
        configurations: { llmProfile: 'minimax' },
      } as any,
      'ask-native-secret-ref-test',
    );

    expect(axios.get).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(
        /^http:\/\/ask:3100\/config\/custom-providers\/custom_askone_ask_minimax_/,
      ),
      expect.objectContaining({ timeout: expect.any(Number) }),
    );
    expect(axios.post).toHaveBeenCalledWith(
      'http://ask:3100/config/custom-providers',
      expect.objectContaining({
        api_key: 'sk-project-minimax-key',
        api_url: 'https://token.juda.dev/v1',
        display_name: expect.stringMatching(/^askone ask minimax /),
        engine: 'openai_compatible',
        models: ['MiniMax-M2.7-highspeed'],
        preserves_thinking: true,
        requires_auth: true,
        supports_streaming: true,
      }),
      expect.objectContaining({ timeout: expect.any(Number) }),
    );
    expect(callGooseAcpCustomRequest).not.toHaveBeenCalled();
    const sessionMeta = (callGooseAcpOnce as jest.Mock).mock.calls[0][0]
      .sessionMeta;
    expect(sessionMeta).toEqual(
      expect.objectContaining({
        provider: 'custom_askone_ask_minimax_synced',
        model: 'MiniMax-M2.7-highspeed',
        maxTokens: 4096,
        recipeDeeplink: expect.any(String),
      }),
    );
    expect(decodeRecipeDeeplink(sessionMeta.recipeDeeplink)).toMatchObject({
      settings: {
        goose_provider: 'custom_askone_ask_minimax_synced',
        goose_model: 'MiniMax-M2.7-highspeed',
        temperature: 0,
      },
    });
    delete process.env.WREN_METADATA_ENDPOINT;
  });

  test('updates an existing Goose custom provider before starting Ask Lite', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    process.env.WREN_METADATA_ENDPOINT = 'http://metadata-service:8090';
    (axios.get as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          value: {
            provider: 'OpenAI Compatible',
            model: 'MiniMax-M2.7-highspeed',
            apiBase: 'https://token.juda.dev/v1',
            secretRef: 'sk-project-minimax-key',
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          config: {
            name: 'custom_askone_ask_minimax_existing',
          },
        },
      });
    (axios.put as jest.Mock).mockResolvedValueOnce({
      data: 'Updated custom provider',
    });
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-existing-provider',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: 'OK',
      response: { result: {} },
      toolList: [],
    });

    await runAskNativeGoose(
      {
        query: '不要调用任何工具，只回答两个字：OK',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
        configurations: { llmProfile: 'minimax' },
      } as any,
      'ask-native-existing-provider-test',
    );

    expect(axios.put).toHaveBeenCalledWith(
      expect.stringMatching(
        /^http:\/\/ask:3100\/config\/custom-providers\/custom_askone_ask_minimax_/,
      ),
      expect.objectContaining({
        api_key: 'sk-project-minimax-key',
        api_url: 'https://token.juda.dev/v1',
        engine: 'openai_compatible',
        models: ['MiniMax-M2.7-highspeed'],
      }),
      expect.objectContaining({ timeout: expect.any(Number) }),
    );
    expect(callGooseAcpOnce).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionMeta: expect.objectContaining({
          provider: expect.stringMatching(/^custom_askone_ask_minimax_/),
          recipeDeeplink: expect.any(String),
        }),
      }),
    );
    delete process.env.WREN_METADATA_ENDPOINT;
  });

  test('uses a recipe deeplink for the project LLM binding when Ask Lite input omits llmProfile', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    process.env.WREN_METADATA_ENDPOINT = 'http://metadata-service:8090';
    (axios.get as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          value: {
            llmProfile: 'minimax',
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          value: {
            provider: 'OpenAI Compatible',
            model: 'MiniMax-M2.7-highspeed',
            apiBase: 'https://token.juda.dev/v1',
            secretRef: 'sk-project-minimax-key',
            maxTokens: 4096,
          },
        },
      })
      .mockRejectedValueOnce({ response: { status: 404 } });
    (axios.post as jest.Mock).mockResolvedValueOnce({
      data: { provider_name: 'custom_askone_ask_minimax_project' },
    });
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-project-profile',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: 'OK',
      response: { result: {} },
      toolList: [],
    });

    await runAskNativeGoose(
      {
        query: '不要调用任何工具，只回答两个字：OK',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
      } as any,
      'ask-native-project-profile-test',
    );

    expect(axios.get).toHaveBeenNthCalledWith(
      1,
      'http://metadata-service:8090/v1/config/project/23',
      expect.any(Object),
    );
    expect(axios.get).toHaveBeenNthCalledWith(
      2,
      'http://metadata-service:8090/v1/config/llm/minimax',
      expect.any(Object),
    );
    const sessionMeta = (callGooseAcpOnce as jest.Mock).mock.calls[0][0]
      .sessionMeta;
    expect(sessionMeta).toEqual(
      expect.objectContaining({
        provider: 'custom_askone_ask_minimax_project',
        model: 'MiniMax-M2.7-highspeed',
        maxTokens: 4096,
        recipeDeeplink: expect.any(String),
      }),
    );
    expect(decodeRecipeDeeplink(sessionMeta.recipeDeeplink)).toMatchObject({
      settings: {
        goose_provider: 'custom_askone_ask_minimax_project',
        goose_model: 'MiniMax-M2.7-highspeed',
      },
    });
    delete process.env.WREN_METADATA_ENDPOINT;
  });

  test('uses a legacy provider id when Goose custom provider HTTP APIs are unavailable', async () => {
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT = 'http://ask:3100';
    process.env.WREN_METADATA_ENDPOINT = 'http://metadata-service:8090';
    (axios.get as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          value: {
            provider: 'OpenAI Compatible',
            model: 'MiniMax-M3',
            apiBase: ' https://api.minimaxi.com/v1',
            secretRef:
              'sk-cp-n4a54MpAZB8LW_kisHUUrxNGkmfqhVfAXtnN2xcHJVR_XoMStCJMKjDUw_EBG3al4TpPrsfXA0ovDmuZaKFiCD7aC8sbLHfXwITdapKIG7N_wrsHCW3fg6M',
          },
        },
      })
      .mockRejectedValueOnce({ response: { status: 404 } });
    (axios.post as jest.Mock).mockRejectedValueOnce(new Error('404 Not Found'));
    (callGooseAcpOnce as jest.Mock).mockResolvedValue({
      sessionId: 'goose-session-provider-fallback',
      createdSession: true,
      loadedSession: false,
      sessionSystemPromptApplied: true,
      notifications: [],
      text: 'OK',
      response: { result: {} },
      toolList: [],
    });

    const result = await runAskNativeGoose(
      {
        query: '不要调用任何工具，只回答两个字：OK',
        deployId: 'deploy-1',
        projectId: 23,
        userId: 'user-main',
        configurations: { llmProfile: 'minimax_m3_newapi' },
      } as any,
      'ask-native-provider-fallback-test',
    );

    expect(result.askResult.status).toBe('FINISHED');
    expect(callGooseAcpOnce).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionMeta: expect.objectContaining({
          provider: 'custom_askone_ask_minimax_m3_newapi_20aac50580fc',
          model: 'MiniMax-M3',
          recipeDeeplink: expect.any(String),
        }),
      }),
    );
    const sessionMeta = (callGooseAcpOnce as jest.Mock).mock.calls[0][0]
      .sessionMeta;
    expect(decodeRecipeDeeplink(sessionMeta.recipeDeeplink)).toMatchObject({
      settings: {
        goose_provider: 'custom_askone_ask_minimax_m3_newapi_20aac50580fc',
        goose_model: 'MiniMax-M3',
      },
    });
    delete process.env.WREN_METADATA_ENDPOINT;
  });

  test('limits ordinary Ask requests against the global runtime', async () => {
    process.env.ASK_NATIVE_MAX_CONCURRENT_REQUESTS = '1';
    let active = 0;
    let maxActive = 0;
    (callGooseAcpOnce as jest.Mock).mockImplementation(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 30));
      active -= 1;
      return {
        sessionId: 'goose-session-1',
        createdSession: true,
        loadedSession: false,
        sessionSystemPromptApplied: true,
        notifications: [],
        text: 'OK',
        response: { result: {} },
        toolList: [],
      };
    });

    await Promise.all([
      runAskNativeGoose(
        {
          query: '不要调用任何工具，只回答两个字：OK',
          deployId: 'deploy-1',
          projectId: 23,
        },
        'ask-native-concurrency-1',
      ),
      runAskNativeGoose(
        {
          query: '不要调用任何工具，只回答两个字：OK',
          deployId: 'deploy-1',
          projectId: 23,
        },
        'ask-native-concurrency-2',
      ),
    ]);

    expect(callGooseAcpOnce).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
  });

  test('normalizes Goose ACP tool notifications into query tool calls', () => {
    const notifications = [
      {
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCall: {
              id: 'tool-1',
              rawInput: { sql: 'select count(*) from daily_prices' },
              _meta: {
                goose: {
                  toolCall: {
                    toolName: 'query',
                    extensionName: 'askone',
                  },
                },
              },
            },
          },
        },
      },
      {
        params: {
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallUpdate: {
              id: 'tool-1',
              fields: {
                status: 'completed',
                structuredContent: {
                  ok: true,
                  data: {
                    executedSql: 'select count(*) as count from daily_prices',
                  },
                },
              },
            },
          },
        },
      },
    ];

    expect(extractAskNativeToolCalls(notifications)).toMatchObject([
      {
        name: 'query',
        arguments: { sql: 'select count(*) from daily_prices' },
        result: {
          ok: true,
          data: {
            executedSql: 'select count(*) as count from daily_prices',
          },
        },
      },
    ]);
  });
});
