# Ask+ Enterprise UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Ask+ enterprise-verifiable for deep analysis artifacts and unify the core AskOne workbench UI surfaces.

**Architecture:** Extend the existing Ask+ pipeline rather than replacing it: deterministic smoke coverage proves MCP, Python artifact generation, persistence, download, tool logs, and runtime correlation. UI changes introduce shared tokens and reusable result/inspector components around the current Ant Design and styled-components stack.

**Tech Stack:** Next.js 14, React 18, Ant Design 4, styled-components, Less, Jest, Node smoke scripts, PostgreSQL via `pg`, Figma MCP for design reference.

---

## File Structure

- Create `apps/web/src/server/askPlus/artifactContract.ts`: normalize artifact refs and infer enterprise artifact kind.
- Create `apps/web/src/server/askPlus/artifactContract.test.ts`: unit coverage for artifact contract.
- Create `apps/web/src/server/askPlus/failureClassification.ts`: classify Ask+ tool/runtime/artifact failures.
- Create `apps/web/src/server/askPlus/failureClassification.test.ts`: failure classification tests.
- Modify `apps/web/src/server/artifacts.ts`: use shared artifact kind inference and preserve artifact source metadata.
- Modify `apps/web/src/server/toolExecutionLog.ts`: make output artifact id extraction resilient across `id` and `artifactId`.
- Modify `apps/web/src/server/askPlus/runtimeCorrelation.ts`: expose artifact kinds, tool counts, failed tool count, and compact timeline evidence.
- Modify `apps/web/src/server/askPlus/runtimeCorrelation.test.ts`: verify multi-artifact correlation.
- Create `apps/web/scripts/ask-plus-enterprise-smoke.js`: deterministic enterprise smoke for Excel, Word, PPT, chart/image, ML output, policy denial, and Python safety denial.
- Modify `apps/web/package.json`: add `smoke:ask-plus-enterprise`.
- Modify `scripts/production-readiness-check.sh`: optionally run the new smoke.
- Modify `apps/web/src/styles/layouts/global.less`: add enterprise workspace CSS variables.
- Modify `apps/web/src/styles/layouts/main.less`: align app canvas, panel, and operational page surfaces.
- Modify `apps/web/src/components/layouts/SiderLayout.tsx`: enterprise shell spacing and content background.
- Modify `apps/web/src/components/sidebar/index.tsx`: sidebar visual consistency.
- Modify `apps/web/src/components/pages/home/result/AskOneFilesResultTab.tsx`: first-class artifact cards and previews.
- Create `apps/web/src/components/pages/home/result/ResultArtifactCards.tsx`: reusable artifact card grid.
- Create `apps/web/src/components/pages/home/result/ResultEvidencePanel.tsx`: compact runtime/tool/audit evidence panel.
- Modify `apps/web/src/pages/home/ask-plus/[id].tsx`: use artifact cards and evidence panel in assistant result area.
- Modify `apps/web/src/pages/home/index.tsx`: reduce landing-page visual noise and align workbench mode entry.
- Modify `apps/web/src/pages/settings/index.tsx`: update overview shell only.
- Create `docs/design/ask-plus-enterprise-figma.md`: Figma file/frame links, screenshots, and token decisions.

Current workspace note: this directory has no `.git` metadata. Commit steps in this plan should be executed only from a real git checkout of the same files.

## Task 1: Artifact Contract

**Files:**
- Create: `apps/web/src/server/askPlus/artifactContract.ts`
- Create: `apps/web/src/server/askPlus/artifactContract.test.ts`
- Modify: `apps/web/src/server/artifacts.ts`

- [ ] **Step 1: Write the failing tests**

Create `apps/web/src/server/askPlus/artifactContract.test.ts`:

```typescript
import {
  inferEnterpriseArtifactKind,
  normalizeEnterpriseArtifactRef,
} from './artifactContract';

describe('Ask+ enterprise artifact contract', () => {
  test('infers enterprise artifact kinds from mime types and filenames', () => {
    expect(
      inferEnterpriseArtifactKind({
        filename: 'analysis.xlsx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    ).toBe('xlsx');
    expect(
      inferEnterpriseArtifactKind({
        filename: 'report.docx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    ).toBe('docx');
    expect(
      inferEnterpriseArtifactKind({
        filename: 'deck.pptx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      }),
    ).toBe('pptx');
    expect(
      inferEnterpriseArtifactKind({
        filename: 'chart.png',
        mimeType: 'image/png',
      }),
    ).toBe('image');
    expect(
      inferEnterpriseArtifactKind({
        filename: 'metrics.csv',
        mimeType: 'text/csv',
      }),
    ).toBe('csv');
  });

  test('normalizes artifact refs for UI and trace evidence', () => {
    expect(
      normalizeEnterpriseArtifactRef({
        id: 'art_1',
        filename: 'forecast.csv',
        mimeType: 'text/csv',
        size: 42,
        downloadUrl: '/api/artifacts/art_1',
        metadata: {
          tool: 'askdata.python',
          runId: 'run_1',
          sessionId: 'apx_1',
          artifactIndex: 0,
        },
      }),
    ).toEqual({
      artifactId: 'art_1',
      id: 'art_1',
      filename: 'forecast.csv',
      kind: 'csv',
      mimeType: 'text/csv',
      size: 42,
      downloadUrl: '/api/artifacts/art_1',
      source: {
        tool: 'askdata.python',
        runId: 'run_1',
        sessionId: 'apx_1',
        artifactIndex: 0,
      },
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
cd apps/web
yarn jest src/server/askPlus/artifactContract.test.ts --runInBand
```

