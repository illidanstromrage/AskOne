import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import {
  canAccessFunctionalModule,
  canManageModels,
  getAuthorizedModelKeys,
} from '@/lib/authorization';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import {
  isPromotableSqlPairCandidate,
  summarizeSqlPairCandidate,
} from '@/server/sqlPairCandidates';

const visibleByKeys = (item: any, keys: Set<string> | null) => {
  if (!keys || keys.size === 0) return true;
  return [item.id, item.referenceName, item.displayName]
    .filter((value) => value !== undefined && value !== null)
    .some((value) => keys.has(String(value)));
};

const summarizeModel = (model: any) => ({
  id: model.id,
  name: model.displayName || model.referenceName,
  referenceName: model.referenceName,
  sourceTableName: model.sourceTableName,
  status: model.cached ? 'cached' : 'active',
  ownerScope: 'project',
});

const summarizeSqlPair = (sqlPair: any) => ({
  id: sqlPair.id,
  question: sqlPair.question,
  status: 'published',
  ownerScope: 'project',
});

const summarizeInstruction = (instruction: any) => ({
  id: instruction.id,
  instruction: instruction.instruction,
  questionCount: Array.isArray(instruction.questions)
    ? instruction.questions.length
    : 0,
  status: 'published',
  ownerScope: 'project',
});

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
      module: 'knowledge',
    }))
  ) {
    res.status(403).json({ error: '当前角色无权访问知识管理' });
    return;
  }

  const [
    models,
    sqlPairs,
    instructions,
    authorizedModelKeys,
    sqlPairCandidateRows,
  ] = await Promise.all([
    components.modelRepository.findAllBy({ projectId }),
    components.sqlPairRepository.findAllBy({ projectId }),
    components.instructionRepository.findAllBy({ projectId }),
    getAuthorizedModelKeys({
      projectId,
      email: user.email,
      roles: user.roles || [],
    }),
    components
      .knex('ask_execution')
      .where({
        project_id: projectId,
        executor_type: 'FAST_ASK',
        status: 'SUCCEEDED',
      })
      .orderBy('created_at', 'desc')
      .limit(30),
  ]);
  const visibleModels = models.filter((model: any) =>
    visibleByKeys(model, authorizedModelKeys),
  );
  const sqlPairCandidates = sqlPairCandidateRows.filter(
    isPromotableSqlPairCandidate,
  );
  const canManageKnowledge = canManageModels(user.roles || []);

  res.status(200).json({
    projectId,
    permissions: {
      canManageKnowledge,
      modelAuthorizationMode:
        authorizedModelKeys && authorizedModelKeys.size > 0
          ? 'allowlist'
          : 'all_visible',
      visibleModelCount: visibleModels.length,
      totalModelCount: models.length,
    },
    summary: {
      dataModels: visibleModels.length,
      sqlPairs: sqlPairs.length,
      sqlPairCandidates: sqlPairCandidates.length,
      businessInstructions: instructions.length,
      ready:
        visibleModels.length > 0 &&
        (sqlPairs.length > 0 || instructions.length > 0),
    },
    groups: [
      {
        key: 'data_models',
        name: '数据模型',
        description: '项目内可被问数引用的数据模型、字段和关系。',
        count: visibleModels.length,
        editable: canManageKnowledge,
        items: visibleModels.slice(0, 12).map(summarizeModel),
      },
      {
        key: 'sql_pairs',
        name: '问题与 SQL',
        description: '人工确认过的问题与 SQL，用于提升生成准确率。',
        count: sqlPairs.length,
        editable: canManageKnowledge,
        items: sqlPairs.slice(0, 12).map(summarizeSqlPair),
      },
      {
        key: 'sql_pair_candidates',
        name: '待沉淀问题与 SQL',
        description: '成功问数中被识别为业务问题、可进入人工确认的 SQL 候选。',
        count: sqlPairCandidates.length,
        editable: canManageKnowledge,
        items: sqlPairCandidates.slice(0, 12).map(summarizeSqlPairCandidate),
      },
      {
        key: 'business_instructions',
        name: '业务术语',
        description: '业务术语、指标口径和问法约束。',
        count: instructions.length,
        editable: canManageKnowledge,
        items: instructions.slice(0, 12).map(summarizeInstruction),
      },
    ],
  });
}
