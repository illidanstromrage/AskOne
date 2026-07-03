import fs from 'node:fs';
import path from 'node:path';
import axios from 'axios';
import { getPlatformConfigValue } from '@/lib/platformConfig';
import { buildNativeMcpServers } from './runtimeMcpServers';
import {
  buildAskPlusRuntimeKey,
  buildRuntimeManagerProxyEndpoint,
  buildAskPlusWorkspaceCwd,
  formatAttachmentPrompt,
  formatProgressiveCollaborationPrompt,
  getAcpWaitProfile,
  getAttachmentParserInlineWaitMs,
  buildRuntimeArtifactDownloadRequest,
  resolveEffectiveAskPlusLlmProfile,
  buildNativePrompt,
  buildNativeSessionSystemPrompt,
  buildNativeTurnPrompt,
  buildWorkspaceSkillPayload,
  buildGooseFinalLiveActivity,
  cancelAskPlusGoosePrompt,
  extractGooseLiveActivity,
  extractGooseToolCalls,
  formatGooseLiveActivityForStorage,
  resolveGooseToolListCheckMode,
  resolveRuntimeExecutionAdminUrl,
  resolveRuntimeExecutionArtifactDownloadUrl,
  runWithConcurrencyLimit,
  sanitizeAskPlusVisibleAnswer,
  hasRenderableAskPlusOutput,
  startAskPlusRuntime,
  stopAskPlusRuntime,
  summarizeSqlResultForMemory,
} from './runtime';
import { withRequestContext } from '@/lib/requestContext';
import {
  classifyAskPlusOutputRoute,
  formatArtifactToolPrompt,
  isAskPlusCapabilityQuestion,
  isAskPlusGeneralCapabilityIntroQuestion,
} from './runtimeCapabilities';
import { verifyMcpContextToken } from '@/server/mcpContextToken';

jest.mock('@/lib/platformConfig', () => ({
  getPlatformConfigValue: jest.fn(),
}));

jest.mock('@/apollo/server/config', () => ({
  getConfig: () => ({
    wrenMetadataEndpoint: process.env.WREN_METADATA_ENDPOINT,
    wrenMetadataServiceToken: process.env.WREN_METADATA_SERVICE_TOKEN,
  }),
}));

const mockedGetPlatformConfigValue =
  getPlatformConfigValue as jest.MockedFunction<typeof getPlatformConfigValue>;