Expected: FAIL because `artifactContract.ts` does not exist.

- [ ] **Step 3: Implement the contract helper**

Create `apps/web/src/server/askPlus/artifactContract.ts`:

```typescript
export type EnterpriseArtifactKind =
  | 'xlsx'
  | 'docx'
  | 'pptx'
  | 'image'
  | 'csv'
  | 'chart'
  | 'json'
  | 'text'
  | 'output';

type ArtifactLike = {
  id?: string;
  artifactId?: string;
  kind?: string;
  filename?: string;
  mimeType?: string;
  mime_type?: string;
  size?: number;
  downloadUrl?: string;
  metadata?: Record<string, any>;
};

export const inferEnterpriseArtifactKind = (
  artifact: ArtifactLike,
): EnterpriseArtifactKind => {
  const mimeType = String(artifact.mimeType || artifact.mime_type || '');
  const filename = String(artifact.filename || '').toLowerCase();
  const explicitKind = String(artifact.kind || '').toLowerCase();

  if (explicitKind === 'xlsx' || filename.endsWith('.xlsx')) return 'xlsx';
  if (explicitKind === 'docx' || filename.endsWith('.docx')) return 'docx';
  if (explicitKind === 'pptx' || filename.endsWith('.pptx')) return 'pptx';
  if (explicitKind === 'csv' || filename.endsWith('.csv')) return 'csv';
  if (explicitKind === 'chart') return 'chart';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.includes('spreadsheet')) return 'xlsx';
  if (mimeType.includes('wordprocessingml')) return 'docx';
  if (mimeType.includes('presentationml')) return 'pptx';
  if (mimeType === 'application/json' || filename.endsWith('.json'))
    return 'json';
  if (mimeType.startsWith('text/') || filename.endsWith('.txt')) return 'text';
  return 'output';
};

export const normalizeEnterpriseArtifactRef = (artifact: ArtifactLike) => {
  const artifactId = artifact.artifactId || artifact.id || '';
  const metadata = artifact.metadata || {};
  return {
    artifactId,
    id: artifactId,
    filename: artifact.filename || artifactId || 'artifact',
    kind: inferEnterpriseArtifactKind(artifact),
    mimeType:
      artifact.mimeType || artifact.mime_type || 'application/octet-stream',
    size: Number(artifact.size || 0),
    downloadUrl:
      artifact.downloadUrl || (artifactId ? `/api/artifacts/${artifactId}` : ''),
    source: {
      tool: metadata.tool,
      runId: metadata.runId,
      sessionId: metadata.sessionId,
      artifactIndex: metadata.artifactIndex,
    },
  };
};
```

- [ ] **Step 4: Reuse the helper in artifact persistence**

Modify `apps/web/src/server/artifacts.ts`:

```typescript
import {
  inferEnterpriseArtifactKind,
  normalizeEnterpriseArtifactRef,
} from './askPlus/artifactContract';
```

Replace the local `inferArtifactKind` body with:

```typescript
const inferArtifactKind = (artifact: any) =>
  inferEnterpriseArtifactKind({
    kind: artifact?.kind,
    filename: artifact?.filename,
    mimeType: artifact?.mimeType,
  });
```

When registering tool artifacts, after setting `artifact.storageKey`, also set:

```typescript
const normalized = normalizeEnterpriseArtifactRef({
  ...artifact,
  id: registered.id,
  artifactId: registered.id,
  metadata: registered.metadata,
});
artifact.kind = normalized.kind;
artifact.source = normalized.source;
```

- [ ] **Step 5: Run the test to verify it passes**

Run:

```bash
cd apps/web
yarn jest src/server/askPlus/artifactContract.test.ts --runInBand
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run only in a git checkout:

```bash
git add apps/web/src/server/askPlus/artifactContract.ts apps/web/src/server/askPlus/artifactContract.test.ts apps/web/src/server/artifacts.ts
git commit -m "feat: normalize ask plus artifact contract"
```

## Task 2: Failure Classification

**Files:**
- Create: `apps/web/src/server/askPlus/failureClassification.ts`
- Create: `apps/web/src/server/askPlus/failureClassification.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `apps/web/src/server/askPlus/failureClassification.test.ts`:

```typescript
import { classifyAskPlusFailure } from './failureClassification';

describe('Ask+ failure classification', () => {
  test.each([
    ['MCP policy denied', 'TOOL_POLICY_DENIED'],
    ['SQL safety blocked: only SELECT is allowed', 'SQL_SAFETY_BLOCKED'],
    ['askdata.python 安全检查未通过：import os blocked', 'PYTHON_SAFETY_BLOCKED'],
    ['Python timed out after 120000ms', 'PYTHON_TIMEOUT'],
    ['Artifact registration failed: HTTP 500', 'ARTIFACT_REGISTRATION_FAILED'],
    ['Ask+ runtime 未就绪：health check failed', 'RUNTIME_NOT_READY'],
    ['OpenAI provider error: invalid api key', 'LLM_PROVIDER_FAILED'],
  ])('classifies %s as %s', (message, code) => {
    expect(classifyAskPlusFailure(message).code).toBe(code);
  });

  test('returns a stable user message and technical detail', () => {
    expect(
      classifyAskPlusFailure('Python timed out after 120000ms'),
    ).toEqual({
      code: 'PYTHON_TIMEOUT',
      title: 'Python 执行超时',
      userMessage: '分析代码运行时间超过限制，请缩小数据范围或拆分任务。',
      technicalDetail: 'Python timed out after 120000ms',
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
cd apps/web
yarn jest src/server/askPlus/failureClassification.test.ts --runInBand
```

