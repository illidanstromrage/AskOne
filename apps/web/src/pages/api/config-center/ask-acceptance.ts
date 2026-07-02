import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessFunctionalModule } from '@/lib/authorization';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value || {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

const pass = (ok: boolean, label: string, detail: string, data: any = {}) => ({
  key: label,
  label,
  status: ok ? 'PASS' : 'MISSING',
  detail,
  data,
});

const formatExecution = (row: any) =>
  row
    ? {
        id: row.id,
        executorType: row.executor_type,
        status: row.status,
        traceId: row.trace_id,
        latencyMs: row.latency_ms,
        threadId: row.thread_id,
        threadResponseId: row.thread_response_id,
        askPlusSessionId: row.ask_plus_session_id,
        askPlusMessageId: row.ask_plus_message_id,
        inputContext: parseJson(row.input_context),
        outputArtifacts: parseJson(row.output_artifacts),
        error: parseJson(row.error),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;

const findLatestUpgradeMessage = async (projectId: number) => {
  const rows = await components
    .knex('ask_plus_message')
    .join(
      'ask_plus_session',
      'ask_plus_message.session_id',
      'ask_plus_session.id',
    )
    .where('ask_plus_session.project_id', projectId)
    .where('ask_plus_message.role', 'user')
    .orderBy('ask_plus_message.created_at', 'desc')
    .limit(50)
    .select(
      'ask_plus_message.id',
      'ask_plus_message.session_id',
      'ask_plus_message.content',
      'ask_plus_message.artifacts',
      'ask_plus_message.created_at',
    );

  return (
    rows.find((row: any) => {
      const artifacts = parseJson(row.artifacts);
      return artifacts?.upgradeContext?.source === 'fast_ask';
    }) || null
  );
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const projectId =
    Number(req.query.projectId) || (await getDefaultProjectId(user));
  if (!(await canAccessProject(user, projectId))) {
    res.status(403).json({ error: '无权访问当前项目' });
    return;
  }
  if (
    !(await canAccessFunctionalModule({
      projectId,
      email: user.email,
      roles: user.roles || [],
      module: 'settings',
    }))
  ) {
    res.status(403).json({ error: '无权查看问数验收' });
    return;
  }

  const [fastAskRow, analystRow, upgradeMessage] = await Promise.all([
    components
      .knex('ask_execution')
      .where({ project_id: projectId, executor_type: 'FAST_ASK' })
      .orderBy('created_at', 'desc')
      .first(),
    components
      .knex('ask_execution')
      .where({ project_id: projectId, executor_type: 'ANALYST' })
      .orderBy('created_at', 'desc')
      .first(),
    findLatestUpgradeMessage(projectId),
  ]);

  const fastAsk = formatExecution(fastAskRow);
  const analyst = formatExecution(analystRow);
  const fastAskSqlPersistence = fastAsk?.outputArtifacts?.sqlPersistence;
  const upgradeArtifacts = parseJson(upgradeMessage?.artifacts);
  const upgradeContext = upgradeArtifacts?.upgradeContext || null;
  const analystExecutionId = analyst?.id;
  const [toolLogCountRow, artifactCountRow] = await Promise.all([
    analystExecutionId
      ? components
          .knex('tool_execution_log')
          .where({ execution_id: analystExecutionId })
          .count('id as count')
          .first()
      : Promise.resolve({ count: 0 }),
    analystExecutionId
      ? components
          .knex('artifact')
          .where({ execution_id: analystExecutionId })
          .count('id as count')
          .first()
      : Promise.resolve({ count: 0 }),
  ]);
  const toolLogCount = Number(toolLogCountRow?.count || 0);
  const artifactCount = Number(artifactCountRow?.count || 0);
  const analystOutputArtifactCount =
    Number(analyst?.outputArtifacts?.artifactCount || 0) || artifactCount;
  const checks = [
    pass(
      Boolean(fastAsk),
      '通用问数执行',
      fastAsk
        ? `${fastAsk.status} · response ${fastAsk.threadResponseId || '-'}`
        : '当前项目还没有通用问数执行记录',
      fastAsk,
    ),
    pass(
      Boolean(fastAskSqlPersistence?.reason),
      '问数沉淀判定',
      fastAskSqlPersistence
        ? `${fastAskSqlPersistence.recommended ? '建议沉淀' : '暂不沉淀'} · ${
            fastAskSqlPersistence.reason
          }`
        : '通用问数执行记录还没有 SQL 沉淀判定',
      fastAskSqlPersistence,
    ),
    pass(
      Boolean(upgradeContext),
      '升级上下文',
      upgradeContext
        ? `来自会话 ${upgradeContext.sourceThreadId || '-'}，问题 ${
            upgradeContext.latestResponse?.responseId || '-'
          }`
        : '还没有从通用问数升级到分析助手的上下文',
      {
        messageId: upgradeMessage?.id,
        sessionId: upgradeMessage?.session_id,
        upgradeContext,
      },
    ),
    pass(
      Boolean(analyst),
      '分析助手执行',
      analyst
        ? `${analyst.status} · session ${analyst.askPlusSessionId || '-'}`
        : '当前项目还没有分析助手执行记录',
      analyst,
    ),
    pass(
      toolLogCount > 0 || analystOutputArtifactCount > 0,
      '工具与产物',
      `${toolLogCount} 次工具调用 / ${analystOutputArtifactCount} 个产物`,
      {
        toolLogCount,
        artifactCount: analystOutputArtifactCount,
      },
    ),
    pass(
      Boolean(analyst && (toolLogCount > 0 || analystOutputArtifactCount > 0)),
      '配置中心可追踪',
      analyst
        ? `执行 ${analyst.id} 已进入 ask_execution`
        : '尚无可追踪的分析助手执行',
      {
        executionId: analyst?.id,
      },
    ),
  ];
  const passed = checks.filter((item) => item.status === 'PASS').length;
  const missingChecks = checks.filter((item) => item.status !== 'PASS');
  const nextActions = missingChecks.map((check) => ({
    key: check.key,
    label: check.label,
    action:
      check.label === '通用问数执行'
        ? '在智能问数页完成一次通用问数，并等待 SQL/回答生成完成。'
        : check.label === '问数沉淀判定'
          ? '重新打开一次已完成的通用问数结果，确认执行记录生成 sqlPersistence 判定。'
          : check.label === '升级上下文'
            ? '在通用问数结果页切换到“分析助手”，确认上下文卡片出现在分析助手首屏。'
            : check.label === '分析助手执行'
              ? '进入分析助手发送一次追问，等待执行记录入库。'
              : check.label === '工具与产物'
                ? '要求分析助手查询数据、生成图表或文件产物，确认工具日志和产物入库。'
                : '刷新配置中心，确认 ask_execution、tool_execution_log 和 artifact 均可追踪。',
  }));

  res.status(200).json({
    projectId,
    generatedAt: new Date().toISOString(),
    summary: {
      total: checks.length,
      passed,
      missing: checks.length - passed,
      ready: passed === checks.length,
      status: passed === checks.length ? 'READY' : 'INCOMPLETE',
      grade:
        passed === checks.length
          ? 'A'
          : passed >= Math.ceil(checks.length * 0.6)
            ? 'B'
            : 'C',
    },
    checks,
    nextActions,
  });
}