describe('ask plus native runtime MCP servers', () => {
  const originalExecutionInGoose = process.env.ASK_PLUS_EXECUTION_IN_GOOSE;
  const originalRuntimeMcpUrl = process.env.ASK_PLUS_RUNTIME_MCP_URL;
  const originalExternalMcpMode = process.env.ASK_PLUS_EXTERNAL_MCP_MODE;
  const originalWebInternalBaseUrl = process.env.ASKONE_WEB_INTERNAL_BASE_URL;
  const originalMcpContextTokenSecret = process.env.MCP_CONTEXT_TOKEN_SECRET;
  const originalFinanceMcpToken = process.env.FINANCE_MCP_TOKEN;

  afterEach(() => {
    if (originalExecutionInGoose === undefined) {
      delete process.env.ASK_PLUS_EXECUTION_IN_GOOSE;
    } else {
      process.env.ASK_PLUS_EXECUTION_IN_GOOSE = originalExecutionInGoose;
    }
    if (originalRuntimeMcpUrl === undefined) {
      delete process.env.ASK_PLUS_RUNTIME_MCP_URL;
    } else {
      process.env.ASK_PLUS_RUNTIME_MCP_URL = originalRuntimeMcpUrl;
    }
    if (originalExternalMcpMode === undefined) {
      delete process.env.ASK_PLUS_EXTERNAL_MCP_MODE;
    } else {
      process.env.ASK_PLUS_EXTERNAL_MCP_MODE = originalExternalMcpMode;
    }
    if (originalWebInternalBaseUrl === undefined) {
      delete process.env.ASKONE_WEB_INTERNAL_BASE_URL;
    } else {
      process.env.ASKONE_WEB_INTERNAL_BASE_URL = originalWebInternalBaseUrl;
    }
    if (originalMcpContextTokenSecret === undefined) {
      delete process.env.MCP_CONTEXT_TOKEN_SECRET;
    } else {
      process.env.MCP_CONTEXT_TOKEN_SECRET = originalMcpContextTokenSecret;
    }
    if (originalFinanceMcpToken === undefined) {
      delete process.env.FINANCE_MCP_TOKEN;
    } else {
      process.env.FINANCE_MCP_TOKEN = originalFinanceMcpToken;
    }
  });

  const basePayload = {
    projectId: 12,
    context: {
      projectMcp: {
        askOneToolNames: ['askdata.metadata', 'askdata.query'],
        enabledServers: [
          {
            key: 'askdata-project-12-datasource',
            toolNames: ['askdata.query'],
          },
        ],
        externalServers: [],
      },
    },
  };

  test('exposes enabled runtime-only AskOne tools to Goose MCP', () => {
    process.env.MCP_CONTEXT_TOKEN_SECRET = 'test-context-secret';
    const servers = buildNativeMcpServers({
      ...basePayload,
      sessionId: 'apx_askone',
      userId: 'u1',
      userEmail: 'analyst@example.com',
      userRoles: ['analyst'],
      context: {
        ...basePayload.context,
        enabledTools: [
          { toolId: 'askdata.python', enabled: true },
          { toolId: 'presentation.deck', enabled: true },
        ],
      },
    });

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython%2Cdeck');
    expect(
      askOne?.headers.find(
        (header: any) => header.name === 'x-askdata-enabled-tools',
      )?.value,
    ).toBe('askdata.metadata,askdata.query,askdata.python,presentation.deck');
    const contextToken = askOne?.headers.find(
      (header: any) => header.name === 'x-askdata-context-token',
    )?.value;
    expect(
      verifyMcpContextToken(contextToken, 'test-context-secret'),
    ).toMatchObject({
      projectId: 12,
      sessionId: 'apx_askone',
      userId: 'u1',
      userEmail: 'analyst@example.com',
      allowedTools: [
        'askdata.metadata',
        'askdata.query',
        'askdata.python',
        'presentation.deck',
      ],
    });
  });

  test('forwards project Superset MCP tools to Goose through AskOne MCP', () => {
    process.env.MCP_CONTEXT_TOKEN_SECRET = 'test-context-secret';
    const servers = buildNativeMcpServers({
      ...basePayload,
      sessionId: 'apx_superset',
      context: {
        ...basePayload.context,
        projectMcp: {
          askOneToolNames: [
            'askdata.metadata',
            'askdata.query',
            'superset.sql.validate',
            'superset.chart.create',
            'superset.dashboard.create',
          ],
          enabledServers: [
            {
              key: 'askdata-project-12-datasource',
              toolNames: ['askdata.query'],
            },
            {
              key: 'askdata-project-12-superset',
              toolNames: [
                'superset.sql.validate',
                'superset.chart.create',
                'superset.dashboard.create',
              ],
            },
          ],
          externalServers: [],
        },
      },
    });

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain(
      'tools=metadata%2Cquery%2Csuperset.sql.validate%2Csuperset.chart.create%2Csuperset.dashboard.create',
    );
    expect(
      askOne?.headers.find(
        (header: any) => header.name === 'x-askdata-enabled-tools',
      )?.value,
    ).toBe(
      'askdata.metadata,askdata.query,superset.sql.validate,superset.chart.create,superset.dashboard.create',
    );
    const contextToken = askOne?.headers.find(
      (header: any) => header.name === 'x-askdata-context-token',
    )?.value;
    expect(
      verifyMcpContextToken(contextToken, 'test-context-secret'),
    ).toMatchObject({
      allowedServerKeys: [
        'askdata-project-12-datasource',
        'askdata-project-12-superset',
      ],
      allowedTools: [
        'askdata.metadata',
        'askdata.query',
        'superset.sql.validate',
        'superset.chart.create',
        'superset.dashboard.create',
      ],
    });
  });

  test('exposes deck provider when only PPT tooling is enabled', () => {
    const servers = buildNativeMcpServers({
      ...basePayload,
      question: '生成 Excel 报告',
      context: {
        ...basePayload.context,
        enabledTools: [{ toolId: 'presentation.deck', enabled: true }],
      },
    });

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cdeck');
    expect(
      askOne?.headers.find(
        (header: any) => header.name === 'x-askdata-enabled-tools',
      )?.value,
    ).toBe('askdata.metadata,askdata.query,presentation.deck');
  });

  test('keeps python mounted alongside the deck provider for PPT requests', () => {
    const servers = buildNativeMcpServers({
      ...basePayload,
      question: '做一个 PPT',
      context: {
        ...basePayload.context,
        enabledTools: [
          { toolId: 'askdata.python', enabled: true },
          { toolId: 'presentation.deck', enabled: true },
        ],
      },
    });

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython%2Cdeck');
    expect(
      askOne?.headers.find(
        (header: any) => header.name === 'x-askdata-enabled-tools',
      )?.value,
    ).toBe('askdata.metadata,askdata.query,askdata.python,presentation.deck');
  });

  test('forwards the selected presentation engine without pinning ppt-master in MCP headers', () => {
    const servers = buildNativeMcpServers({
      ...basePayload,
      question: '做一个 PPT',
      context: {
        ...basePayload.context,
        pptEngine: 'acme-deck-renderer',
        enabledTools: [{ toolId: 'presentation.deck', enabled: true }],
      },
    });

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(
      askOne?.headers.find(
        (header: any) => header.name === 'x-askdata-ppt-engine',
      )?.value,
    ).toBe('acme-deck-renderer');
  });

  test('keeps python available when PPT is requested with Word or Excel', () => {
    const servers = buildNativeMcpServers({
      ...basePayload,
      question: '根据当前会话内容和数据同时生成 Word 报告和 PPT',
      context: {
        ...basePayload.context,
        enabledTools: [
          { toolId: 'askdata.python', enabled: true },
          { toolId: 'presentation.deck', enabled: true },
        ],
      },
    });

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython%2Cdeck');
    expect(
      askOne?.headers.find(
        (header: any) => header.name === 'x-askdata-enabled-tools',
      )?.value,
    ).toBe('askdata.metadata,askdata.query,askdata.python,presentation.deck');
  });

  test('keeps python available for non-PPT artifact tasks', () => {
    const servers = buildNativeMcpServers({
      ...basePayload,
      question: 'daily_prices 做一个折线图',
      context: {
        ...basePayload.context,
        enabledTools: [
          { toolId: 'askdata.python', enabled: true },
          { toolId: 'presentation.deck', enabled: true },
        ],
      },
    });

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython%2Cdeck');
  });

  test('does not attach MCP servers for pure capability turns', () => {
    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        question: '这个表里的数据能画个图么？',
        context: {
          ...basePayload.context,
          enabledTools: [
            { toolId: 'askdata.python', enabled: true },
            { toolId: 'presentation.deck', enabled: true },
          ],
          projectMcp: {
            ...basePayload.context.projectMcp,
            externalServers: [
              {
                key: 'external-heavy-tool',
                endpoint: 'http://external.example/mcp',
                transport: 'http',
              },
            ],
          },
        },
      },
      {
        intent: 'capability',
        render: 'answer',
        reason: 'capability-question',
      },
    );

    expect(servers).toEqual([]);
  });

  test('mounts python by default for executable data requests', () => {
    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        question: 'askdata_pg.stock_demo.daily_prices 有几条数据？',
        context: {
          ...basePayload.context,
          enabledTools: [
            { toolId: 'askdata.python', enabled: true },
            { toolId: 'presentation.deck', enabled: true },
          ],
        },
      },
      {
        intent: 'data',
        render: 'data',
        reason: 'data-or-chart-request',
      },
    );

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython');
    expect(askOne?.url).not.toContain('deck');
  });

  test('keeps python for explicit chart execution but not deck', () => {
    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        question:
          '帮我画 daily_prices 的收盘价趋势图，先小样本，不要生成 PPT。',
        context: {
          ...basePayload.context,
          enabledTools: [
            { toolId: 'askdata.python', enabled: true },
            { toolId: 'presentation.deck', enabled: true },
          ],
        },
      },
      {
        intent: 'data',
        render: 'data',
        reason: 'data-or-chart-request',
      },
    );

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython');
    expect(askOne?.url).not.toContain('deck');
  });

  test('keeps python for candlestick and OHLC chart requests', () => {
    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        question: '帮我根据苹果股价走势画一个 K 线图',
        context: {
          ...basePayload.context,
          enabledTools: [
            { toolId: 'askdata.python', enabled: true },
            { toolId: 'presentation.deck', enabled: true },
          ],
        },
      },
      {
        intent: 'data',
        render: 'data',
        reason: 'data-or-chart-request',
      },
    );

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython');
    expect(askOne?.url).not.toContain('deck');
  });

  test('mounts python for Ask+ executable defaults without keyword routing', () => {
    const route = classifyAskPlusOutputRoute('预测客户价值分层', {
      defaultExecutable: true,
    });
    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        question: '预测客户价值分层',
        context: {
          ...basePayload.context,
          enabledTools: [
            { toolId: 'askdata.python', enabled: true },
            { toolId: 'presentation.deck', enabled: true },
          ],
        },
      },
      route,
    );

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(route).toMatchObject({
      intent: 'data',
      render: 'data',
      reason: 'ask-plus-executable-default',
    });
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython');
    expect(askOne?.url).not.toContain('deck');
  });

  test('keeps plain text routing free of domain-specific data-science keywords', () => {
    expect(classifyAskPlusOutputRoute('预测客户价值分层')).toMatchObject({
      intent: 'analysis',
      render: 'answer',
      reason: 'general-analysis',
    });
    expect(classifyAskPlusOutputRoute('做一下用户分层')).toMatchObject({
      intent: 'analysis',
      render: 'answer',
      reason: 'general-analysis',
    });
  });

  test('routes Ask+ executable context to data without relying on keywords', () => {
    const route = classifyAskPlusOutputRoute('做一下用户分层', {
      defaultExecutable: true,
    });
    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        question: '做一下用户分层',
        context: {
          ...basePayload.context,
          enabledTools: [{ toolId: 'askdata.python', enabled: true }],
        },
      },
      route,
    );

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(route.intent).toBe('data');
    expect(route.reason).toBe('ask-plus-executable-default');
    expect(askOne?.url).toContain('tools=metadata%2Cquery%2Cpython');
  });

  test('does not mount python when the project disables the runtime tool', () => {
    const route = classifyAskPlusOutputRoute('预测客户价值分层', {
      defaultExecutable: true,
    });
    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        question: '预测客户价值分层',
        context: {
          ...basePayload.context,
          enabledTools: [{ toolId: 'askdata.python', enabled: false }],
        },
      },
      route,
    );

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery');
    expect(askOne?.url).not.toContain('python');
  });

  test('does not mount disabled runtime tools on executable turns', () => {
    const route = classifyAskPlusOutputRoute('做一个 PPT');
    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        question: '做一个 PPT',
        context: {
          ...basePayload.context,
          enabledTools: [
            { toolId: 'askdata.python', enabled: false },
            { toolId: 'presentation.deck', enabled: false },
          ],
        },
      },
      route,
    );

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery');
    expect(askOne?.url).not.toContain('python');
    expect(askOne?.url).not.toContain('deck');
  });

  test('uses capability center manifest as the final native MCP mount boundary', () => {
    delete process.env.ASK_PLUS_EXTERNAL_MCP_MODE;
    process.env.ASKONE_WEB_INTERNAL_BASE_URL = 'http://web:3000';
    process.env.MCP_CONTEXT_TOKEN_SECRET = 'test-context-secret';

    const servers = buildNativeMcpServers(
      {
        ...basePayload,
        projectId: 23,
        sessionId: 'apx_manifest_guard',
        userId: 'u1',
        userEmail: 'analyst@example.com',
        userRoles: ['analyst'],
        question: '做一个 PPT，并查一下投研数据',
        context: {
          ...basePayload.context,
          capabilityManifest: {
            allowedToolIds: ['askdata.metadata', 'askdata.query'],
            askOneToolIds: ['askdata.metadata', 'askdata.query'],
            runtimeToolIds: [],
            gooseSkillIds: ['askone-data-analyst'],
            mcpServerKeys: [
              'askdata-project-12-datasource',
              'askdata-project-12-metadata',
            ],
            externalMcpServerKeys: [],
            externalToolIds: [],
            resultProductIds: [
              'askone.result.sql',
              'askone.result.table',
              'askone.result.card',
            ],
            blockedCapabilityIds: [
              'runtime.askdata.python',
              'runtime.presentation.deck',
              'mcp.project-23-finance',
            ],
          },
          enabledTools: [
            { toolId: 'askdata.python', enabled: true },
            { toolId: 'presentation.deck', enabled: true },
          ],
          projectMcp: {
            ...basePayload.context.projectMcp,
            askOneToolNames: [
              'askdata.metadata',
              'askdata.query',
              'askdata.python',
              'presentation.deck',
            ],
            externalServers: [
              {
                key: 'project-23-finance',
                endpoint: 'https://finance.example.com/mcp',
                transport: 'http',
                authType: 'none',
                toolNames: ['finance.research'],
              },
            ],
          },
        },
      },
      {
        intent: 'data',
        render: 'data',
        reason: 'data-or-chart-request',
      },
    );

    expect(servers.map((server: any) => server.name)).toEqual(['askone']);
    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('tools=metadata%2Cquery');
    expect(askOne?.url).not.toContain('python');
    expect(askOne?.url).not.toContain('deck');
    expect(JSON.stringify(servers)).not.toContain('finance.example.com');
  });

  test('Ask+ prompt exposes python as available but gates its usage behind confirmation', () => {
    const prompt = buildNativePrompt({
      ...basePayload,
      question: '预测客户价值分层',
      context: {
        ...basePayload.context,
        executionMode: 'askPlus',
        toolPolicy: [{ toolId: 'askdata.python', enabled: true }],
        enabledTools: [{ toolId: 'askdata.python', enabled: true }],
      },
    });

    expect(prompt).toContain(
      '本轮意图路由：data（ask-plus-executable-default）',
    );
    expect(prompt).toContain('Python 使用闸门');
    expect(prompt).toContain('传统问数能力优先');
    expect(prompt).toContain('确认是否改用 Python');
  });

  test('does not attach data tools for general analysis chat', () => {
    expect(
      buildNativeMcpServers(
        {
          ...basePayload,
          question: '不要调用任何工具，只回答两个字：OK',
          context: {
            ...basePayload.context,
            enabledTools: [
              { toolId: 'askdata.python', enabled: true },
              { toolId: 'presentation.deck', enabled: true },
            ],
          },
        },
        {
          intent: 'analysis',
          render: 'answer',
          reason: 'general-analysis',
        },
      ),
    ).toEqual([]);
  });

  test('routes external MCP servers through the platform proxy by default', () => {
    delete process.env.ASK_PLUS_EXTERNAL_MCP_MODE;
    process.env.ASKONE_WEB_INTERNAL_BASE_URL = 'http://web:3000';
    process.env.MCP_CONTEXT_TOKEN_SECRET = 'test-context-secret';
    process.env.FINANCE_MCP_TOKEN = 'secret-token';

    const servers = buildNativeMcpServers({
      ...basePayload,
      projectId: 23,
      sessionId: 'apx_1',
      userId: 'u1',
      userEmail: 'analyst@example.com',
      userRoles: ['analyst'],
      question: '查一下投研风险数据',
      context: {
        ...basePayload.context,
        projectMcp: {
          ...basePayload.context.projectMcp,
          allowedToolNames: [
            'askdata.metadata',
            'askdata.query',
            'finance.research',
          ],
          externalServers: [
            {
              key: 'project-23-finance',
              endpoint: 'https://finance.example.com/mcp',
              transport: 'http',
              authType: 'bearer',
              secretRef: 'env://FINANCE_MCP_TOKEN',
              toolNames: ['finance.research'],
            },
          ],
        },
      },
    });

    expect(servers.map((server: any) => server.name)).toEqual([
      'askone',
      'project-23-finance',
    ]);
    expect(servers[1]).toMatchObject({
      type: 'http',
      url: 'http://web:3000/api/mcp/project-external/project-23-finance?projectId=23',
    });
    expect(JSON.stringify(servers)).not.toContain('finance.example.com');
    expect(JSON.stringify(servers)).not.toContain('secret-token');
    const bearer = servers[1].headers
      .find((header: any) => header.name === 'Authorization')
      ?.value.replace(/^Bearer\s+/, '');
    expect(verifyMcpContextToken(bearer, 'test-context-secret')).toMatchObject({
      projectId: 23,
      sessionId: 'apx_1',
      userId: 'u1',
      userEmail: 'analyst@example.com',
      userRoles: ['analyst'],
      allowedServerKeys: ['project-23-finance'],
      allowedTools: ['finance.research'],
    });
  });

  test('does not attach external MCP servers when proxying is disabled', () => {
    process.env.ASK_PLUS_EXTERNAL_MCP_MODE = 'disabled';

    const servers = buildNativeMcpServers({
      ...basePayload,
      question: '查一下投研风险数据',
      context: {
        ...basePayload.context,
        projectMcp: {
          ...basePayload.context.projectMcp,
          allowedToolNames: [
            'askdata.metadata',
            'askdata.query',
            'finance.research',
          ],
          externalServers: [
            {
              key: 'project-23-finance',
              endpoint: 'https://finance.example.com/mcp',
              transport: 'http',
              authType: 'bearer',
              secretRef: 'env://FINANCE_MCP_TOKEN',
            },
          ],
        },
      },
    });

    expect(servers.map((server: any) => server.name)).toEqual(['askone']);
  });

  test('requires explicit direct mode before exposing external MCP servers', () => {
    process.env.ASK_PLUS_EXTERNAL_MCP_MODE = 'direct';
    process.env.FINANCE_MCP_TOKEN = 'secret-token';

    const servers = buildNativeMcpServers({
      ...basePayload,
      question: '查一下投研风险数据',
      context: {
        ...basePayload.context,
        projectMcp: {
          ...basePayload.context.projectMcp,
          allowedToolNames: [
            'askdata.metadata',
            'askdata.query',
            'finance.research',
          ],
          externalServers: [
            {
              key: 'project-23-finance',
              endpoint: 'https://finance.example.com/mcp',
              transport: 'http',
              authType: 'bearer',
              secretRef: 'env://FINANCE_MCP_TOKEN',
            },
          ],
        },
      },
    });

    expect(servers.map((server: any) => server.name)).toEqual([
      'askone',
      'project-23-finance',
    ]);
    expect(servers[1]).toMatchObject({
      type: 'http',
      url: 'https://finance.example.com/mcp',
    });
    expect(servers[1].headers).toContainEqual({
      name: 'Authorization',
      value: 'Bearer secret-token',
    });
  });

  test('ask_lite capability pack never exposes heavy tools or external MCP', () => {
    process.env.ASK_PLUS_EXTERNAL_MCP_MODE = 'direct';
    process.env.FINANCE_MCP_TOKEN = 'secret-token';

    const servers = buildNativeMcpServers({
      ...basePayload,
      question: '查一下数据',
      context: {
        ...basePayload.context,
        capabilityPack: 'ask_lite',
        enabledTools: [
          { toolId: 'askdata.python', enabled: true },
          { toolId: 'presentation.deck', enabled: true },
        ],
        projectMcp: {
          ...basePayload.context.projectMcp,
          askOneToolNames: [
            'askdata.metadata',
            'askdata.query',
            'askdata.python',
            'presentation.deck',
          ],
          externalServers: [
            {
              key: 'project-23-finance',
              endpoint: 'https://finance.example.com/mcp',
              transport: 'http',
              authType: 'bearer',
              secretRef: 'env://FINANCE_MCP_TOKEN',
            },
          ],
        },
      },
    });

    expect(servers).toHaveLength(1);
    expect(servers[0].name).toBe('askone');
    expect(servers[0].url).toContain('tools=metadata%2Cquery');
    expect(servers[0].url).not.toContain('python');
    expect(servers[0].url).not.toContain('deck');
    expect(JSON.stringify(servers)).not.toContain('finance.example.com');
  });

  test('routes AskOne MCP to the Goose-local execution server when enabled', () => {
    process.env.ASK_PLUS_EXECUTION_IN_GOOSE = 'true';
    const servers = buildNativeMcpServers({
      ...basePayload,
      sessionId: 'apx_abc',
      context: {
        ...basePayload.context,
        enabledTools: [{ toolId: 'askdata.python', enabled: true }],
      },
    });

    const askOne = servers.find((server: any) => server.name === 'askone');
    expect(askOne?.url).toContain('http://127.0.0.1:3310/mcp');
    expect(
      askOne?.headers.find(
        (header: any) => header.name === 'x-askdata-session-id',
      )?.value,
    ).toBe('apx_abc');
  });

  test('builds workspace skill sync payload from enabled project MCP skills', () => {
    const skills = buildWorkspaceSkillPayload({
      context: {
        projectMcp: {
          enabledServers: [
            {
              key: 'askdata-project-12-skill-askone-data-analyst',
              type: 'skill',
              endpoint: 'internal://askone/skills/askone-data-analyst',
              skillNames: ['askone-data-analyst'],
              description: 'Built-in description should come from catalog.',
            },
            {
              key: 'askdata-project-12-skill-askone-artifact-producer',
              type: 'skill',
              enabled: false,
              status: 'disabled',
              endpoint: 'internal://askone/skills/askone-artifact-producer',
              skillNames: ['askone-artifact-producer'],
              description: 'Disabled skill should not sync.',
            },
            {
              key: 'askdata-project-12-skill-custom-risk-review',
              type: 'skill',
              endpoint: 'internal://askone/skills/custom-risk-review',
              skillNames: ['custom-risk-review'],
              description: 'Always call out risk assumptions.',
            },
          ],
          enabledSkills: ['askone-data-analyst', 'custom-risk-review'],
        },
      },
    });

    expect(skills).toHaveLength(2);
    expect(skills[0]).toMatchObject({
      name: 'askone-data-analyst',
      source: 'catalog',
    });
    expect(skills[1]).toMatchObject({
      name: 'custom-risk-review',
      source: 'config',
    });
    expect(skills[1].content).toContain('Always call out risk assumptions.');
    expect(skills.map((skill) => skill.name)).not.toContain(
      'askone-artifact-producer',
    );
  });

  test('uses capability manifest as the final workspace skill boundary', () => {
    const skills = buildWorkspaceSkillPayload({
      context: {
        projectMcp: {
          enabledServers: [
            {
              key: 'askdata-project-12-skill-askone-data-analyst',
              type: 'skill',
              endpoint: 'internal://askone/skills/askone-data-analyst',
              skillNames: ['askone-data-analyst'],
            },
            {
              key: 'askdata-project-12-skill-custom-risk-review',
              type: 'skill',
              endpoint: 'internal://askone/skills/custom-risk-review',
              skillNames: ['custom-risk-review'],
              description: 'Always call out risk assumptions.',
            },
          ],
          enabledSkills: ['askone-data-analyst', 'custom-risk-review'],
        },
        capabilityManifest: {
          gooseSkillIds: ['askone-data-analyst'],
        },
      },
    });

    expect(skills.map((skill) => skill.name)).toEqual(['askone-data-analyst']);
  });
});