Expected: FAIL because `failureClassification.ts` does not exist.

- [ ] **Step 3: Implement the classifier**

Create `apps/web/src/server/askPlus/failureClassification.ts`:

```typescript
export type AskPlusFailureCode =
  | 'TOOL_POLICY_DENIED'
  | 'SQL_SAFETY_BLOCKED'
  | 'PYTHON_SAFETY_BLOCKED'
  | 'PYTHON_TIMEOUT'
  | 'ARTIFACT_REGISTRATION_FAILED'
  | 'RUNTIME_NOT_READY'
  | 'LLM_PROVIDER_FAILED'
  | 'UNKNOWN';

type ClassifiedFailure = {
  code: AskPlusFailureCode;
  title: string;
  userMessage: string;
  technicalDetail: string;
};

const rules: Array<{
  code: AskPlusFailureCode;
  pattern: RegExp;
  title: string;
  userMessage: string;
}> = [
  {
    code: 'TOOL_POLICY_DENIED',
    pattern: /policy denied|not allowed|tool.*denied|权限|未授权/i,
    title: '工具策略阻止',
    userMessage: '当前项目策略不允许执行这个工具，请联系管理员调整授权。',
  },
  {
    code: 'SQL_SAFETY_BLOCKED',
    pattern: /sql safety|only select|read-only|只读|非查询/i,
    title: 'SQL 安全检查未通过',
    userMessage: '系统只允许执行安全的只读查询，请检查 SQL 或缩小请求范围。',
  },
  {
    code: 'PYTHON_SAFETY_BLOCKED',
    pattern: /python.*安全检查|安全检查未通过|blocked.*python/i,
    title: 'Python 安全检查未通过',
    userMessage: '分析代码包含受限操作，已被沙箱安全策略阻止。',
  },
  {
    code: 'PYTHON_TIMEOUT',
    pattern: /python.*timeout|timed out|超时/i,
    title: 'Python 执行超时',
    userMessage: '分析代码运行时间超过限制，请缩小数据范围或拆分任务。',
  },
  {
    code: 'ARTIFACT_REGISTRATION_FAILED',
    pattern: /artifact registration|register.*artifact|产物.*登记|artifact.*500/i,
    title: '产物登记失败',
    userMessage: '分析结果已生成但产物登记失败，请重试或查看执行日志。',
  },
  {
    code: 'RUNTIME_NOT_READY',
    pattern: /runtime.*not ready|runtime 未就绪|health check/i,
    title: '分析运行时未就绪',
    userMessage: 'Ask+ 分析运行时暂不可用，请稍后重试或检查运行时状态。',
  },
  {
    code: 'LLM_PROVIDER_FAILED',
    pattern: /provider|api key|model|token|openai|deepseek|llm/i,
    title: '模型服务调用失败',
    userMessage: '大模型服务调用失败，请检查模型配置或稍后重试。',
  },
];

export const classifyAskPlusFailure = (
  error: unknown,
): ClassifiedFailure => {
  const technicalDetail =
    error instanceof Error ? error.message : String(error || '');
  const matched = rules.find((rule) => rule.pattern.test(technicalDetail));
  if (!matched) {
    return {
      code: 'UNKNOWN',
      title: 'Ask+ 执行失败',
      userMessage: '分析助手执行失败，请展开技术详情查看原因。',
      technicalDetail,
    };
  }
  return {
    code: matched.code,
    title: matched.title,
    userMessage: matched.userMessage,
    technicalDetail,
  };
};
```

- [ ] **Step 4: Run the test to verify it passes**

Run:

```bash
cd apps/web
yarn jest src/server/askPlus/failureClassification.test.ts --runInBand
```

Expected: PASS.

- [ ] **Step 5: Commit**

Run only in a git checkout:

```bash
git add apps/web/src/server/askPlus/failureClassification.ts apps/web/src/server/askPlus/failureClassification.test.ts
git commit -m "feat: classify ask plus failures"
```

## Task 3: Runtime Correlation Evidence

**Files:**
- Modify: `apps/web/src/server/askPlus/runtimeCorrelation.ts`
- Modify: `apps/web/src/server/askPlus/runtimeCorrelation.test.ts`
- Modify: `apps/web/src/server/toolExecutionLog.ts`
- Modify: `apps/web/src/server/toolExecutionLog.test.ts`

- [ ] **Step 1: Extend the failing runtime correlation test**

Modify `apps/web/src/server/askPlus/runtimeCorrelation.test.ts` by adding:

