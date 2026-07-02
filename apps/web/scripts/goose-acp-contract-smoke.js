#!/usr/bin/env node

const {
  createGooseAcpContractSmoke,
  createMcpContractSmoke,
} = require('./goose-acp-contract-smoke-lib');

const config = {
  gooseUrl:
    process.env.GOOSE_ACP_SMOKE_URL ||
    process.env.ASK_PLUS_GOOSE_API_ENDPOINT ||
    process.env.ASK_NATIVE_GOOSE_API_ENDPOINT ||
    'http://127.0.0.1:3100',
  cwd: process.env.GOOSE_ACP_SMOKE_CWD || '/workspace/smoke',
  prompt: process.env.GOOSE_ACP_SMOKE_PROMPT || '',
  timeoutMs: Number(process.env.GOOSE_ACP_SMOKE_TIMEOUT_MS || 15000),
  mcpUrl: process.env.GOOSE_ACP_SMOKE_MCP_URL || '',
  mcpToken:
    process.env.GOOSE_ACP_SMOKE_MCP_TOKEN ||
    process.env.INTERNAL_MCP_TOKEN ||
    '',
  mcpUserId: process.env.GOOSE_ACP_SMOKE_MCP_USER_ID || 'local-admin',
  mcpUserEmail: process.env.GOOSE_ACP_SMOKE_MCP_USER_EMAIL || 'admin',
  mcpUserRoles: process.env.GOOSE_ACP_SMOKE_MCP_USER_ROLES || 'admin',
};

const run = async () => {
  const goose = await createGooseAcpContractSmoke({
    baseUrl: config.gooseUrl,
    cwd: config.cwd,
    prompt: config.prompt,
    timeoutMs: config.timeoutMs,
  });
  console.log(
    JSON.stringify(
      {
        event: 'goose-acp-contract-ok',
        endpoint: goose.endpoint,
        sessionId: goose.sessionId,
        steps: goose.steps,
      },
      null,
      2,
    ),
  );

  if (config.mcpUrl) {
    const mcp = await createMcpContractSmoke({
      url: config.mcpUrl,
      headers: {
        ...(config.mcpToken
          ? { Authorization: `Bearer ${config.mcpToken}` }
          : {}),
        'x-askdata-user-id': config.mcpUserId,
        'x-askdata-user-email': config.mcpUserEmail,
        'x-askdata-user-roles': config.mcpUserRoles,
      },
    });
    console.log(
      JSON.stringify(
        {
          event: 'mcp-contract-ok',
          url: mcp.url,
          toolNames: mcp.toolNames,
        },
        null,
        2,
      ),
    );
  }
};

run().catch((error) => {
  console.error(
    JSON.stringify(
      {
        event: 'goose-contract-failed',
        error: error.message || String(error),
        detail: error.detail,
      },
      null,
      2,
    ),
  );
  process.exit(1);
});