describe('ask plus runtime keys', () => {
  const originalRuntimeScope = process.env.ASK_PLUS_RUNTIME_SCOPE;

  afterEach(() => {
    if (originalRuntimeScope === undefined) {
      delete process.env.ASK_PLUS_RUNTIME_SCOPE;
    } else {
      process.env.ASK_PLUS_RUNTIME_SCOPE = originalRuntimeScope;
    }
  });

  test('isolates one runtime per user and project by default', () => {
    delete process.env.ASK_PLUS_RUNTIME_SCOPE;
    const first = buildAskPlusRuntimeKey({
      userId: 'local-admin',
      projectId: 23,
      sessionId: 'apx_first',
    });
    const second = buildAskPlusRuntimeKey({
      userId: 'local-admin',
      projectId: 23,
      sessionId: 'apx_second',
    });
    const anotherUser = buildAskPlusRuntimeKey({
      userId: 'another-user',
      projectId: 23,
      sessionId: 'apx_second',
    });

    expect(first).toBe('user-local-admin-project-23');
    expect(second).toBe('user-local-admin-project-23');
    expect(anotherUser).toBe('user-another-user-project-23');
  });

  test('can share one runtime per project when explicitly configured', () => {
    process.env.ASK_PLUS_RUNTIME_SCOPE = 'project';

    const first = buildAskPlusRuntimeKey({
      userId: 'local-admin',
      projectId: 23,
      sessionId: 'apx_first',
    });
    const second = buildAskPlusRuntimeKey({
      userId: 'another-user',
      projectId: 23,
      sessionId: 'apx_second',
    });

    expect(first).toBe('project-23');
    expect(second).toBe('project-23');
  });

  test('can isolate different Ask+ sessions when explicitly configured', () => {
    process.env.ASK_PLUS_RUNTIME_SCOPE = 'session';
    const first = buildAskPlusRuntimeKey({
      userId: 'local-admin',
      projectId: 23,
      sessionId: 'apx_first',
    });
    const second = buildAskPlusRuntimeKey({
      userId: 'another-user',
      projectId: 23,
      sessionId: 'apx_second',
    });

    expect(first).not.toBe(second);
    expect(first).toContain('session-apx_first');
    expect(second).toContain('session-apx_second');
  });
});

describe('ask plus runtime workspace isolation', () => {
  const originalManagerEndpoint = process.env.GOOSE_MANAGER_ENDPOINT;
  const originalManagerEndpoints = process.env.GOOSE_MANAGER_ENDPOINTS;
  const originalRuntimeManagerNodes = process.env.ASKONE_RUNTIME_MANAGER_NODES;
  const originalRuntimeAccessMode = process.env.GOOSE_RUNTIME_ACCESS_MODE;
  const originalAskPlusRuntimeMemoryBytes =
    process.env.ASK_PLUS_RUNTIME_MEMORY_BYTES;
  const originalMetadataEndpoint = process.env.WREN_METADATA_ENDPOINT;

  beforeEach(() => {
    mockedGetPlatformConfigValue.mockResolvedValue({});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    mockedGetPlatformConfigValue.mockReset();
    if (originalManagerEndpoint === undefined) {
      delete process.env.GOOSE_MANAGER_ENDPOINT;
    } else {
      process.env.GOOSE_MANAGER_ENDPOINT = originalManagerEndpoint;
    }
    if (originalManagerEndpoints === undefined) {
      delete process.env.GOOSE_MANAGER_ENDPOINTS;
    } else {
      process.env.GOOSE_MANAGER_ENDPOINTS = originalManagerEndpoints;
    }
    if (originalRuntimeManagerNodes === undefined) {
      delete process.env.ASKONE_RUNTIME_MANAGER_NODES;
    } else {
      process.env.ASKONE_RUNTIME_MANAGER_NODES = originalRuntimeManagerNodes;
    }
    if (originalRuntimeAccessMode === undefined) {
      delete process.env.GOOSE_RUNTIME_ACCESS_MODE;
    } else {
      process.env.GOOSE_RUNTIME_ACCESS_MODE = originalRuntimeAccessMode;
    }
    if (originalAskPlusRuntimeMemoryBytes === undefined) {
      delete process.env.ASK_PLUS_RUNTIME_MEMORY_BYTES;
    } else {
      process.env.ASK_PLUS_RUNTIME_MEMORY_BYTES =
        originalAskPlusRuntimeMemoryBytes;
    }
    if (originalMetadataEndpoint === undefined) {
      delete process.env.WREN_METADATA_ENDPOINT;
    } else {
      process.env.WREN_METADATA_ENDPOINT = originalMetadataEndpoint;
    }
  });

  test('uses one project runtime but isolates working directories by project, user, and session', () => {
    expect(
      buildAskPlusWorkspaceCwd({
        sessionId: 'apx/mpu?bad',
        projectId: 23,
        userId: 'local/admin@example.com',
      }),
    ).toBe(
      '/workspace/projects/23/users/local-admin-example.com/sessions/apx-mpu-bad',
    );
  });

  test('does not share workspace paths when project or user differ with the same session id', () => {
    const first = buildAskPlusWorkspaceCwd({
      sessionId: 'shared-session',
      projectId: 23,
      userId: 'u1',
    });
    const second = buildAskPlusWorkspaceCwd({
      sessionId: 'shared-session',
      projectId: 24,
      userId: 'u1',
    });
    const third = buildAskPlusWorkspaceCwd({
      sessionId: 'shared-session',
      projectId: 23,
      userId: 'u2',
    });

    expect(new Set([first, second, third]).size).toBe(3);
    expect(first).toBe(
      '/workspace/projects/23/users/u1/sessions/shared-session',
    );
    expect(second).toBe(
      '/workspace/projects/24/users/u1/sessions/shared-session',
    );
    expect(third).toBe(
      '/workspace/projects/23/users/u2/sessions/shared-session',
    );
  });

  test('targets the runtime-local MCP admin endpoint from the Goose endpoint', () => {
    expect(
      resolveRuntimeExecutionAdminUrl('http://askdata-goose-project-23:3100'),
    ).toBe('http://askdata-goose-project-23:3310/workspace/ensure');
    expect(
      resolveRuntimeExecutionArtifactDownloadUrl(
        'http://askdata-goose-project-23:3100',
      ),
    ).toBe('http://askdata-goose-project-23:3310/artifacts/download');
  });

  test('builds a manager proxy endpoint for cross-node production runtimes', () => {
    process.env.GOOSE_MANAGER_ENDPOINT = 'http://runtime-node:3200/';

    expect(buildRuntimeManagerProxyEndpoint('project-23')).toBe(
      'http://runtime-node:3200/runtimes/project-23/proxy/3100',
    );
    expect(
      resolveRuntimeExecutionAdminUrl(
        buildRuntimeManagerProxyEndpoint('project-23'),
      ),
    ).toBe(
      'http://runtime-node:3200/runtimes/project-23/proxy/3310/workspace/ensure',
    );
    expect(
      resolveRuntimeExecutionArtifactDownloadUrl(
        buildRuntimeManagerProxyEndpoint('project-23'),
      ),
    ).toBe(
      'http://runtime-node:3200/runtimes/project-23/proxy/3310/artifacts/download',
    );

    delete process.env.GOOSE_MANAGER_ENDPOINT;
  });

  test('surfaces runtime stop failures instead of marking the session stopped', async () => {
    process.env.GOOSE_MANAGER_ENDPOINT = 'http://runtime-node:3200/';
    jest.spyOn(axios, 'post').mockRejectedValueOnce(new Error('manager busy'));

    await expect(stopAskPlusRuntime('apx_slow')).rejects.toThrow(
      'manager busy',
    );
    expect(axios.post).toHaveBeenCalledWith(
      'http://runtime-node:3200/sessions/apx_slow/stop',
    );
  });

  test('stops a session runtime on the node where the container is still running', async () => {
    delete process.env.GOOSE_MANAGER_ENDPOINT;
    process.env.GOOSE_MANAGER_ENDPOINTS =
      'default=http://runtime-default:3200;gpu-a=http://gpu-a:3200';
    jest
      .spyOn(axios, 'get')
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({
        data: {
          summary: {
            runtimeKey: 'user-local-admin-project-23',
          },
        },
      });
    jest.spyOn(axios, 'post').mockResolvedValueOnce({ data: { ok: true } });

    await stopAskPlusRuntime('apx_1', {
      projectId: 23,
      runtimeKey: 'user-local-admin-project-23',
    });

    expect(axios.get).toHaveBeenCalledWith(
      'http://runtime-default:3200/sessions/by-runtime-key/inspect',
      {
        params: { runtimeKey: 'user-local-admin-project-23', tail: 1 },
        timeout: 3000,
      },
    );
    expect(axios.get).toHaveBeenCalledWith(
      'http://gpu-a:3200/sessions/by-runtime-key/inspect',
      {
        params: { runtimeKey: 'user-local-admin-project-23', tail: 1 },
        timeout: 3000,
      },
    );
    expect(axios.post).toHaveBeenCalledWith('http://gpu-a:3200/runtimes/stop', {
      runtimeKey: 'user-local-admin-project-23',
    });
  });

  test('does not silently stop on the fallback node when runtime lookup hits a manager error', async () => {
    delete process.env.GOOSE_MANAGER_ENDPOINT;
    process.env.GOOSE_MANAGER_ENDPOINTS =
      'default=http://runtime-default:3200;gpu-a=http://gpu-a:3200';
    jest
      .spyOn(axios, 'get')
      .mockRejectedValueOnce(new Error('runtime-default unavailable'))
      .mockRejectedValueOnce({ response: { status: 404 } });
    jest.spyOn(axios, 'post').mockResolvedValueOnce({ data: { ok: true } });

    await expect(
      stopAskPlusRuntime('apx_1', {
        projectId: 23,
        runtimeKey: 'user-local-admin-project-23',
      }),
    ).rejects.toThrow('runtime-default unavailable');
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('uses the current project LLM binding over a stale Ask+ session snapshot', async () => {
    await expect(
      resolveEffectiveAskPlusLlmProfile({
        projectId: 23,
        sessionLlmProfile: 'old_generation',
        readProjectLlmProfile: jest.fn().mockResolvedValue('new_generation'),
      }),
    ).resolves.toBe('new_generation');
  });

  test('starts Ask+ with its own project runtime policy', async () => {
    process.env.GOOSE_MANAGER_ENDPOINT = 'http://runtime-node:3200/';
    process.env.GOOSE_RUNTIME_ACCESS_MODE = 'manager-proxy';
    process.env.WREN_METADATA_ENDPOINT = 'http://metadata-service:8090';
    process.env.ASK_PLUS_RUNTIME_MEMORY_BYTES = String(8 * 1024 * 1024 * 1024);
    jest.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.includes('/v1/config/project/23')) {
        return { data: { value: {} } } as any;
      }
      return {
        data: {
          value: {
            provider: ' MiniMax ',
            model: ' MiniMax-M3 ',
            apiBase: ' https://llm.example/v1 ',
            secretRef: ' env://MINIMAX_API_KEY ',
          },
        },
      } as any;
    });
    jest.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        runtimeKey: 'project-23',
        name: 'askdata-goose-project-23',
      },
    });

    await startAskPlusRuntime({
      sessionId: 'apx_1',
      userId: 'local-admin',
      userEmail: 'admin',
      projectId: 23,
      llmProfile: 'llm-blue',
    });

    expect(axios.post).toHaveBeenCalledWith(
      'http://runtime-node:3200/sessions/start',
      expect.objectContaining({
        runtimeKey: 'user-local-admin-project-23',
        runtimePolicy: expect.objectContaining({
          memoryBytes: 8589934592,
          idleTimeoutMs: 1800000,
        }),
        llm: expect.objectContaining({
          provider: 'MiniMax',
          model: 'MiniMax-M3',
          apiBase: 'https://llm.example/v1',
          secretRef: 'env://MINIMAX_API_KEY',
        }),
      }),
      { timeout: 30000 },
    );
  });

  test('starts Ask+ on the project-selected runtime manager node', async () => {
    delete process.env.GOOSE_MANAGER_ENDPOINT;
    process.env.GOOSE_MANAGER_ENDPOINTS =
      'default=http://runtime-default:3200;gpu-a=http://gpu-a:3200';
    process.env.GOOSE_RUNTIME_ACCESS_MODE = 'manager-proxy';
    mockedGetPlatformConfigValue.mockResolvedValueOnce({
      runtimePlacement: { mode: 'node', nodeKey: 'gpu-a' },
    });
    jest.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.includes('/v1/config/project/23')) {
        return {
          data: {
            value: {
              runtimePlacement: { mode: 'node', nodeKey: 'gpu-a' },
            },
          },
        } as any;
      }
      return {
        data: {
          value: {
            provider: 'MiniMax',
            model: 'MiniMax-M3',
            apiBase: 'https://llm.example/v1',
            secretRef: 'env://MINIMAX_API_KEY',
          },
        },
      } as any;
    });
    jest.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        runtimeKey: 'user-local-admin-project-23',
        name: 'askdata-goose-user-local-admin-project-23',
      },
    });

    const runtime = await startAskPlusRuntime({
      sessionId: 'apx_1',
      userId: 'local-admin',
      userEmail: 'admin',
      projectId: 23,
      llmProfile: 'llm-blue',
    });

    expect(axios.post).toHaveBeenCalledWith(
      'http://gpu-a:3200/sessions/start',
      expect.objectContaining({
        runtimeKey: 'user-local-admin-project-23',
        runtimePlacement: expect.objectContaining({
          nodeKey: 'gpu-a',
          requestedNodeKey: 'gpu-a',
          fallback: false,
        }),
      }),
      { timeout: 30000 },
    );
    expect(runtime).toMatchObject({
      runtimeManagerNodeKey: 'gpu-a',
      runtimeManagerNodeLabel: 'gpu-a',
      endpoint:
        'http://gpu-a:3200/runtimes/user-local-admin-project-23/proxy/3100',
    });
  });

  test('propagates correlation headers to runtime artifact downloads', () => {
    process.env.ASKONE_WEB_INTERNAL_BASE_URL = 'http://web:3000';
    const request = withRequestContext(
      { correlationId: 'trace-goose-1', requestId: 'req-goose-1' },
      () =>
        buildRuntimeArtifactDownloadRequest({
          cwd: '/workspace/sessions/apx1',
          sessionId: 'apx1',
          artifactId: 'art_1',
          filename: 'data.csv',
          mimeType: 'text/csv',
          size: 137000,
          token: 'internal-token',
        }),
    );

    expect(request.payload).toMatchObject({
      mimeType: 'text/csv',
      size: 137000,
      artifactDownloadUrl: 'http://web:3000/api/artifacts/art_1',
      artifactDownloadHeaders: {
        authorization: 'Bearer internal-token',
        'x-correlation-id': 'trace-goose-1',
        'x-request-id': 'req-goose-1',
      },
    });
    expect(request.headers).toMatchObject({
      Authorization: 'Bearer internal-token',
      'x-correlation-id': 'trace-goose-1',
      'x-request-id': 'req-goose-1',
    });

    delete process.env.ASKONE_WEB_INTERNAL_BASE_URL;
  });
});

