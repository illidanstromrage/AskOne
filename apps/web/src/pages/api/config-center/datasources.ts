import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { getSessionFromRequest } from '@/lib/auth';
import { components } from '@/common';
import { canAccessProject, getDefaultProjectId } from '@/lib/projects';
import { canAccessFunctionalModule } from '@/lib/authorization';

const metadataHeaders = () => {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
};

const getDatasourceConfig = async (key: string) => {
  const config = getConfig();
  const response = await axios.get(
    `${config.wrenMetadataEndpoint}/v1/config/datasource/${encodeURIComponent(
      key,
    )}`,
    { headers: metadataHeaders() },
  );
  return response.data;
};

const assertDatasourceCanBeDeleted = async (key: string) => {
  let datasourceConfig: any = null;
  try {
    datasourceConfig = await getDatasourceConfig(key);
  } catch {
    return;
  }

  const projectIds = [
    datasourceConfig?.value?.projectId,
    ...(datasourceConfig?.value?.projectIds || []),
  ]
    .map((value: any) => Number(value))
    .filter((value: number) => Number.isFinite(value));
  const uniqueProjectIds = [...new Set(projectIds)];
  if (!uniqueProjectIds.length) return;

  for (const projectId of uniqueProjectIds) {
    const models = await components.modelRepository.findAllBy({ projectId });
    const [projectContext] = await components
      .knex('project_context')
      .select('manifest')
      .where({ project_id: String(projectId) })
      .limit(1);
    const contextModelCount = Array.isArray(projectContext?.manifest?.models)
      ? projectContext.manifest.models.length
      : 0;
    const protectedResourceCount = models.length || contextModelCount;
    if (protectedResourceCount <= 0) continue;
    const project = await components.projectRepository.findOneBy({
      id: projectId,
    });
    const projectName = project?.displayName || `项目 ${projectId}`;
    const error =
      `数据源已被 ${projectName} 使用，并且该项目下还有 ${protectedResourceCount} 个模型。` +
      '请先删除或迁移模型后再删除数据源。';
    const guardedError = new Error(error) as Error & { statusCode?: number };
    guardedError.statusCode = 409;
    throw guardedError;
  }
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
  const defaultProjectId = await getDefaultProjectId(user);
  if (
    !(await canAccessFunctionalModule({
      projectId: defaultProjectId,
      email: user.email,
      roles: user.roles || [],
      module: 'settings',
    }))
  ) {
    res.status(403).json({ error: '无权访问数据源配置' });
    return;
  }

  const config = getConfig();
  if (!config.wrenMetadataEndpoint) {
    if (req.method === 'GET') {
      res.status(200).json({ items: [] });
      return;
    }
    res.status(503).json({ error: 'Metadata service is not configured' });
    return;
  }

  try {
    if (req.method === 'POST') {
      const action = String(req.body?.action || '');
      if (action !== 'test') {
        res.status(400).json({ error: 'unsupported action' });
        return;
      }

      let datasourceConfig: any = null;
      if (req.body?.key) {
        datasourceConfig = await getDatasourceConfig(String(req.body.key));
      }
      const projectId = Number(
        req.body?.projectId ||
          datasourceConfig?.value?.projectId ||
          datasourceConfig?.value?.projectIds?.[0],
      );
      if (!Number.isFinite(projectId)) {
        res.status(400).json({ error: '该数据源缺少项目 ID，无法测试连接' });
        return;
      }
      if (!(await canAccessProject(user, projectId))) {
        res.status(403).json({ error: '无权测试该项目数据源' });
        return;
      }

      const project = await components.projectRepository.findOneBy({
        id: projectId,
      });
      if (!project) {
        res.status(404).json({ error: `项目 ${projectId} 不存在` });
        return;
      }

      const startedAt = Date.now();
      const [tables, version] = await Promise.all([
        components.projectService.getProjectDataSourceTables(project),
        components.projectService
          .getProjectDataSourceVersion(project)
          .catch(() => ''),
      ]);
      res.status(200).json({
        ok: true,
        projectId,
        datasourceKey: req.body?.key || datasourceConfig?.key || '',
        datasourceName:
          datasourceConfig?.value?.displayName || project.displayName,
        type: project.type,
        tableCount: tables.length,
        version,
        sampleTables: tables.slice(0, 8).map((table: any) => table.name),
        durationMs: Date.now() - startedAt,
      });
      return;
    }

    if (req.method === 'DELETE') {
      const key = String(req.query.key || req.body?.key || '');
      if (!key) {
        res.status(400).json({ error: 'key is required' });
        return;
      }
      await assertDatasourceCanBeDeleted(key);
      const response = await axios.delete(
        `${config.wrenMetadataEndpoint}/v1/config/datasource/${encodeURIComponent(key)}`,
        {
          headers: metadataHeaders(),
        },
      );
      res.status(200).json(response.data);
      return;
    }

    if (req.method === 'PUT') {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const item = req.body?.key
        ? { key: req.body.key, value: req.body.value || {} }
        : null;
      const targets = items.length ? items : item ? [item] : [];

      if (!targets.length) {
        res.status(400).json({ error: 'items or key/value is required' });
        return;
      }

      const updated = await Promise.all(
        targets.map((target: any) =>
          axios.put(
            `${config.wrenMetadataEndpoint}/v1/config/datasource/${encodeURIComponent(
              String(target.key),
            )}`,
            {
              namespace: 'datasource',
              key: String(target.key),
              value: target.value || {},
            },
            { headers: metadataHeaders() },
          ),
        ),
      );
      res.status(200).json({ items: updated.map((result) => result.data) });
      return;
    }

    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, POST, PUT, DELETE');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const currentProjectId = defaultProjectId;
    const currentProject = currentProjectId
      ? await components.projectRepository.findOneBy({ id: currentProjectId })
      : null;

    const response = await axios.get(
      `${config.wrenMetadataEndpoint}/v1/datasources`,
      {
        headers: metadataHeaders(),
      },
    );
    const items = (response.data?.items || []).map((item: any) => {
      const explicitProjectIds = [
        item.value?.projectId,
        ...(item.value?.projectIds || []),
      ]
        .filter((value) => value !== undefined && value !== null)
        .map((value) => Number(value));
      const isCurrent = currentProject
        ? explicitProjectIds.includes(Number(currentProject.id))
        : false;
      return { ...item, value: { ...item.value, isCurrent } };
    });
    res.status(200).json({ ...response.data, items });
  } catch (error: any) {
    res.status(error.statusCode || error.response?.status || 502).json({
      error: error.response?.data?.detail || error.message,
    });
  }
}
