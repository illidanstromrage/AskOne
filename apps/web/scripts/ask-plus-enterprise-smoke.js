#!/usr/bin/env node

const { Client } = require('pg');

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3020',
  mcpUrl: process.env.ASK_PLUS_SMOKE_MCP_URL || 'http://127.0.0.1:3300/mcp',
  pgUrl:
    process.env.ASK_SMOKE_PG_URL ||
    process.env.PG_URL ||
    'postgres://wren:wren@127.0.0.1:55432/wren',
  email: process.env.ASK_SMOKE_ADMIN_USERNAME || process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin',
  password: process.env.ASK_SMOKE_ADMIN_PASSWORD || 'admin123456',
  projectId: Number(process.env.ASK_SMOKE_PROJECT_ID || 23),
  internalMcpToken:
    process.env.ASK_SMOKE_INTERNAL_MCP_TOKEN ||
    process.env.INTERNAL_MCP_TOKEN ||
    'local-dev-mcp-token',
};

const assert = (condition, message, detail) => {
  if (condition) return;
  const error = new Error(message);
  error.detail = detail;
  throw error;
};

const parseJson = async (response) => {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const normalizeCookies = (setCookie) =>
  String(setCookie || '')
    .split(/,(?=\s*[^;,]+=)/)
    .map((value) => value.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');

const login = async () => {
  const response = await fetch(`${config.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: config.email, password: config.password }),
  });
  const body = await parseJson(response);
  assert(response.ok, `login failed: ${response.status}`, body);
  const cookie = normalizeCookies(response.headers.get('set-cookie'));
  assert(cookie, 'login did not return cookie', body);
  return cookie;
};

const callMcpPython = async ({ code, id }) => {
  const response = await fetch(`${config.mcpUrl}?projectId=${config.projectId}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.internalMcpToken}`,
      'x-askdata-session-id': 'enterprise-smoke-session',
      'x-askdata-user-id': 'local-admin',
      'x-askdata-user-email': config.email,
      'x-askdata-user-roles': 'admin',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: {
        name: 'python',
        arguments: { code },
      },
    }),
  });
  const body = await parseJson(response);
  assert(response.ok, `MCP python failed: ${response.status}`, body);
  return body.result?.structuredContent || body.structuredContent;
};

const artifactCode = `
import os, json
from pathlib import Path
out = Path(os.environ["ASKDATA_OUTPUT_DIR"])
(out / "analysis.csv").write_text("month,value\\n2026-04,12\\n2026-05,18\\n", encoding="utf-8")
(out / "metrics.json").write_text(json.dumps({"mae": 1.25, "r2": 0.91}), encoding="utf-8")
(out / "report.docx").write_bytes(b"docx smoke placeholder")
(out / "deck.pptx").write_bytes(b"pptx smoke placeholder")
(out / "workbook.xlsx").write_bytes(b"xlsx smoke placeholder")
(out / "chart.png").write_bytes(bytes([137,80,78,71,13,10,26,10]))
`;

const main = async () => {
  const cookie = await login();
  const result = await callMcpPython({ id: 1, code: artifactCode });
  assert(result?.ok === true, 'python structuredContent should be ok', result);
  const artifacts = result?.data?.artifacts || [];
  const filenames = artifacts.map((item) => item.filename).sort();
  for (const expected of [
    'analysis.csv',
    'chart.png',
    'deck.pptx',
    'metrics.json',
    'report.docx',
    'workbook.xlsx',
  ]) {
    assert(filenames.includes(expected), `missing artifact ${expected}`, {
      filenames,
      artifacts,
    });
  }
  for (const artifact of artifacts) {
    assert(artifact.artifactId || artifact.id, 'artifact id missing', artifact);
    assert(artifact.downloadUrl, 'artifact download url missing', artifact);
    const download = await fetch(`${config.baseUrl}${artifact.downloadUrl}`, {
      headers: { cookie },
    });
    assert(download.ok, `artifact download failed: ${download.status}`, {
      artifact,
      status: download.status,
      body: await download.text().catch(() => ''),
    });
  }

  const denied = await callMcpPython({
    id: 2,
    code: 'import socket\nprint(socket.socket())',
  });
  assert(denied?.ok === false, 'unsafe python should be denied', denied);
  assert(
    /安全检查|blocked|not allowed/i.test(String(denied.error || '')),
    'unsafe python denial should be human readable',
    denied,
  );

  const client = new Client({ connectionString: config.pgUrl });
  await client.connect();
  const artifactRows = await client.query(
    'select filename, kind, mime_type from artifact where filename = any($1) order by filename',
    [filenames],
  );
  await client.end();
  assert(
    artifactRows.rows.length >= 6,
    'artifact rows should be persisted',
    artifactRows.rows,
  );

  console.log('[ok] Ask+ enterprise smoke passed');
};

main().catch((error) => {
  console.error('[failed] Ask+ enterprise smoke');
  console.error(error.message);
  if (error.detail) console.error(JSON.stringify(error.detail, null, 2));
  process.exit(1);
});