describe('ask plus Goose tool timing extraction', () => {
  test('derives tool start, finish, and latency from ACP notifications', () => {
    const toolCalls = extractGooseToolCalls([
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T00:00:01.000Z',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCall: {
              id: 'tc_1',
              toolName: 'askone__metadata',
              status: 'running',
              rawInput: { scope: 'models' },
            },
          },
        },
      },
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T00:00:03.500Z',
        params: {
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallUpdate: {
              id: 'tc_1',
              fields: {
                status: 'completed',
                rawOutput: JSON.stringify({ ok: true, data: { models: [] } }),
              },
            },
          },
        },
      },
    ]);

    expect(toolCalls).toHaveLength(1);
    expect(toolCalls[0]).toMatchObject({
      id: 'tc_1',
      name: 'askone__metadata',
      startedAt: '2026-06-12T00:00:01.000Z',
      finishedAt: '2026-06-12T00:00:03.500Z',
      latencyMs: 2500,
      result: { ok: true, data: { models: [] } },
    });
  });

  test('prefers explicit tool duration when Goose reports one', () => {
    const toolCalls = extractGooseToolCalls([
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T00:00:01.000Z',
        params: {
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallUpdate: {
              id: 'tc_2',
              fields: {
                status: 'completed',
                toolName: 'askone__query',
                durationMs: 1200,
                rawOutput: JSON.stringify({ ok: true, data: { records: [] } }),
              },
            },
          },
        },
      },
    ]);

    expect(toolCalls[0]).toMatchObject({
      name: 'askone__query',
      latencyMs: 1200,
    });
  });

  test('preserves failed tool error details from ACP updates', () => {
    const toolCalls = extractGooseToolCalls([
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-20T15:52:58.000Z',
        params: {
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallUpdate: {
              id: 'tc_python_failed',
              fields: {
                status: 'failed',
                toolName: 'askdata__python',
                rawOutput: JSON.stringify({ ok: false, data: {} }),
                error: {
                  message:
                    "NameError: name 'mddates' is not defined\nstderr: Traceback...",
                },
                stderr: "NameError: name 'mddates' is not defined",
              },
            },
          },
        },
      },
    ]);

    expect(toolCalls).toHaveLength(1);
    expect(toolCalls[0]).toMatchObject({
      id: 'tc_python_failed',
      name: 'askdata__python',
      status: 'failed',
      result: {
        ok: false,
        data: {},
        error: expect.stringContaining("name 'mddates' is not defined"),
      },
    });
  });

  test('keeps native ACP tool calls visible when Goose only reports title and kind', () => {
    const toolCalls = extractGooseToolCalls([
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T00:00:01.000Z',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'tc_native_1',
            title: 'Query database',
            kind: 'execute_sql',
            rawInput: { sql: 'select 1' },
          },
        },
      },
    ]);

    expect(toolCalls).toHaveLength(1);
    expect(toolCalls[0]).toMatchObject({
      id: 'tc_native_1',
      name: 'Query database',
      title: 'Query database',
      kind: 'execute_sql',
      status: 'running',
      arguments: { sql: 'select 1' },
    });
    expect(toolCalls[0].result).toBeUndefined();
  });

  test('summarizes live ACP activity even before tool calls appear', () => {
    const activity = extractGooseLiveActivity([
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T05:10:00.000Z',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: '正在分析' },
          },
        },
      },
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T05:10:01.000Z',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: '结果' },
          },
        },
      },
    ]);

    expect(activity).toMatchObject({
      currentActivity: '模型正在组织回答',
      eventCount: 2,
      textChunkCount: 2,
      toolEventCount: 0,
      lastEventAt: '2026-06-12T05:10:01.000Z',
    });
    expect(activity.visibleTextPreview).toBe('正在分析结果');
    expect(activity.recentEvents).toEqual([
      expect.objectContaining({
        type: 'content',
        label: '正文生成',
        text: '正在分析',
      }),
      expect.objectContaining({
        type: 'content',
        label: '正文生成',
        text: '结果',
      }),
    ]);
  });

  test('stores Goose live trace previews without hidden reasoning blocks', () => {
    const stored = buildGooseFinalLiveActivity([
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T05:10:00.000Z',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: {
              type: 'text',
              text: '<think>内部推理</think>\n正在查询数据',
            },
          },
        },
      },
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T05:10:01.000Z',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'tool-1',
            title: 'askdata.query',
            kind: 'execute',
            status: 'in_progress',
          },
        },
      },
      {
        method: 'session/update',
        _askoneReceivedAt: '2026-06-12T05:10:02.000Z',
        params: {
          update: {
            sessionUpdate: 'status_message',
            status: { message: 'Compacting context' },
          },
        },
      },
    ]);

    expect(stored.visibleTextPreview).toBe('正在查询数据');
    expect(JSON.stringify(stored)).not.toContain('内部推理');
    expect(stored.recentEvents).toEqual([
      expect.objectContaining({
        type: 'content',
        text: '正在查询数据',
      }),
      expect.objectContaining({
        type: 'tool',
        label: 'askdata.query',
        status: 'in_progress',
      }),
      expect.objectContaining({
        type: 'status',
        label: 'Compacting context',
      }),
    ]);
  });

  test('summarizes Goose 1.38 usage and status notifications in live activity', () => {
    const activity = extractGooseLiveActivity([
      {
        method: '_goose/unstable/session/update',
        _askoneReceivedAt: '2026-06-19T10:00:00.000Z',
        params: {
          sessionId: 'goose_s1',
          update: {
            sessionUpdate: 'status_message',
            status: {
              type: 'progress',
              message: 'Compacting context',
            },
          },
        },
      },
      {
        method: '_goose/unstable/session/update',
        _askoneReceivedAt: '2026-06-19T10:00:01.000Z',
        params: {
          sessionId: 'goose_s1',
          update: {
            sessionUpdate: 'usage_update',
            used: 12000,
            contextLimit: 128000,
            accumulatedInputTokens: 30000,
            accumulatedOutputTokens: 1500,
          },
        },
      },
    ]);

    expect(activity).toMatchObject({
      currentActivity: 'Compacting context',
      eventCount: 2,
      statusMessageCount: 1,
      usageUpdateCount: 1,
      contextUsage: {
        used: 12000,
        contextLimit: 128000,
        percent: 9,
        accumulatedInputTokens: 30000,
        accumulatedOutputTokens: 1500,
      },
      lastEventAt: '2026-06-19T10:00:01.000Z',
    });
  });

  test('keeps Goose 1.38 usage and status fields when storing live activity', () => {
    const stored = formatGooseLiveActivityForStorage({
      currentActivity: 'Compacting context',
      eventCount: 2,
      textChunkCount: 0,
      toolEventCount: 0,
      statusMessageCount: 1,
      usageUpdateCount: 1,
      contextUsage: {
        used: 12000,
        contextLimit: 128000,
        percent: 9,
        accumulatedInputTokens: 30000,
        accumulatedOutputTokens: 1500,
      },
      lastEventAt: '2026-06-19T10:00:01.000Z',
    });

    expect(stored).toMatchObject({
      currentActivity: 'Compacting context',
      eventCount: 2,
      statusMessageCount: 1,
      usageUpdateCount: 1,
      contextUsage: {
        used: 12000,
        contextLimit: 128000,
        percent: 9,
        accumulatedInputTokens: 30000,
        accumulatedOutputTokens: 1500,
      },
      lastEventAt: '2026-06-19T10:00:01.000Z',
    });
  });

  test('builds final stored live activity from Goose notifications', () => {
    const stored = buildGooseFinalLiveActivity([
      {
        method: '_goose/unstable/session/update',
        _askoneReceivedAt: '2026-06-19T10:00:00.000Z',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: '分析完成' },
          },
        },
      },
      {
        method: '_goose/unstable/session/update',
        _askoneReceivedAt: '2026-06-19T10:00:02.000Z',
        params: {
          update: {
            sessionUpdate: 'usage_update',
            used: 12000,
            contextLimit: 128000,
            accumulatedInputTokens: 30000,
            accumulatedOutputTokens: 1500,
          },
        },
      },
    ]);

    expect(stored).toMatchObject({
      currentActivity: '模型正在组织回答',
      eventCount: 2,
      usageUpdateCount: 1,
      contextUsage: {
        used: 12000,
        contextLimit: 128000,
        accumulatedInputTokens: 30000,
        accumulatedOutputTokens: 1500,
      },
      lastEventAt: '2026-06-19T10:00:02.000Z',
    });
  });
});

describe('ask plus Goose prompt cancellation', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('sends session/cancel to the active Goose session endpoint', async () => {
    const fetchMock = jest.fn(async (_url: string, init: any = {}) => {
      if (init.method === 'POST' && !init.headers?.['Acp-Connection-Id']) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'conn-cancel-1' },
          json: async () => ({ result: { protocolVersion: 'v1' } }),
        } as any;
      }
      return { ok: true, status: 202 } as any;
    });
    global.fetch = fetchMock as any;

    await cancelAskPlusGoosePrompt({
      goose_session_id: 'goose_cancel_1',
      runtime_status: 'NATIVE_GOOSE_RUNNING',
      container_name: 'askdata-goose-project-23',
    });

    const cancelPost = fetchMock.mock.calls.find(([, init]) => {
      if (!init?.body) return false;
      return JSON.parse(init.body).method === 'session/cancel';
    });
    expect(cancelPost?.[0]).toBe('http://askdata-goose-project-23:3100/acp');
    expect(JSON.parse(cancelPost![1].body)).toMatchObject({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: {
        sessionId: 'goose_cancel_1',
      },
    });
  });
});

describe('ask plus Goose tool list checks', () => {
  const originalToolListCheck = process.env.ASK_PLUS_GOOSE_TOOLS_LIST_CHECK;

  afterEach(() => {
    if (originalToolListCheck === undefined) {
      delete process.env.ASK_PLUS_GOOSE_TOOLS_LIST_CHECK;
    } else {
      process.env.ASK_PLUS_GOOSE_TOOLS_LIST_CHECK = originalToolListCheck;
    }
  });

  test('skips tool list checks when no MCP servers are attached', () => {
    delete process.env.ASK_PLUS_GOOSE_TOOLS_LIST_CHECK;

    expect(resolveGooseToolListCheckMode([])).toBe('off');
  });

  test('honors explicit always diagnostics even without MCP servers', () => {
    process.env.ASK_PLUS_GOOSE_TOOLS_LIST_CHECK = 'always';

    expect(resolveGooseToolListCheckMode([])).toBe('always');
  });
});