```typescript
test('summarizes enterprise artifact kinds and failed tool calls', () => {
  const result = buildRuntimeCorrelation({
    session: { id: 's1', runtime_status: 'READY' },
    messages: [
      {
        id: 'm1',
        role: 'assistant',
        artifacts: JSON.stringify({ status: 'FINISHED' }),
        created_at: '2026-05-30T00:00:00.000Z',
      },
    ],
    executions: [
      {
        id: 'e1',
        ask_plus_message_id: 'm1',
        status: 'SUCCEEDED',
        output_artifacts: JSON.stringify({ toolCallCount: 2 }),
      },
    ],
    toolLogs: [
      {
        id: 't1',
        execution_id: 'e1',
        tool_name: 'askdata.python',
        status: 'SUCCEEDED',
        created_at: '2026-05-30T00:00:01.000Z',
      },
      {
        id: 't2',
        execution_id: 'e1',
        tool_name: 'askdata.query',
        status: 'FAILED',
        created_at: '2026-05-30T00:00:02.000Z',
      },
    ],
    artifacts: [
      {
        id: 'art_xlsx',
        message_id: 'm1',
        kind: 'xlsx',
        filename: 'analysis.xlsx',
        mime_type:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        status: 'READY',
        created_at: '2026-05-30T00:00:03.000Z',
      },
      {
        id: 'art_pptx',
        message_id: 'm1',
        kind: 'pptx',
        filename: 'deck.pptx',
        mime_type:
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        status: 'READY',
        created_at: '2026-05-30T00:00:04.000Z',
      },
    ],
  } as any);

  expect(result.summary.artifactKinds).toEqual(['pptx', 'xlsx']);
  expect(result.summary.failedToolCallCount).toBe(1);
  expect(result.messages[0].artifactKinds).toEqual(['pptx', 'xlsx']);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
cd apps/web
yarn jest src/server/askPlus/runtimeCorrelation.test.ts --runInBand
```

Expected: FAIL because `artifactKinds` and `failedToolCallCount` are not produced.

- [ ] **Step 3: Implement correlation summaries**

Modify `apps/web/src/server/askPlus/runtimeCorrelation.ts`:

```typescript
const uniqueSorted = (items: string[]) =>
  [...new Set(items.filter(Boolean))].sort();

const artifactKindsForMessage = (items: any[]) =>
  uniqueSorted(items.map((artifact) => String(artifact.kind || 'artifact')));
```

Inside the per-message mapping, after `storedArtifacts` is computed:

```typescript
const artifactKinds = artifactKindsForMessage(storedArtifacts);
```

Return the message with:

```typescript
artifactKinds,
```

Inside summary construction, add:

```typescript
const artifactKinds = uniqueSorted(
  artifacts.map((artifact) => String(artifact.kind || 'artifact')),
);
const failedToolCallCount = toolLogs.filter(
  (toolLog) => String(toolLog.status || '').toUpperCase() === 'FAILED',
).length;
```

Return summary fields:

```typescript
artifactKinds,
failedToolCallCount,
```

- [ ] **Step 4: Make tool artifact ids resilient**

Modify `apps/web/src/server/toolExecutionLog.ts` artifact id extraction:

```typescript
outputArtifactIds: artifacts
  .map((artifact: any) => artifact.artifactId || artifact.id)
  .filter(Boolean),
```

Add to `apps/web/src/server/toolExecutionLog.test.ts`:

```typescript
test('extracts output artifact ids from id and artifactId fields', () => {
  const rows = buildToolExecutionLogRows({
    executionId: 'e1',
    projectId: 23,
    userId: 'u1',
    userEmail: 'u@example.com',
    toolCalls: [
      {
        name: 'askdata.python',
        status: 'SUCCEEDED',
        result: {
          data: {
            artifacts: [{ id: 'art_from_id' }, { artifactId: 'art_from_key' }],
          },
        },
      },
    ],
  } as any);

  expect(JSON.parse(rows[0].output_artifact_ids)).toEqual([
    'art_from_id',
    'art_from_key',
  ]);
});
```

- [ ] **Step 5: Run tests**

Run:

```bash
cd apps/web
yarn jest src/server/askPlus/runtimeCorrelation.test.ts src/server/toolExecutionLog.test.ts --runInBand
```

Expected: PASS.

- [ ] **Step 6: Commit**

Run only in a git checkout:

```bash
git add apps/web/src/server/askPlus/runtimeCorrelation.ts apps/web/src/server/askPlus/runtimeCorrelation.test.ts apps/web/src/server/toolExecutionLog.ts apps/web/src/server/toolExecutionLog.test.ts
git commit -m "feat: enrich ask plus runtime evidence"
```

## Task 4: Ask+ Enterprise Smoke

**Files:**
- Create: `apps/web/scripts/ask-plus-enterprise-smoke.js`
- Modify: `apps/web/package.json`
- Modify: `scripts/production-readiness-check.sh`

- [ ] **Step 1: Write the smoke script with failing expectations**

Create `apps/web/scripts/ask-plus-enterprise-smoke.js`:

```javascript
#!/usr/bin/env node

const { Client } = require('pg');

const config = {
  baseUrl: process.env.ASK_SMOKE_BASE_URL || 'http://127.0.0.1:3020',
  mcpUrl: process.env.ASK_PLUS_SMOKE_MCP_URL || 'http://127.0.0.1:3300/mcp',
  pgUrl:
    process.env.ASK_SMOKE_PG_URL ||
    process.env.PG_URL ||
    'postgres://wren:wren@127.0.0.1:55432/wren',
  email: process.env.ASK_SMOKE_ADMIN_EMAIL || 'admin@local.askone',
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
import os, json, csv, math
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
    code: 'import socket\\nprint(socket.socket())',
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
```

