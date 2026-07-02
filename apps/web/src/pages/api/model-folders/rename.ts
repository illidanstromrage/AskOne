import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canManageModels } from '@/lib/authorization';
import { getDefaultProjectId } from '@/lib/projects';

const normalizeFolder = (value?: string) => {
  const normalized = String(value || '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
  return normalized || '默认文件夹';
};

const getModelFolder = (model: any) => {
  const properties =
    typeof model.properties === 'string'
      ? JSON.parse(model.properties || '{}')
      : model.properties || {};
  return normalizeFolder(properties.folderPath);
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
  if (!canManageModels(user.roles)) {
    res.status(403).json({ error: '无权修改模型文件夹' });
    return;
  }
  if (req.method !== 'PUT') {
    res.setHeader('Allow', 'PUT');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const projectId = Number(
    req.body?.projectId || (await getDefaultProjectId(user)),
  );
  const fromPath = normalizeFolder(req.body?.fromPath);
  const toPath = normalizeFolder(req.body?.toPath);
  if (!Number.isFinite(projectId)) {
    res.status(400).json({ error: 'projectId is required' });
    return;
  }
  if (!toPath) {
    res.status(400).json({ error: 'toPath is required' });
    return;
  }

  const models = await components.modelRepository.findAllBy({ projectId });
  const targets = models.filter((model) => getModelFolder(model) === fromPath);

  await Promise.all(
    targets.map((model) => {
      const properties =
        typeof model.properties === 'string'
          ? JSON.parse(model.properties || '{}')
          : model.properties || {};
      return components.modelRepository.updateOne(model.id, {
        properties: JSON.stringify({ ...properties, folderPath: toPath }),
      });
    }),
  );

  res.status(200).json({ updated: targets.length });
}