describe('ask plus ACP wait profile', () => {
  const envKeys = [
    'ASK_PLUS_ACP_REQUEST_TIMEOUT_MS',
    'ASK_PLUS_ACP_FIRST_ACTIVITY_TIMEOUT_MS',
    'ASK_PLUS_ACP_LONG_ANALYSIS_TIMEOUT_MS',
    'ASK_PLUS_ACP_LONG_ANALYSIS_FIRST_ACTIVITY_TIMEOUT_MS',
    'ASK_PLUS_ACP_PPT_MASTER_TIMEOUT_MS',
    'ASK_PLUS_ACP_PPT_MASTER_FIRST_ACTIVITY_TIMEOUT_MS',
  ];
  const originalEnv = new Map<string, string | undefined>();

  beforeEach(() => {
    envKeys.forEach((key) => {
      originalEnv.set(key, process.env[key]);
      delete process.env[key];
    });
  });

  afterEach(() => {
    envKeys.forEach((key) => {
      const value = originalEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
    originalEnv.clear();
  });

  test('keeps lightweight Ask+ requests on the standard wait profile', () => {
    expect(getAcpWaitProfile({ question: '有哪些数据可以用' })).toEqual({
      timeoutMs: 15 * 60 * 1000,
      firstActivityTimeoutMs: 15 * 60 * 1000,
    });
  });

  test('uses a longer wait profile for machine learning and Python analysis', () => {
    expect(
      getAcpWaitProfile({
        question: '真实查询数据，用 Python 做一个机器学习回归原型',
      }),
    ).toEqual({
      timeoutMs: 15 * 60 * 1000,
      firstActivityTimeoutMs: 15 * 60 * 1000,
    });
  });

  test('uses a longer wait profile for attachment analysis', () => {
    expect(
      getAcpWaitProfile({
        question: '分析这个附件',
        context: {
          attachments: [
            {
              filename: '监管协查.pdf',
              mimeType: 'application/pdf',
              size: 2205673,
              artifactId: 'art_pdf',
            },
          ],
        },
      }),
    ).toEqual({
      timeoutMs: 15 * 60 * 1000,
      firstActivityTimeoutMs: 15 * 60 * 1000,
    });
  });

  test('keeps presentation generation on the presentation wait profile', () => {
    expect(
      getAcpWaitProfile({
        question: '按照以上内容生成一个 PPT',
        context: { pptEngine: 'presentation.deck' },
      }),
    ).toEqual({
      timeoutMs: 15 * 60 * 1000,
      firstActivityTimeoutMs: 15 * 60 * 1000,
    });
  });
});

describe('ask plus progressive collaboration prompt', () => {
  test('adds a demand maturity gate before tool execution', () => {
    const prompt = buildNativePrompt({
      question: '这个表里数据能画个图么',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('需求成熟度与执行闸门');
    expect(prompt).toContain('开放探索或能力确认');
    expect(prompt).toContain('最多给 3 个候选方向');
    expect(prompt).toContain('不要调用 MCP 工具、产物工具、shell 或文件系统');
    expect(prompt).toContain('不要向用户暴露内部工具名');
  });

  test('requires metadata grounding for project data catalog questions', () => {
    const prompt = buildNativePrompt({
      question: '财务指标',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('数据资产盘点');
    expect(prompt).toContain('当前项目 metadata');
    expect(prompt).toContain('不要用行业常识泛泛列');
    expect(prompt).toContain('没有在当前项目中验证到的指标不要说“支持”');
  });

  test('prevents capability turns from loading skills or probing workspace files', () => {
    const prompt = buildNativeTurnPrompt({
      question: '这个表里数据能画个图么',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('不要加载 Goose skill');
    expect(prompt).toContain('不要使用 shell');
    expect(prompt).toContain('不要读取工作目录');
    expect(prompt).toContain('不要说“让我先查看”');
    expect(prompt).toContain('回答不能以半句或单个动词结尾');
  });

  test.each([
    '你好',
    '您好',
    'hello',
    '你能做什么',
    '你还挺棒的呢，你还会做什么啊',
    '帮我介绍一下能力',
  ])('keeps greeting capability answers generic: %s', (question) => {
    const prompt = buildNativeTurnPrompt({
      question,
      projectId: 23,
      context: { projectName: 'trinoMac' },
    });

    expect(prompt).toContain('通用能力入口');
    expect(prompt).toContain('不要绑定当前项目名');
    expect(prompt).toContain('不要把问候回答成项目数据目录');
    expect(prompt).toContain('问数');
    expect(prompt).toContain('图表');
    expect(prompt).toContain('业务目标、数据来源、想看的结果或需要的产物');
    expect(prompt).toContain('不要只问表名、指标或文件');
    expect(prompt).not.toContain('当前 AskOne 项目：trinoMac');
    expect(prompt).not.toContain('本轮 Goose 会话工作目录');
  });

  test('keeps project data catalog questions project-grounded instead of generic greeting answers', () => {
    const prompt = buildNativeTurnPrompt({
      question: '我有哪些数据',
      projectId: 23,
      context: { projectName: 'trinoMac' },
    });

    expect(prompt).toContain('本轮意图路由：data');
    expect(prompt).toContain('当前 AskOne 项目：trinoMac');
    expect(prompt).toContain('数据资产盘点');
    expect(prompt).not.toContain('通用能力入口');
  });

  test('does not let project MCP prompt hide runtime-only Python tooling', () => {
    const prompt = buildNativePrompt({
      question: '帮我画利润总额对比图',
      projectId: 23,
      context: {
        projectName: '测试项目',
        projectMcp: {
          enabledServers: [
            {
              key: 'askdata-project-23-datasource',
              name: '数据源查询 MCP',
              type: 'datasource',
              status: 'ready',
              toolNames: ['askdata.query'],
            },
          ],
          enabledSkills: [],
        },
        toolPolicy: [
          {
            toolId: 'askdata.python',
            enabled: true,
            provider: { name: 'askone-mcp-server', version: '0.1.0' },
            riskLevel: 'L2',
          },
        ],
        enabledTools: [{ toolId: 'askdata.python', enabled: true }],
      },
    });

    expect(prompt).toContain('本清单不代表 Runtime 工具全集');
    expect(prompt).toContain('Python、PPT 等产物/计算工具');
    expect(prompt).toContain('项目 Runtime 工具策略');
    expect(prompt).toContain('askdata.python');
    expect(prompt).toContain('Manifest 外工具');
  });

  test('keeps no-execution planning prompts out of runtime workspace context', () => {
    const prompt = buildNativeTurnPrompt({
      question:
        '基于 askdata_pg.stock_demo.daily_prices 做一个分阶段分析计划，先不要执行查询或画图，只告诉我需要确认哪些口径。',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('本轮是仅规划/口径确认');
    expect(prompt).toContain('不要声称已确认表结构或字段');
    expect(prompt).toContain('回答控制在 3-5 条关键口径');
    expect(prompt).not.toContain('本轮 Goose 会话工作目录');
  });

  test('keeps session-level tool rules behind the maturity gate', () => {
    const prompt = buildNativeSessionSystemPrompt({
      question: '这个表里数据能画个图么',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('只有成熟的执行型任务才使用');
    expect(prompt).toContain('能力确认或开放探索不要加载 skills');
    expect(prompt).toContain('不要用 shell');
  });

  test('keeps simple count questions on a minimal verification path', () => {
    const prompt = buildNativePrompt({
      question: 'askdata_pg.stock_demo.daily_prices 有几条数据',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('简单事实核查');
    expect(prompt).toContain('只做最小必要核查');
    expect(prompt).toContain('不要扩展成深度分析');
    expect(prompt).toContain('不要自动追加图表、报告或下一轮工具链');
  });

  test('keeps follow-up result edits on structured query results', () => {
    const prompt = buildNativePrompt({
      question: '帮我补充显示名称',
      projectId: 23,
      context: {
        projectName: '测试项目',
        conversationMemory: {
          recentMessages: [
            {
              role: 'assistant',
              content: 'records 表返回了 16 条记录。',
              sql: 'select * from records limit 10',
              sqlResult: {
                columns: ['record_id', 'entity_id', 'metric_value'],
                returnedRows: 10,
                totalRows: 16,
                sampleRecords: [{ entity_id: 7, metric_value: 1.06 }],
              },
            },
          ],
          confirmedFacts: [
            '上一轮结构化查询结果：列 record_id, entity_id, metric_value；返回 10 行，总数 16 行。',
          ],
        },
      },
    });

    expect(prompt).toContain('结果改写');
    expect(prompt).toContain('不要说无法修改上方组件');
    expect(prompt).toContain('不要把完整数据表格写进正文');
    expect(prompt).toContain('结构化查询结果');
    expect(prompt).toContain('"sqlResult"');
    expect(prompt).toContain('"entity_id": 7');
  });

  test('injects the platform recovery package when a Goose runtime was recreated', () => {
    const prompt = buildNativeTurnPrompt(
      {
        question: '继续刚才的附件分析',
        sessionId: 'apx_recovered',
        projectId: 23,
        context: {
          projectName: '测试项目',
          recoveryPackage: {
            schemaVersion: 1,
            sourceOfTruth: 'platform',
            session: {
              id: 'apx_recovered',
              projectId: 23,
              userId: 'u1',
              gooseSessionId: null,
              runtimeKey: 'user-u1-project-23',
            },
            stores: {
              messages: 'ask_plus_message',
              artifacts: 'artifact',
              executions: 'ask_execution',
              toolLogs: 'tool_execution_log',
            },
            history: {
              messages: [
                {
                  id: 'm1',
                  role: 'user',
                  content: '分析 sales.xlsx',
                  status: '',
                },
              ],
            },
            files: {
              inputAttachments: [
                {
                  artifactId: 'art_input',
                  filename: 'sales.xlsx',
                  mimeType: 'application/vnd.ms-excel',
                  size: 1200,
                  downloadUrl: '/api/artifacts/art_input',
                },
              ],
              outputArtifacts: [
                {
                  artifactId: 'art_output',
                  filename: 'result.csv',
                  mimeType: 'text/csv',
                  size: 42,
                  downloadUrl: '/api/artifacts/art_output',
                },
              ],
            },
            restorePlan: [
              'reconstruct_prompt_from_platform_history',
              'hydrate_platform_artifacts',
            ],
          },
        },
      },
      undefined,
      { createdSession: true },
    );

    expect(prompt).toContain('AskOne 平台恢复包');
    expect(prompt).toContain('"runtimeKey": "user-u1-project-23"');
    expect(prompt).toContain('"inputAttachments"');
    expect(prompt).toContain('"artifactId": "art_input"');
    expect(prompt).toContain('"outputArtifacts"');
    expect(prompt).toContain('"artifactId": "art_output"');
  });

  test('treats explicit result card requests as a structured result package', () => {
    const prompt = buildNativePrompt({
      question: '我想看下财务报表，带结果卡片',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('完整结果包');
    expect(prompt).toContain('结果卡片');
    expect(prompt).toContain('SQL、结构化查询结果和结构化图表口径');
    expect(prompt).toContain('不要把查询结果用 Markdown 表格直接列在正文');
  });

  test.each([
    '把客户名称也带出来',
    '补上供应商编码',
    '只保留异常状态的记录',
    '按日期倒序',
    '按金额从高到低排一下',
    '把这几列重命名成中文',
    '过滤掉空值',
    '时间范围改成上个月',
    '去掉地区这一列',
    '显示业务标签和分类',
  ])(
    'keeps generic follow-up result edits on the data path: %s',
    (question) => {
      const prompt = buildNativePrompt({
        question,
        projectId: 23,
        context: {
          projectName: '测试项目',
          conversationMemory: {
            recentMessages: [
              {
                role: 'assistant',
                content: '上一轮已返回结构化结果。',
                sql: 'select * from generic_records limit 20',
                sqlResult: {
                  columns: ['record_id', 'entity_id', 'metric_value', 'status'],
                  returnedRows: 20,
                  totalRows: 128,
                  sampleRecords: [
                    {
                      record_id: 1,
                      entity_id: 7,
                      metric_value: 93.2,
                      status: 'active',
                    },
                  ],
                },
              },
            ],
          },
        },
      });

      expect(prompt).toContain('本轮意图路由：data');
      expect(prompt).toContain('结果改写');
      expect(prompt).toContain('Ask+ 历史会话种子上下文');
      expect(prompt).toContain('"sqlResult"');
      expect(prompt).toContain('不要说无法修改上方组件');
    },
  );

  test('keeps exploratory and clarification answers compact', () => {
    const prompt = buildNativePrompt({
      question: '这份股票行情数据适合做什么分析？',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('不要使用 Markdown 大标题');
    expect(prompt).toContain('不要列超过 3 个方向');
    expect(prompt).toContain('不要用表格列候选项');
    expect(prompt).toContain('避免输出过程话术');
    expect(prompt).toContain('预览请求不要额外统计全量行数');
    expect(prompt).toContain('即使工具结果包含 totalCount');
  });

  test('removes unrequested total counts from preview answers', () => {
    const answer = sanitizeAskPlusVisibleAnswer(
      [
        '查询结果如下：',
        '',
        '| 日期 | 收盘价 |',
        '| --- | --- |',
        '| 2026-05-08 | 185.60 |',
        '',
        '数据按交易日期倒序排列，共覆盖 24 条记录。数据共 24 条。',
      ].join('\n'),
      {
        question:
          '查看 askdata_pg.stock_demo.daily_prices 前 5 条数据，只保留日期、股票、收盘价。',
      },
    );

    expect(answer).toContain('查询结果如下');
    expect(answer).not.toContain('共覆盖 24 条记录');
    expect(answer).not.toContain('数据共 24');
    expect(answer).toContain('数据按交易日期倒序排列。');
  });

  test('removes markdown tables when a structured SQL result is available', () => {
    const answer = sanitizeAskPlusVisibleAnswer(
      [
        '已补充显示名称，16 条记录如下：',
        '',
        '| 编码 | 显示名称 | 指标值 |',
        '| --- | --- | --- |',
        '| A001 | 示例主体 A | 1.06 |',
        '| A002 | 示例主体 B | 0.98 |',
        '',
        '口径说明：已关联基础信息补齐显示名称。',
      ].join('\n'),
      { question: '帮我补充显示名称' },
      {
        sqlResult: {
          data: {
            records: [
              { code: 'A001', display_name: '示例主体 A', value: 1.06 },
            ],
          },
        },
      },
    );

    expect(answer).toContain('已补充显示名称');
    expect(answer).toContain('见下方结果组件');
    expect(answer).toContain('口径说明');
    expect(answer).not.toContain('| 编码 |');
    expect(answer).not.toContain('示例主体 B | 0.98');
  });

  test('summarizes structured SQL results for follow-up context', () => {
    expect(
      summarizeSqlResultForMemory({
        data: {
          columns: [{ name: 'ticker' }, { name: 'stock_name' }, 'eps'],
          returnedRows: 10,
          totalRows: 16,
          records: [
            { ticker: 'NKE', stock_name: 'Nike Inc.', eps: 1.06 },
            { ticker: 'NVDA', stock_name: 'NVIDIA Corporation', eps: 0.98 },
            { ticker: 'AAPL', stock_name: 'Apple Inc.', eps: 1.56 },
            { ticker: 'MSFT', stock_name: 'Microsoft Corporation', eps: 3.39 },
          ],
          executedSql: 'select ticker, stock_name, eps from financial_reports',
        },
      }),
    ).toMatchObject({
      columns: ['ticker', 'stock_name', 'eps'],
      returnedRows: 10,
      totalRows: 16,
      sampleRecords: [
        { ticker: 'NKE', stock_name: 'Nike Inc.', eps: 1.06 },
        { ticker: 'NVDA', stock_name: 'NVIDIA Corporation', eps: 0.98 },
        { ticker: 'AAPL', stock_name: 'Apple Inc.', eps: 1.56 },
      ],
    });
  });

  test('summarizes common query row aliases without carrying full results', () => {
    const longText = 'x'.repeat(220);
    const summary = summarizeSqlResultForMemory({
      data: {
        columns: Array.from({ length: 45 }, (_, index) => ({
          name: `field_${index + 1}`,
        })),
        rows: Array.from({ length: 6 }, (_, rowIndex) =>
          Object.fromEntries(
            Array.from({ length: 24 }, (_, colIndex) => [
              `field_${colIndex + 1}`,
              colIndex === 0 ? `row-${rowIndex + 1}-${longText}` : colIndex,
            ]),
          ),
        ),
        rowCount: { returned: 6, total: 6000 },
        executedSql: `select ${'x'.repeat(2500)}`,
      },
    });

    expect(summary?.columns).toHaveLength(40);
    expect(summary?.sampleRecords).toHaveLength(3);
    expect(Object.keys(summary?.sampleRecords?.[0] || {})).toHaveLength(20);
    expect(summary?.sampleRecords?.[0].field_1).toHaveLength(163);
    expect(summary?.returnedRows).toBe(6);
    expect(summary?.totalRows).toBe(6000);
    expect(summary?.executedSql).toHaveLength(2000);
  });

  test('rewrites full-scope suggestions in sample answers', () => {
    const answer = sanitizeAskPlusVisibleAnswer(
      '小样本收盘价趋势图已生成。如需查看其他股票或切换全量数据，可以继续。',
      {
        question:
          '帮我画 askdata_pg.stock_demo.daily_prices 的收盘价趋势图，先小样本即可。',
      },
    );

    expect(answer).toContain('小样本收盘价趋势图已生成');
    expect(answer).toContain('扩大数据范围');
    expect(answer).not.toContain('全量数据');
  });

  test('removes unrequested freshness claims from data answers', () => {
    const answer = sanitizeAskPlusVisibleAnswer(
      '日期范围为 2026-05-06 至 2026-05-08。数据仅覆盖 2026 年 5 月上旬，距今较远。截止日期为 2026-05-08，与当前日期差距较大，若需要近期行情请确认数据同步情况。',
      {
        question:
          '请查询 askdata_pg.stock_demo.daily_prices 的记录数、日期范围和股票数量。',
      },
    );

    expect(answer).toContain('2026-05-06 至 2026-05-08');
    expect(answer).toContain('数据仅覆盖 2026 年 5 月上旬。');
    expect(answer).not.toContain('距今');
    expect(answer).not.toContain('当前日期差距');
    expect(answer).not.toContain('近期行情');
  });

  test('keeps freshness claims when the user asks for freshness', () => {
    const answer = sanitizeAskPlusVisibleAnswer(
      '最新日期是 2026-05-08，距今较远。',
      {
        question: '这份数据时效怎么样？',
      },
    );

    expect(answer).toContain('距今较远');
  });

  test('keeps total counts when the user explicitly asks for them', () => {
    const answer = sanitizeAskPlusVisibleAnswer('该表共有 24 条记录。', {
      question: '这个表一共有多少条数据？',
    });

    expect(answer).toBe('该表共有 24 条记录。');
  });

  test('removes field probing and unrelated table search lead-ins from data answers', () => {
    const answer = sanitizeAskPlusVisibleAnswer(
      [
        '包含 price_id, stock_id, trade_date, open_price, high_price, low_price, close_price, volume, turnover。',
        '查询是否有库存相关表。',
        '需要确认股票维度是否可通过关联表补齐名称/代码。',
        '**askdata_pg.stock_demo.daily_prices 表概览**',
        '',
        '| 指标 | 数值 |',
        '|---|---|',
        '| 记录数 | 24 条 |',
      ].join(''),
      {
        question:
          '请查询 askdata_pg.stock_demo.daily_prices 的记录数、日期范围和股票数量。',
      },
    );

    expect(answer).not.toContain('price_id');
    expect(answer).not.toContain('库存相关表');
    expect(answer).not.toContain('需要确认股票维度');
    expect(answer).toContain('记录数 | 24 条');
  });

  test('keeps leading field lists when the user asks for fields', () => {
    const answer = sanitizeAskPlusVisibleAnswer(
      '包含 price_id, stock_id, trade_date, close_price。',
      {
        question: '这个表有哪些字段？',
      },
    );

    expect(answer).toBe('包含 price_id, stock_id, trade_date, close_price。');
  });

  test('treats empty native Goose output without artifacts as not renderable', () => {
    expect(
      hasRenderableAskPlusOutput({
        answer: '',
        sql: null,
        sqlResult: null,
        chartSchema: null,
        toolCalls: [],
      }),
    ).toBe(false);
  });

  test('instructs Goose to stage complex work and confirm before expensive steps', () => {
    const prompt = formatProgressiveCollaborationPrompt({
      question: '生成完整 PPT 并做机器学习分析',
      context: { attachments: [{ filename: 'data.xlsx' }] },
    });

    expect(prompt).toContain('复杂问题渐进协作协议');
    expect(prompt).toContain('必须采用分阶段执行');
    expect(prompt).toContain('只执行第一个安全验证阶段');
    expect(prompt).toContain('必须询问用户并等待确认');
    expect(prompt).toContain('不要等到超时');
  });

  test('keeps the collaboration protocol generic instead of hardcoding one task type', () => {
    const prompt = formatProgressiveCollaborationPrompt({
      question: '继续处理这个复杂问题',
      context: {},
    });

    expect(prompt).toContain('通用复杂任务');
    expect(prompt).toContain(
      '数据核查、附件理解、产物生成、建模实验、排障诊断、配置变更',
    );
    expect(prompt).toContain('不要把流程写死为某一种产物或某一个工具');
    expect(prompt).toContain('每轮最多推进一个明确阶段');
  });

  test('adds multi-turn continuation checkpoints to the native prompt', () => {
    const prompt = buildNativePrompt({
      question: '继续',
      sessionId: 'apx_followup',
      gooseSessionId: 'goose_followup',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('多轮继续闭环');
    expect(prompt).toContain(
      '复用上一阶段已确认的目标、模型、字段、SQL 草稿、样例和产物',
    );
    expect(prompt).toContain('重新用当前 metadata/query 校验');
    expect(prompt).toContain('本轮只推进下一阶段');
  });

  test('keeps visible answers Chinese and hides execution scaffolding', () => {
    const prompt = buildNativePrompt({
      question: '分析订单并生成 PPT',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('最终对用户可见回答必须使用简体中文');
    expect(prompt).toContain('不要输出 Thought、Action、Observation');
    expect(prompt).toContain('最终回答必须是完整句子');
    expect(prompt).toContain('我就可以帮您');
    expect(prompt).toContain(
      '能力确认、开放探索和口径澄清必须以一个完整的问题',
    );
    expect(prompt).toContain('不要输出 Goose、ACP、artifact、contentBase64');
    expect(prompt).toContain('最终可见回答只写用户价值');
    expect(prompt).toContain('不要以冒号或半句字段清单开头');
    expect(prompt).toContain('不要主动评价数据“新鲜、接近当前');
    expect(prompt).toContain('范围表达必须来自工具实际结果');
    expect(prompt).toContain('只有工具结果明确覆盖时');
    expect(prompt).toContain('抽样解释也必须有证据');
    expect(prompt).toContain('必须询问用户并等待确认');
  });

  test('keeps artifact turn answers focused on outcome instead of process narration', () => {
    const prompt = buildNativeTurnPrompt({
      question: '就画收盘价趋势图，先小样本，不要生成 PPT。',
      projectId: 23,
      context: { projectName: '测试项目' },
      toolPolicy: {
        tools: [
          { id: 'askdata.metadata', enabled: true },
          { id: 'askdata.query', enabled: true },
          { id: 'askdata.python', enabled: true },
        ],
      },
    });

    expect(prompt).toContain('最终可见回答避免复述字段确认');
    expect(prompt).toContain('查询样本、生成图表、执行脚本、候选枚举');
    expect(prompt).toContain(
      '不要把日期范围主观描述成新鲜、接近当前、过期、距今',
    );
    expect(prompt).toContain(
      '不要把未命中的目标范围、默认 limit 或样本请求说成实际覆盖范围',
    );
    expect(prompt).toContain('实际只有 3 天就说 3 天');
    expect(prompt).toContain('最终回答和下一步建议都避免使用');
    expect(prompt).toContain('全范围表达');
    expect(prompt).toContain('扩大数据范围、增加实体/日期、查看更多样本');
    expect(prompt).toContain('优先用一条有界小查询');
    expect(prompt).toContain('只有用户要求比较或选择候选时才先枚举候选实体');
    expect(prompt).toContain('不要臆测其他实体数据零星、缺失或不完整');
    expect(prompt).toContain('图表类型必须服从用户语义');
    expect(prompt).toContain('不能把趋势图改成单日横截面对比图');
    expect(prompt).toContain('图表生成后不要调用 read_image 或图片理解复查');
  });

  test('splits stable Ask+ rules into Goose session system prompt for shorter turns', () => {
    const payload = {
      question: '分析订单趋势',
      projectId: 23,
      context: { projectName: '测试项目' },
    };
    const fullPrompt = buildNativePrompt(payload);
    const systemPrompt = buildNativeSessionSystemPrompt(payload);
    const turnPrompt = buildNativeTurnPrompt(payload);

    expect(systemPrompt).toContain('你是 AskOne 企业智能问数分析助手');
    expect(systemPrompt).toContain('项目、用户、会话隔离');
    expect(turnPrompt).not.toContain('你是 AskOne 企业智能问数分析助手');
    expect(turnPrompt).toContain('当前问题：分析订单趋势');
    expect(fullPrompt).toContain(systemPrompt);
    expect(fullPrompt.length).toBeGreaterThan(turnPrompt.length);
  });

  test('tells the model to recover from unknown SQL references through metadata', () => {
    const prompt = buildNativePrompt({
      question: '查询净值最高的产品',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('SQL 执行前会校验 FROM/JOIN');
    expect(prompt).toContain('metadata 未确认的数据模型或表');
    expect(prompt).toContain('重新调用 metadata');
  });

  test('prevents probing guessed business fields as SQL columns', () => {
    const prompt = buildNativePrompt({
      question: '查看 daily_prices 前 5 条，只保留日期、业务对象、收盘价',
      projectId: 23,
      context: { projectName: '测试项目' },
    });

    expect(prompt).toContain('用户说的业务词');
    expect(prompt).toContain('不要用猜测的 *_code、*_symbol、*_name');
    expect(prompt).toContain('不要为了省工具直接返回外键 id');
    expect(prompt).toContain('不要用猜测列名反复试 SQL');
    expect(prompt).toContain('本轮主范围锚点');
    expect(prompt).toContain('不要因为业务词同形异义');
  });

  test('limits concurrent long-running runtime work', async () => {
    let active = 0;
    let peak = 0;
    const result = await runWithConcurrencyLimit(
      [1, 2, 3, 4],
      2,
      async (item) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return item * 10;
      },
    );

    expect(result).toEqual([10, 20, 30, 40]);
    expect(peak).toBeLessThanOrEqual(2);
  });
});

describe('ask plus Goose data analyst skill guidance', () => {
  const skillPath = path.resolve(
    process.cwd(),
    '../goose-runtime/skills/askone-data-analyst/SKILL.md',
  );
  const intentRouterSkillPath = path.resolve(
    process.cwd(),
    '../goose-runtime/skills/askone-intent-router/SKILL.md',
  );

  test('describes generic staged collaboration instead of fixed business templates', () => {
    const content = fs.readFileSync(skillPath, 'utf8');

    expect(content).toContain(
      'description: Use when the user asks AskOne to query, analyze, explain, or reason about project data',
    );
    expect(content).toContain('Generic Progressive Work Protocol');
    expect(content).toContain('Any complex task can be decomposed');
    expect(content).toContain(
      'Do not specialize the workflow around one output type',
    );
    expect(content).toContain('Concurrency And Tool Budget');
    expect(content).toContain('Multi-Turn Test Loop');
    expect(content).not.toContain(
      'For customer, asset, account, manager, branch',
    );
  });

  test('defines a concise path for simple fact lookups', () => {
    const content = fs.readFileSync(skillPath, 'utf8');

    expect(content).toContain('Simple Fact Lookup');
    expect(content).toContain('one metadata check plus one query');
    expect(content).toContain(
      'Do not turn a count or existence check into deep analysis',
    );
    expect(content).toContain(
      'keep the visible answer to the number, scope, and SQL',
    );
    expect(content).toContain('Do not narrate routine steps');
    expect(content).toContain(
      'Final visible answers must start with user value',
    );
    expect(content).toContain('Do not make subjective freshness');
    expect(content).toContain(
      'Scope and range statements must come from actual tool results',
    );
    expect(content).toContain('If the query returns 3 trading days');
    expect(content).toContain('primary scope anchor');
    expect(content).toContain('unrelated domain');
    expect(content).toContain('Sample explanations require evidence');
    expect(content).toContain('Do not invent a reason for sample selection');
    expect(content).toContain('Preserve chart intent');
    expect(content).toContain(
      'never describe the result as full, all, complete',
    );
    expect(content).toContain('扩大数据范围');
    expect(content).toContain('representative available entity');
    expect(content).toContain('do not describe the tool sequence');
    expect(content).toContain('Do not upgrade a sample');
    expect(content).toContain('Do not add a total row count');
    expect(content).toContain('Even if a tool result includes `totalCount`');
  });

  test('tells artifact skill to hide process narration after chart generation', () => {
    const artifactSkillPath = path.resolve(
      process.cwd(),
      '../goose-runtime/skills/askone-artifact-producer/SKILL.md',
    );
    const content = fs.readFileSync(artifactSkillPath, 'utf8');

    expect(content).toContain('Start with the created result or chart meaning');
    expect(content).toContain('Avoid process narration in the final answer');
    expect(content).toContain('progress details stay in the execution trace');
    expect(content).toContain(
      'Artifact scope statements must reflect the actual verified source',
    );
    expect(content).toContain('If only a sample was used');
    expect(content).toContain('Do not invent sample-selection reasons');
    expect(content).toContain("Preserve the user's chart semantics");
    expect(content).toContain(
      'artifact summaries must say sample/example/subset',
    );
    expect(content).toContain('增加实体/日期');
    expect(content).toContain('prefer one compact bounded query');
    expect(content).toContain('Do not run a separate candidate listing');
  });

  test('routes immature requests through a generic intent gate', () => {
    const content = fs.readFileSync(intentRouterSkillPath, 'utf8');

    expect(content).toContain('Demand Maturity Gate');
    expect(content).toContain('possibility, suitability, or capability');
    expect(content).toContain(
      'do not load data, metadata, Python, chart, deck, file, shell, or workspace-reading tools',
    );
    expect(content).toContain(
      'answer with at most three options and one confirmation question',
    );
    expect(content).toContain('do not use Markdown headings');
    expect(content).toContain('do not list more than three options');
  });

  test('routes project data catalog requests to metadata grounding skills', () => {
    const intentRouter = fs.readFileSync(intentRouterSkillPath, 'utf8');
    const dataAnalyst = fs.readFileSync(skillPath, 'utf8');
    const metadataGrounding = fs.readFileSync(
      path.resolve(
        process.cwd(),
        '../goose-runtime/skills/askone-metadata-grounding/SKILL.md',
      ),
      'utf8',
    );

    expect(intentRouter).toContain('project data catalog request');
    expect(intentRouter).toContain('财务指标');
    expect(dataAnalyst).toContain('data catalog questions');
    expect(dataAnalyst).toContain('generic industry categories');
    expect(metadataGrounding).toContain('Project data catalog requests');
    expect(metadataGrounding).toContain('inspect metadata/business terms');
  });
});

describe('ask plus attachment prompt', () => {
  test('waits longer for direct attachment extraction requests', () => {
    expect(
      getAttachmentParserInlineWaitMs({
        question: '解析这个 PDF 的正文内容',
        attachmentCount: 1,
      }),
    ).toBeGreaterThanOrEqual(300_000);

    expect(
      getAttachmentParserInlineWaitMs({
        question: '有哪些数据可以用',
        attachmentCount: 0,
      }),
    ).toBe(800);
  });

  test('waits for current Docling uploads even without parse keywords', () => {
    expect(
      getAttachmentParserInlineWaitMs({
        question: '帮我看看',
        attachmentCount: 1,
        doclingAttachmentCount: 1,
      }),
    ).toBeGreaterThanOrEqual(300_000);
  });

  test('marks deferred Docling uploads as disabled reserved context', () => {
    const prompt = formatAttachmentPrompt({
      context: {
        attachments: [
          {
            filename: 'contract.pdf',
            mimeType: 'application/pdf',
            size: 4096,
            artifactId: 'art_pdf',
            processingMode: 'docling',
            parseStatus: 'RUNNING',
            parseProgress: { message: 'Docling 正在解析正文。' },
            parseResultRef:
              '.askone-parse/projects/23/users/u/sessions/s/executions/e/artifacts/art_pdf.json',
            markdown:
              '# contract.pdf\n\n> 附件已登记。\n> Docling 正在解析正文。',
            markdownParser: 'deferred',
          },
        ],
      },
    });

    expect(prompt).toContain('"parseStatus": "RUNNING"');
    expect(prompt).toContain('视觉解析');
    expect(prompt).toContain('停用的预留链路');
    expect(prompt).toContain('不要等待或触发新的 Docling 解析');
    expect(prompt).toContain('Docling 正在解析正文');
  });

  test('summarizes attachments without leaking base64 content', () => {
    const prompt = formatAttachmentPrompt({
      context: {
        attachments: [
          {
            filename: '监管协查.pdf',
            mimeType: 'application/pdf',
            size: 2205673,
            artifactId: 'art_pdf',
            contentBase64: 'SHOULD_NOT_LEAK',
          },
        ],
      },
    });

    expect(prompt).toContain('监管协查.pdf');
    expect(prompt).toContain('art_pdf');
    expect(prompt).toContain('优先用这些条件');
    expect(prompt).not.toContain('SHOULD_NOT_LEAK');
    expect(prompt).not.toContain('contentBase64');
  });

  test('marks Goose data-analysis attachments with runtime file context', () => {
    const prompt = formatAttachmentPrompt({
      context: {
        attachments: [
          {
            filename: 'sales.xlsx',
            mimeType:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            size: 4096,
            artifactId: 'art_excel',
            processingMode: 'goose',
            localPath:
              '/data/askone-registered-artifacts/projects/23/sales.xlsx',
            markdownParser: 'goose-file',
          },
        ],
      },
    });

    expect(prompt).toContain('附件分析');
    expect(prompt).toContain('计算/文件产物工具');
    expect(prompt).toContain('pdfplumber');
    expect(prompt).toContain('cv2');
    expect(prompt).toContain('tesserocr');
    expect(prompt).toContain('优先使用 tesserocr');
    expect(prompt).toContain('pytesseract 作为兼容兜底');
    expect(prompt).toContain('先检查 import');
    expect(prompt).toContain('不可用时回退');
    expect(prompt).toContain('解析/OCR 只需要回答文本时');
    expect(prompt).toContain('不要把原始附件复制、转换或另存为新的图片产物');
    expect(prompt).toContain(
      '/data/askone-registered-artifacts/projects/23/sales.xlsx',
    );
  });

  test('treats current-turn attachments as a fresh factual boundary', () => {
    const prompt = formatAttachmentPrompt({
      context: {
        attachments: [
          {
            filename: 'new-topic.xlsx',
            mimeType:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            size: 1280,
            artifactId: 'art_new',
            currentTurn: true,
            processingMode: 'goose',
            localPath: '/workspace/sessions/s/new-topic.xlsx',
          },
        ],
      },
    });

    expect(prompt).toContain('当前轮附件是新的事实边界');
    expect(prompt).toContain(
      '默认不要复用旧会话的 SQL、模型选择、查询结果或产物结论',
    );
    expect(prompt).toContain('除非用户明确要求“结合前面/沿用刚才/继续上一轮”');
  });
});

describe('ask plus artifact tool prompt', () => {
  test('does not advertise every artifact tool without an explicit request', () => {
    expect(formatArtifactToolPrompt({ context: { enabledTools: [] } })).toBe(
      '',
    );

    expect(
      formatArtifactToolPrompt({
        question: '',
        context: {
          enabledTools: [{ toolId: 'presentation.deck', enabled: true }],
        },
      }),
    ).toContain('本轮未明确点名具体产物类型');
    expect(
      formatArtifactToolPrompt({
        question: '',
        context: {
          enabledTools: [{ toolId: 'askdata.python', enabled: true }],
        },
      }),
    ).not.toContain('scikit-learn');
  });

  test('only mentions PPT artifact rules for explicit PPT requests', () => {
    expect(
      formatArtifactToolPrompt({
        question: '帮我生成一个经营分析 PPT',
        context: {
          enabledTools: [{ toolId: 'presentation.deck', enabled: true }],
        },
      }),
    ).toContain('PPTX 文件');
    expect(
      formatArtifactToolPrompt({
        question: '帮我生成一个经营分析 PPT',
        context: {
          enabledTools: [{ toolId: 'presentation.deck', enabled: true }],
        },
      }),
    ).toContain('不要只回复文件路径');
    expect(
      formatArtifactToolPrompt({
        question: '把刚才生成的图放进 PPT',
        context: {
          enabledTools: [{ toolId: 'presentation.deck', enabled: true }],
        },
      }),
    ).toContain('sourceArtifacts');
    expect(
      formatArtifactToolPrompt({
        question: '把刚才生成的图放进 PPT',
        context: {
          enabledTools: [{ toolId: 'presentation.deck', enabled: true }],
        },
      }),
    ).toContain('不要重新描述或重画成另一张图');
  });

  test('does not advertise the deck path when the capability manifest excludes PPT tooling', () => {
    const prompt = buildNativePrompt({
      question: '帮我生成一个经营分析 PPT',
      projectId: 23,
      context: {
        executionMode: 'askPlus',
        capabilityManifest: {
          allowedToolIds: ['askdata.metadata', 'askdata.query'],
          askOneToolIds: ['askdata.metadata', 'askdata.query'],
          runtimeToolIds: [],
          gooseSkillIds: ['askone-data-analyst'],
          externalMcpServerKeys: [],
          resultProductIds: [
            'askone.result.sql',
            'askone.result.table',
            'askone.result.card',
          ],
          blockedCapabilityIds: ['runtime.presentation.deck'],
        },
        enabledTools: [{ toolId: 'presentation.deck', enabled: true }],
      },
    });

    expect(prompt).toContain('Runtime 工具：无');
    expect(prompt).not.toContain('PPT 统一走 presentation.deck');
    expect(prompt).not.toContain('presentation.deck / ppt-master');
    expect(prompt).not.toContain('.pptx artifact');
  });

  test('only enables python guidance for explicitly requested non-PPT artifacts', () => {
    expect(
      formatArtifactToolPrompt({
        question: '写一个 Word 报告',
        context: {
          enabledTools: [{ toolId: 'askdata.python', enabled: true }],
        },
      }),
    ).toContain('不要使用 developer、shell');
    expect(
      formatArtifactToolPrompt({
        question: '写一个 Word 报告',
        context: {
          enabledTools: [{ toolId: 'askdata.python', enabled: true }],
        },
      }),
    ).toContain('dtype=object');
    expect(
      formatArtifactToolPrompt({
        question: '写一个 Word 报告',
        context: {
          enabledTools: [{ toolId: 'askdata.python', enabled: true }],
        },
      }),
    ).toContain('本轮仅在生成 Word/docx');
    expect(
      formatArtifactToolPrompt({
        question: '写一个 Word 报告',
        context: {
          enabledTools: [{ toolId: 'askdata.python', enabled: true }],
        },
      }),
    ).toContain('直接保存到 ASKDATA_OUTPUT_DIR');
    expect(
      formatArtifactToolPrompt({
        question: '写一个 Word 报告，把刚才的图放进去',
        context: {
          enabledTools: [{ toolId: 'askdata.python', enabled: true }],
        },
      }),
    ).toContain('python-docx 的 add_picture()');
    expect(
      formatArtifactToolPrompt({
        question: '写一个 Word 报告',
        context: {
          enabledTools: [{ toolId: 'askdata.python', enabled: true }],
        },
      }),
    ).toContain('普通 Word/PPT/Excel 报告不得自动训练模型');
  });

  test('does not treat negated PPT mentions as PPT requests', () => {
    const prompt = formatArtifactToolPrompt({
      question: '帮我画 daily_prices 的收盘价趋势图，先小样本，不要生成 PPT。',
      context: {
        enabledTools: [
          { toolId: 'askdata.python', enabled: true },
          { toolId: 'presentation.deck', enabled: true },
        ],
      },
    });

    expect(prompt).toContain('计算/文件产物工具');
    expect(prompt).not.toContain('presentation.deck');
    expect(prompt).not.toContain('PPT 统一走');
  });

  test('separates data charts from image understanding in chart requests', () => {
    const prompt = formatArtifactToolPrompt({
      question: '画苹果的股价走势折线图',
      context: {
        enabledTools: [{ toolId: 'askdata.python', enabled: true }],
      },
    });

    expect(prompt).toContain('图相关任务先分流');
    expect(prompt).toContain('结构化图表口径');
    expect(prompt).toContain('生成图片文件');
    expect(prompt).toContain('大模型图片理解/OCR');
    expect(prompt).toContain('不要把“生成图表”升级成“让大模型看图”');
    expect(prompt).toContain('read_image');
    expect(prompt).toContain('不要再调用图片理解或读图复查');
  });

  test('guides robust candlestick chart generation without optional packages', () => {
    const prompt = formatArtifactToolPrompt({
      question: '帮我根据苹果股价走势画一个 K 线图',
      context: {
        enabledTools: [{ toolId: 'askdata.python', enabled: true }],
      },
    });

    expect(prompt).toContain('K 线');
    expect(prompt).toContain('OHLC');
    expect(prompt).toContain('matplotlib');
    expect(prompt).toContain('不要依赖 mplfinance');
    expect(prompt).toContain('ASKDATA_OUTPUT_DIR');
    expect(prompt).toContain('读取错误信息');
    expect(prompt).toContain('修正后重试一次');
    expect(prompt).toContain('多种图表实现方式都可行');
    expect(prompt).toContain('先让用户确认');
  });

  test('requires a shared evidence package for Word and PPT generated together', () => {
    const prompt = formatArtifactToolPrompt({
      question: '根据当前会话内容和数据同时生成 Word 报告和 PPT',
      context: {
        enabledTools: [
          { toolId: 'askdata.python', enabled: true },
          { toolId: 'presentation.deck', enabled: true },
        ],
      },
    });

    expect(prompt).toContain('同一份紧凑证据包');
    expect(prompt).toContain('Word/PPT');
    expect(prompt).toContain('由大模型根据用户意图组织');
    expect(prompt).toContain('源字段名及其用户可读标签');
    expect(prompt).toContain('样例行或实际指标值');
    expect(prompt).toContain('用户要求必须出现的业务键/日期/指标');
    expect(prompt).toContain('schema 摘要');
    expect(prompt).toContain('只能生成这些被点名的产物');
    expect(prompt).toContain('不要自动额外生成 Excel');
    expect(prompt).toContain('普通 Word/PPT/Excel 报告不得自动训练模型');
  });

  test('communicates optional offline OCR packages for explicit OCR requests', () => {
    const prompt = formatArtifactToolPrompt({
      question: '识别图片附件里的文字并汇总',
      context: {
        enabledTools: [{ toolId: 'askdata.python', enabled: true }],
      },
    });

    expect(prompt).toContain('OCR/图片处理');
    expect(prompt).toContain('pdfplumber');
    expect(prompt).toContain('opencv-python-headless');
    expect(prompt).toContain('cv2');
    expect(prompt).toContain('tesserocr');
    expect(prompt).toContain('Tesseract');
    expect(prompt).toContain('优先使用 tesserocr');
    expect(prompt).toContain('pytesseract 作为兼容兜底');
    expect(prompt).toContain('先检查 import');
    expect(prompt).toContain('不要为了预览或中转把原始图片另存成输出产物');
  });
});

describe('ask plus Goose artifact producer skill guidance', () => {
  const skillPath = path.resolve(
    process.cwd(),
    '../goose-runtime/skills/askone-artifact-producer/SKILL.md',
  );

  test('does not treat read-only attachment parsing as artifact creation', () => {
    const content = fs.readFileSync(skillPath, 'utf8');

    expect(content).toContain(
      'description: Use when the user explicitly asks AskOne to create files',
    );
    expect(content).toContain('解析/OCR/识别上传附件');
    expect(content).toContain('不要复制、转换或另存原始附件');
    expect(content).toContain('source uploads are not output artifacts');
  });

  test('does not execute artifacts for possibility questions', () => {
    const content = fs.readFileSync(skillPath, 'utf8');

    expect(content).toContain(
      'Possibility Questions Are Not Artifact Requests',
    );
    expect(content).toContain('can this table be charted');
    expect(content).toContain('do not generate the chart yet');
    expect(content).toContain(
      'offer at most three chart options and ask the user to choose',
    );
  });

  test('documents chart capability boundaries without requiring multimodal models', () => {
    const content = fs.readFileSync(skillPath, 'utf8');

    expect(content).toContain('Chart Capability Boundaries');
    expect(content).toContain('Structured data chart');
    expect(content).toContain('Python-generated chart artifact');
    expect(content).toContain('Image understanding');
    expect(content).toContain('This does not require a multimodal model');
    expect(content).toContain(
      'Do not use image understanding merely to verify a chart',
    );
    expect(content).toContain('Candlestick/OHLC charts');
    expect(content).toContain(
      'do not require optional packages such as mplfinance',
    );
    expect(content).toContain(
      'If several chart implementations are reasonable',
    );
    expect(content).toContain('ask one concise confirmation question');
  });
});

describe('ask plus output route', () => {
  test('routes artifact requests away from data tabs', () => {
    expect(classifyAskPlusOutputRoute('帮我做一个经营分析 PPT').intent).toBe(
      'artifact',
    );
    expect(classifyAskPlusOutputRoute('写一个 Word 报告').render).toBe('files');
  });

  test('keeps data questions on structured data rendering', () => {
    expect(
      classifyAskPlusOutputRoute('查看 daily_prices 前 10 条数据').intent,
    ).toBe('data');
    expect(
      classifyAskPlusOutputRoute('每个股票最新的收盘价做折线图').render,
    ).toBe('data');
    expect(
      classifyAskPlusOutputRoute('帮我根据苹果股价走势画一个 K 线图').intent,
    ).toBe('data');
    expect(classifyAskPlusOutputRoute('预测客户价值分层')).toMatchObject({
      intent: 'analysis',
      render: 'answer',
    });
    expect(
      classifyAskPlusOutputRoute('预测客户价值分层', {
        defaultExecutable: true,
      }),
    ).toMatchObject({
      intent: 'data',
      render: 'data',
      reason: 'ask-plus-executable-default',
    });
    expect(classifyAskPlusOutputRoute('我有哪些数据')).toMatchObject({
      intent: 'data',
      render: 'data',
    });
    expect(classifyAskPlusOutputRoute('我有哪些指标可以问')).toMatchObject({
      intent: 'data',
      render: 'data',
    });
    expect(classifyAskPlusOutputRoute('财务指标')).toMatchObject({
      intent: 'data',
      render: 'data',
    });
    expect(classifyAskPlusOutputRoute('帮我补充显示名称')).toMatchObject({
      intent: 'data',
      render: 'data',
    });
    expect(classifyAskPlusOutputRoute('有哪些数据模型')).toMatchObject({
      intent: 'data',
      render: 'data',
    });
    expect(classifyAskPlusOutputRoute('你是什么模型')).toMatchObject({
      intent: 'capability',
      render: 'answer',
    });
  });

  test.each([
    '把客户名称也带出来',
    '补上供应商编码',
    '只保留异常状态的记录',
    '按日期倒序',
    '按金额从高到低排一下',
    '把这几列重命名成中文',
    '过滤掉空值',
    '时间范围改成上个月',
    '去掉地区这一列',
    '显示业务标签和分类',
    '换成月度口径',
    '只看华东地区',
  ])('routes generic result edit follow-ups to data: %s', (question) => {
    expect(classifyAskPlusOutputRoute(question)).toMatchObject({
      intent: 'data',
      render: 'data',
      reason: 'data-or-chart-request',
    });
  });

  test.each([
    ['这个表里数据能画个图么', 'capability'],
    ['这份数据适合做什么分析', 'capability'],
    ['这份行情数据能不能画 K 线图', 'capability'],
    ['帮我根据走势画一个 K 线图', 'data'],
    ['现在画一个趋势图', 'data'],
    ['直接生成一个折线图', 'data'],
    ['如果要画图需要哪些口径，先不要执行查询或画图', 'analysis'],
  ])(
    'separates chart feasibility from chart execution: %s',
    (question, intent) => {
      expect(classifyAskPlusOutputRoute(question).intent).toBe(intent);
    },
  );

  test('attaches metadata tools for project data catalog requests', () => {
    const route = classifyAskPlusOutputRoute('财务指标');
    const servers = buildNativeMcpServers(
      {
        projectId: 23,
        question: '财务指标',
        context: {
          projectMcp: {
            askOneToolNames: ['askdata.metadata', 'askdata.query'],
            enabledServers: [
              {
                key: 'askdata-project-23-datasource',
                toolNames: ['askdata.metadata', 'askdata.query'],
              },
            ],
          },
        },
      },
      route,
    );
    const askOne = servers.find((server: any) => server.name === 'askone');

    expect(route.intent).toBe('data');
    expect(askOne?.url).toContain('tools=metadata%2Cquery');
  });

  test('routes open-ended chart feasibility questions to capability answers', () => {
    expect(isAskPlusCapabilityQuestion('这个表里数据能画个图么')).toBe(true);
    expect(isAskPlusCapabilityQuestion('这份数据适合做什么分析')).toBe(true);
    expect(isAskPlusCapabilityQuestion('这份行情数据能不能画 K 线图')).toBe(
      true,
    );
    expect(classifyAskPlusOutputRoute('这个表里数据能画个图么')).toMatchObject({
      intent: 'capability',
      render: 'answer',
      reason: 'capability-question',
    });
    expect(
      classifyAskPlusOutputRoute('这份行情数据能不能画 K 线图'),
    ).toMatchObject({
      intent: 'capability',
      render: 'answer',
      reason: 'capability-question',
    });
    expect(classifyAskPlusOutputRoute('这个表里有几条数据')).toMatchObject({
      intent: 'data',
      render: 'data',
    });
  });

  test('routes no-execution planning requests away from data tools', () => {
    const route = classifyAskPlusOutputRoute(
      '基于 askdata_pg.stock_demo.daily_prices 做一个分阶段分析计划，先不要执行查询或画图，只告诉我需要确认哪些口径。',
    );

    expect(route).toMatchObject({
      intent: 'analysis',
      render: 'answer',
      reason: 'no-execution-planning',
    });
    expect(buildNativeMcpServers({ projectId: 23 }, route)).toEqual([]);
  });

  test('does not route negated artifact mentions as artifact requests', () => {
    expect(
      classifyAskPlusOutputRoute(
        '帮我画 askdata_pg.stock_demo.daily_prices 的收盘价趋势图，先小样本，不要生成 PPT。',
      ),
    ).toMatchObject({
      intent: 'data',
      render: 'data',
      reason: 'data-or-chart-request',
    });
  });

  test('recognizes machine learning questions as capability questions', () => {
    const question = '你会机器学习么，给我来个什么回归分析啥都';

    expect(isAskPlusCapabilityQuestion(question)).toBe(true);
    expect(classifyAskPlusOutputRoute(question)).toMatchObject({
      intent: 'capability',
      render: 'answer',
      reason: 'capability-question',
    });
  });

  test('surfaces capability center manifest in the native session prompt', () => {
    const prompt = buildNativeSessionSystemPrompt({
      question: '帮我查询销售额',
      projectId: 23,
      context: {
        projectName: '销售项目',
        projectMcp: {
          enabledServers: [],
          enabledSkills: [],
        },
        capabilityManifest: {
          allowedToolIds: ['askdata.metadata', 'askdata.query'],
          runtimeToolIds: [],
          gooseSkillIds: ['askone-data-analyst'],
          externalMcpServerKeys: [],
          resultProductIds: [
            'askone.result.sql',
            'askone.result.table',
            'askone.result.card',
          ],
          blockedCapabilityIds: ['runtime.presentation.deck'],
        },
      },
    });

    expect(prompt).toContain('配置中心能力 Manifest');
    expect(prompt).toContain('可调用工具：askdata.metadata，askdata.query');
    expect(prompt).toContain(
      '结果产品：askone.result.sql，askone.result.table，askone.result.card',
    );
    expect(prompt).toContain('阻断能力：runtime.presentation.deck');
  });

  test('does not advertise enabled runtime tools excluded by the capability manifest', () => {
    const prompt = buildNativeSessionSystemPrompt({
      question: '帮我查询销售额',
      projectId: 23,
      context: {
        capabilityManifest: {
          allowedToolIds: ['askdata.metadata', 'askdata.query'],
          askOneToolIds: ['askdata.metadata', 'askdata.query'],
          runtimeToolIds: [],
          gooseSkillIds: ['askone-data-analyst'],
          externalMcpServerKeys: [],
          resultProductIds: [
            'askone.result.sql',
            'askone.result.table',
            'askone.result.card',
          ],
          blockedCapabilityIds: [
            'runtime.askdata.python',
            'runtime.presentation.deck',
          ],
        },
        toolPolicy: [
          {
            toolId: 'askdata.python',
            enabled: true,
            provider: { name: 'askone-mcp-server', version: '0.1.0' },
            riskLevel: 'L2',
          },
          {
            toolId: 'presentation.deck',
            enabled: true,
            provider: { name: 'ppt-master', version: '2.7.0' },
            riskLevel: 'L2',
          },
        ],
      },
    });

    expect(prompt).toContain('Runtime 工具：无');
    expect(prompt).toContain('允许工具：无');
    expect(prompt).not.toContain('允许工具：askdata.python');
    expect(prompt).not.toContain('允许工具：presentation.deck');
  });

  test('filters project MCP prompt by the capability manifest boundary', () => {
    const prompt = buildNativeSessionSystemPrompt({
      question: '帮我查询销售额',
      projectId: 23,
      context: {
        projectMcp: {
          enabledServers: [
            {
              key: 'askdata-project-23-datasource',
              name: '数据源查询 MCP',
              type: 'datasource',
              status: 'ready',
              toolNames: ['askdata.query'],
            },
            {
              key: 'project-23-finance',
              name: '投研 MCP',
              type: 'external',
              status: 'ready',
              toolNames: ['finance.research'],
            },
            {
              key: 'askdata-project-23-skill-askone-data-analyst',
              name: '数据分析 Skill',
              type: 'skill',
              status: 'ready',
              skillNames: ['askone-data-analyst'],
            },
          ],
          enabledSkills: ['askone-data-analyst', 'askone-artifact-producer'],
        },
        capabilityManifest: {
          allowedToolIds: ['askdata.query'],
          askOneToolIds: ['askdata.query'],
          runtimeToolIds: [],
          gooseSkillIds: ['askone-data-analyst'],
          mcpServerKeys: [
            'askdata-project-23-datasource',
            'askdata-project-23-skill-askone-data-analyst',
          ],
          externalMcpServerKeys: [],
          resultProductIds: [
            'askone.result.sql',
            'askone.result.table',
            'askone.result.card',
          ],
          blockedCapabilityIds: ['mcp.project-23-finance'],
        },
      },
    });

    expect(prompt).toContain('数据源查询 MCP');
    expect(prompt).toContain('数据分析 Skill');
    expect(prompt).not.toContain('投研 MCP');
    expect(prompt).toContain('当前启用 Goose skills：askone-data-analyst。');
    expect(prompt).not.toContain('askone-artifact-producer');
  });
});

describe('ask plus capability questions', () => {
  test('recognizes PPT capability questions', () => {
    expect(isAskPlusCapabilityQuestion('你好')).toBe(true);
    expect(
      isAskPlusGeneralCapabilityIntroQuestion('你还挺棒的呢，你还会做什么啊'),
    ).toBe(true);
    expect(isAskPlusGeneralCapabilityIntroQuestion('你会做ppt么')).toBe(false);
    expect(isAskPlusCapabilityQuestion('你会做ppt么')).toBe(true);
    expect(isAskPlusCapabilityQuestion('帮我查一下每日收盘价')).toBe(false);
    expect(classifyAskPlusOutputRoute('你好')).toMatchObject({
      intent: 'capability',
      render: 'answer',
      reason: 'capability-question',
    });
  });
});