- [ ] **Step 2: Run the smoke to verify current gaps**

Run with services already started:

```bash
cd apps/web
ASK_SMOKE_BASE_URL=http://127.0.0.1:3020 ASK_PLUS_SMOKE_MCP_URL=http://127.0.0.1:3300/mcp yarn node scripts/ask-plus-enterprise-smoke.js
```

Expected before implementation is allowed to fail on missing generated script registration details or artifact download. Record the first concrete failure.

- [ ] **Step 3: Add package script**

Modify `apps/web/package.json` scripts:

```json
"smoke:ask-plus-enterprise": "node scripts/ask-plus-enterprise-smoke.js"
```

- [ ] **Step 4: Wire optional production readiness**

Modify `scripts/production-readiness-check.sh`:

```bash
SKIP_ASK_PLUS_ENTERPRISE_SMOKE="${SKIP_ASK_PLUS_ENTERPRISE_SMOKE:-0}"
```

After the existing `smoke:ask` block, add:

```bash
if [[ "${SKIP_ASK_PLUS_ENTERPRISE_SMOKE}" == "1" ]]; then
  log "Skipping Ask+ enterprise smoke"
else
  log "Running Ask+ enterprise smoke"
  (
    cd "${ROOT_DIR}/apps/web"
    ASK_SMOKE_BASE_URL="${WEB_BASE_URL}" \
      ASK_PLUS_SMOKE_MCP_URL="${ASKONE_MCP_SERVER_BASE_URL:-http://127.0.0.1:3300/mcp}" \
      ASK_SMOKE_PG_URL="${PG_URL}" \
      ASK_SMOKE_INTERNAL_MCP_TOKEN="${INTERNAL_MCP_TOKEN}" \
      yarn smoke:ask-plus-enterprise
  )
fi
```

- [ ] **Step 5: Run smoke**

Run:

```bash
cd apps/web
yarn smoke:ask-plus-enterprise
```

Expected: PASS when local services are available. If services are not running, the command should fail with a connection error and no code changes should be made to bypass it.

- [ ] **Step 6: Commit**

Run only in a git checkout:

```bash
git add apps/web/scripts/ask-plus-enterprise-smoke.js apps/web/package.json scripts/production-readiness-check.sh
git commit -m "test: add ask plus enterprise smoke"
```

## Task 5: Figma Design Reference

**Files:**
- Create: `docs/design/ask-plus-enterprise-figma.md`

- [ ] **Step 1: Create or select the Figma target**

If the user provides a Figma file URL, extract `fileKey` and inspect it with `get_metadata`. If no file is provided, call Figma `whoami`, select the available plan, load `figma-create-new-file`, and create a design file named `AskOne Enterprise Workbench`.

Record the actual file information in `docs/design/ask-plus-enterprise-figma.md` using this structure:

```markdown
# AskOne Enterprise Workbench Figma Reference

Date: 2026-05-30

## File

- Figma URL: paste the created or selected Figma design URL.
- File key: paste the file key from the URL.

## Frames

- Workbench shell: paste frame node id and screenshot URL.
- Ask+ session: paste frame node id and screenshot URL.
- Result artifact cards: paste frame node id and screenshot URL.
- Settings overview: paste frame node id and screenshot URL.

## Token Decisions

- App canvas: record selected token or hex value.
- Sidebar: record selected token or hex value.
- Panel: record selected token or hex value.
- Text primary: record selected token or hex value.
- Text secondary: record selected token or hex value.
- Border: record selected token or hex value.
- Accent: record selected token or hex value.
```

- [ ] **Step 2: Discover reusable design system assets**

Run searches before creating new primitives:

```text
search_design_system query="button" includeComponents=true includeVariables=true includeStyles=true
search_design_system query="card" includeComponents=true includeVariables=true includeStyles=true
search_design_system query="table" includeComponents=true includeVariables=true includeStyles=true
search_design_system query="tag" includeComponents=true includeVariables=true includeStyles=true
search_design_system query="sidebar" includeComponents=true includeVariables=true includeStyles=true
search_design_system query="gray" includeComponents=false includeVariables=true includeStyles=true
search_design_system query="background" includeComponents=false includeVariables=true includeStyles=true
```

Record discovered assets in the Figma reference file.

- [ ] **Step 3: Generate the four Figma frames**

Use `use_figma` with `skillNames: "figma-use,figma-generate-design"` to create:

```text
Frame 1: Workbench shell
Frame 2: Ask+ session with prompt, assistant answer, artifact cards, and evidence inspector
Frame 3: Result artifact card variants for xlsx, docx, pptx, image, csv, json
Frame 4: Settings overview with project readiness, runtime readiness, and tool governance
```

Each frame must use auto-layout containers and return all created node ids.

- [ ] **Step 4: Screenshot the Figma frames**

Use `get_screenshot` for each frame and record screenshot URLs in `docs/design/ask-plus-enterprise-figma.md`.

- [ ] **Step 5: Commit**

Run only in a git checkout:

```bash
git add docs/design/ask-plus-enterprise-figma.md
git commit -m "docs: add ask plus enterprise figma reference"
```

## Task 6: Enterprise UI Tokens And Shell

**Files:**
- Modify: `apps/web/src/styles/layouts/global.less`
- Modify: `apps/web/src/styles/layouts/main.less`
- Modify: `apps/web/src/components/layouts/SiderLayout.tsx`
- Modify: `apps/web/src/components/sidebar/index.tsx`

- [ ] **Step 1: Add visual regression target notes**

Before code changes, capture screenshots of:

```text
/home
/home/ask-plus
/settings
```

Save paths in the task notes or Figma reference file.

- [ ] **Step 2: Add shell tokens**

Modify `apps/web/src/styles/layouts/global.less`:

```less
:root {
  --askone-app-bg: #f5f7fb;
  --askone-sidebar-bg: #ffffff;
  --askone-panel-bg: #ffffff;
  --askone-panel-subtle-bg: #f8fafc;
  --askone-text-primary: #1f2937;
  --askone-text-secondary: #4b5563;
  --askone-text-muted: #6b7280;
  --askone-border: #d9e2ef;
  --askone-border-subtle: #e8edf5;
  --askone-accent: #2454d6;
  --askone-success: #1f9d55;
  --askone-warning: #c47f00;
  --askone-danger: #c2413b;
  --askone-radius-control: 6px;
  --askone-radius-panel: 8px;
  --askone-shadow-panel: 0 8px 24px rgba(31, 41, 55, 0.07);
}
```

- [ ] **Step 3: Align app canvas**

Modify `apps/web/src/styles/layouts/main.less`:

```less
.app {
  min-height: 100vh;
  color: var(--askone-text-primary);
  background: var(--askone-app-bg);
}

.adm-layout {
  background: var(--askone-app-bg);
}

.askone-page-panel {
  background: var(--askone-panel-bg);
  border: 1px solid var(--askone-border-subtle);
  border-radius: var(--askone-radius-panel);
}
```

- [ ] **Step 4: Update sider content background**

Modify `apps/web/src/components/layouts/SiderLayout.tsx`:

```typescript
const StyledContentLayout = styled(Layout)<{ color?: string }>`
  position: relative;
  ${basicStyle}
  background: var(--askone-app-bg);
  ${(props) => props.color && `background-color: var(--${props.color});`}
`;
```

- [ ] **Step 5: Update sidebar surface**

Modify `apps/web/src/components/sidebar/index.tsx`:

```typescript
const Layout = styled.div`
  position: relative;
  height: 100%;
  background: var(--askone-sidebar-bg);
  color: var(--askone-text-primary);
  padding-bottom: 12px;
  overflow-x: hidden;
  border-right: 1px solid var(--askone-border-subtle);
`;
```

Modify `StyledButton` hover styles:

```typescript
  &:hover,
  &:focus {
    background-color: #eef4ff;
    color: var(--askone-text-primary) !important;
  }
```

- [ ] **Step 6: Run type and lint checks**

Run:

```bash
cd apps/web
yarn check-types
```

Expected: PASS.

- [ ] **Step 7: Commit**

Run only in a git checkout:

```bash
git add apps/web/src/styles/layouts/global.less apps/web/src/styles/layouts/main.less apps/web/src/components/layouts/SiderLayout.tsx apps/web/src/components/sidebar/index.tsx
git commit -m "style: unify askone enterprise shell"
```

## Task 7: Artifact Cards And Evidence Panel

**Files:**
- Create: `apps/web/src/components/pages/home/result/ResultArtifactCards.tsx`
- Create: `apps/web/src/components/pages/home/result/ResultEvidencePanel.tsx`
- Modify: `apps/web/src/components/pages/home/result/AskOneFilesResultTab.tsx`
- Modify: `apps/web/src/pages/home/ask-plus/[id].tsx`

- [ ] **Step 1: Write the component tests**

Create `apps/web/src/components/pages/home/result/ResultArtifactCards.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import ResultArtifactCards from './ResultArtifactCards';

describe('ResultArtifactCards', () => {
  test('renders enterprise artifact cards with kind labels and downloads', () => {
    render(
      <ResultArtifactCards
        files={[
          {
            artifactId: 'art_1',
            filename: 'analysis.xlsx',
            kind: 'xlsx',
            mimeType:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            size: 128,
            downloadUrl: '/api/artifacts/art_1',
          },
          {
            artifactId: 'art_2',
            filename: 'deck.pptx',
            kind: 'pptx',
            mimeType:
              'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            size: 256,
            downloadUrl: '/api/artifacts/art_2',
          },
        ]}
      />,
    );

    expect(screen.getByText('analysis.xlsx')).toBeInTheDocument();
    expect(screen.getByText('XLSX')).toBeInTheDocument();
    expect(screen.getByText('deck.pptx')).toBeInTheDocument();
    expect(screen.getByText('PPTX')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /下载/ })).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
cd apps/web
yarn jest src/components/pages/home/result/ResultArtifactCards.test.tsx --runInBand
```

Expected: FAIL because `ResultArtifactCards.tsx` does not exist.

- [ ] **Step 3: Implement artifact cards**

Create `apps/web/src/components/pages/home/result/ResultArtifactCards.tsx`:

```typescript
import { Button, Tag, Typography } from 'antd';
import DownloadOutlined from '@ant-design/icons/DownloadOutlined';
import styled from 'styled-components';
import { askOneArtifactDataUrl } from './AskOneResultUtils';

const { Text } = Typography;

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
`;

const Card = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 132px;
  padding: 12px;
  background: var(--askone-panel-bg, #fff);
  border: 1px solid var(--askone-border-subtle, #e8edf5);
  border-radius: var(--askone-radius-panel, 8px);
`;

const Header = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 8px;
`;

const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
`;

const formatBytes = (value?: number) => {
  const size = Number(value || 0);
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  if (size >= 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${size} B`;
};

export default function ResultArtifactCards({ files }: { files: any[] }) {
  if (!files?.length) return null;
  return (
    <Grid>
      {files.map((file, index) => {
        const href = file.downloadUrl || askOneArtifactDataUrl(file);
        const kind = String(file.kind || 'file').toUpperCase();
        return (
          <Card key={`${file.artifactId || file.filename}-${index}`}>
            <Header>
              <Text strong ellipsis title={file.filename}>
                {file.filename}
              </Text>
              <Tag>{kind}</Tag>
            </Header>
            <Text type="secondary">{file.mimeType || 'application/octet-stream'}</Text>
            <Footer>
              <Text type="secondary">{formatBytes(file.size)}</Text>
              <Button
                size="small"
                icon={<DownloadOutlined />}
                href={href}
                download={file.filename}
              >
                下载
              </Button>
            </Footer>
          </Card>
        );
      })}
    </Grid>
  );
}
```

- [ ] **Step 4: Use artifact cards in files tab**

Modify `apps/web/src/components/pages/home/result/AskOneFilesResultTab.tsx`:

```typescript
import ResultArtifactCards from './ResultArtifactCards';
```

Replace the `AttachmentList` button rendering with:

```tsx
<ResultArtifactCards files={files} />
```

Keep existing image and CSV previews above the cards.

- [ ] **Step 5: Implement evidence panel**

Create `apps/web/src/components/pages/home/result/ResultEvidencePanel.tsx`:

```typescript
import { Tag, Typography } from 'antd';
import styled from 'styled-components';

const { Text } = Typography;

const Panel = styled.div`
  display: grid;
  gap: 10px;
  padding: 12px;
  background: var(--askone-panel-subtle-bg, #f8fafc);
  border: 1px solid var(--askone-border-subtle, #e8edf5);
  border-radius: var(--askone-radius-panel, 8px);
`;

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

export default function ResultEvidencePanel({
  evidence,
}: {
  evidence?: {
    runtimeStatus?: string;
    runtimeKey?: string;
    executionId?: string;
    traceId?: string;
    artifactKinds?: string[];
    failedToolCallCount?: number;
  };
}) {
  if (!evidence) return null;
  return (
    <Panel>
      <Row>
        <Text strong>执行证据</Text>
        {evidence.runtimeStatus && <Tag>{evidence.runtimeStatus}</Tag>}
        {Number(evidence.failedToolCallCount || 0) > 0 && (
          <Tag color="red">工具失败 {evidence.failedToolCallCount}</Tag>
        )}
      </Row>
      <Row>
        {evidence.runtimeKey && <Text type="secondary">Runtime {evidence.runtimeKey}</Text>}
        {evidence.executionId && <Text type="secondary">Execution {evidence.executionId}</Text>}
        {evidence.traceId && <Text type="secondary">Trace {evidence.traceId}</Text>}
      </Row>
      <Row>
        {(evidence.artifactKinds || []).map((kind) => (
          <Tag key={kind}>{kind}</Tag>
        ))}
      </Row>
    </Panel>
  );
}
```

- [ ] **Step 6: Wire evidence panel into Ask+ page**

Modify `apps/web/src/pages/home/ask-plus/[id].tsx`:

```typescript
import ResultEvidencePanel from '@/components/pages/home/result/ResultEvidencePanel';
```

Where assistant metadata currently renders trace/runtime details, add:

```tsx
<ResultEvidencePanel
  evidence={{
    runtimeStatus: item.runtime?.status || item.runtimeStatus,
    runtimeKey: item.runtime?.runtimeKey || item.artifacts?.trace?.runtimeKey,
    executionId: item.execution?.id || item.artifacts?.executionId,
    traceId: item.execution?.traceId || item.artifacts?.traceId,
    artifactKinds: item.artifactKinds || item.artifacts?.artifactKinds,
    failedToolCallCount:
      item.runtimeCorrelation?.summary?.failedToolCallCount ||
      item.artifacts?.failedToolCallCount,
  }}
/>
```

- [ ] **Step 7: Run tests**

Run:

```bash
cd apps/web
yarn jest src/components/pages/home/result/ResultArtifactCards.test.tsx --runInBand
yarn check-types
```

Expected: PASS.

- [ ] **Step 8: Commit**

Run only in a git checkout:

```bash
git add apps/web/src/components/pages/home/result/ResultArtifactCards.tsx apps/web/src/components/pages/home/result/ResultArtifactCards.test.tsx apps/web/src/components/pages/home/result/ResultEvidencePanel.tsx apps/web/src/components/pages/home/result/AskOneFilesResultTab.tsx apps/web/src/pages/home/ask-plus/[id].tsx
git commit -m "feat: show ask plus enterprise artifacts and evidence"
```

## Task 8: Workbench And Settings UI Pass

**Files:**
- Modify: `apps/web/src/pages/home/index.tsx`
- Modify: `apps/web/src/pages/settings/index.tsx`
- Modify: `apps/web/src/components/layouts/PageLayout.tsx`

- [ ] **Step 1: Capture current screenshots**

Run the app and capture:

```text
Desktop: /home, /settings
Narrow viewport: /home, /settings
```

Save screenshot paths in `docs/design/ask-plus-enterprise-figma.md`.

- [ ] **Step 2: Update PageLayout header shape**

Modify `apps/web/src/components/layouts/PageLayout.tsx` header style:

```typescript
style={{
  background: 'var(--askone-panel-bg)',
  border: '1px solid var(--askone-border-subtle)',
  borderRadius: 'var(--askone-radius-panel)',
  boxShadow: 'none',
  padding: '16px 18px',
}}
```

- [ ] **Step 3: Reduce workbench landing visual noise**

Modify `apps/web/src/pages/home/index.tsx` `Wrapper`:

```typescript
const Wrapper = styled.div`
  max-width: 920px;
  margin: 44px auto 136px;
  padding: 0 24px;
`;
```

For setup `Card`, change:

```typescript
borderRadius: 8,
borderColor: 'var(--askone-border-subtle)',
boxShadow: 'none',
```

- [ ] **Step 4: Update settings overview panels**

Modify `apps/web/src/pages/settings/index.tsx` so top-level panels use:

```typescript
style={{
  borderRadius: 8,
  borderColor: 'var(--askone-border-subtle)',
  boxShadow: 'none',
}}
```

Do not change settings data fetching or mutation behavior in this task.

- [ ] **Step 5: Verify layout**

Run:

```bash
cd apps/web
yarn check-types
```

Expected: PASS.

Use browser verification for:

```text
/home
/settings
```

Expected: no overlapping text, no clipped primary controls, no nested decorative cards.

- [ ] **Step 6: Commit**

Run only in a git checkout:

```bash
git add apps/web/src/pages/home/index.tsx apps/web/src/pages/settings/index.tsx apps/web/src/components/layouts/PageLayout.tsx
git commit -m "style: align workbench and settings enterprise UI"
```

## Task 9: Final Verification

**Files:**
- Modify: `docs/superpowers/specs/2026-05-30-ask-plus-enterprise-ui-design.md`
- Modify: `docs/design/ask-plus-enterprise-figma.md`

- [ ] **Step 1: Run focused unit tests**

Run:

```bash
cd apps/web
yarn jest src/server/askPlus/artifactContract.test.ts src/server/askPlus/failureClassification.test.ts src/server/askPlus/runtimeCorrelation.test.ts src/server/toolExecutionLog.test.ts src/components/pages/home/result/ResultArtifactCards.test.tsx --runInBand
```

Expected: PASS.

- [ ] **Step 2: Run type checks**

Run:

```bash
cd apps/web
yarn check-types
```

Expected: PASS.

- [ ] **Step 3: Run smoke checks**

Run with local services:

```bash
cd apps/web
yarn smoke:ask
yarn smoke:ask-plus-enterprise
```

Expected: both PASS. If local services are unavailable, record the exact connection failure in the final handoff.

- [ ] **Step 4: Run production readiness with enterprise smoke**

Run from repository root:

```bash
WEB_BASE_URL=http://127.0.0.1:3020 SKIP_COMPOSE_PS=1 SKIP_HEALTH=1 scripts/production-readiness-check.sh
```

Expected: PASS when services are running.

- [ ] **Step 5: Verify UI in browser**

Open and screenshot:

```text
http://127.0.0.1:3020/home
http://127.0.0.1:3020/home/ask-plus
http://127.0.0.1:3020/settings
```

Expected:

- Enterprise shell uses unified canvas and panel backgrounds.
- Ask+ artifact cards show file kind, filename, size, and download action.
- Evidence panel shows runtime/execution/tool status without raw JSON as the primary UI.
- Narrow viewport has no major overlaps.

- [ ] **Step 6: Update design spec status**

Append to `docs/superpowers/specs/2026-05-30-ask-plus-enterprise-ui-design.md`:

```markdown
## 11. Implementation Verification

- Unit tests:
- Type checks:
- Smoke tests:
- Browser screenshots:
- Figma reference:
```

Fill each bullet with the actual command and result from this task.

- [ ] **Step 7: Commit**

Run only in a git checkout:

```bash
git add docs/superpowers/specs/2026-05-30-ask-plus-enterprise-ui-design.md docs/design/ask-plus-enterprise-figma.md
git commit -m "docs: record ask plus enterprise verification"
```

## Self-Review

- Spec coverage: covered Ask+ artifact generation, artifact contract, failure classification, runtime/tool evidence, smoke verification, Figma reference, shell tokens, Ask+ UI, workbench, settings overview, and final verification.
- Placeholder scan: this plan contains no empty requirement slots; Figma recording instructions require actual URLs, node ids, screenshot URLs, and token values during Task 5.
- Type consistency: `artifactId`, `kind`, `mimeType`, `downloadUrl`, `artifactKinds`, and `failedToolCallCount` are used consistently across server helpers, tests, smoke script, and UI components.
