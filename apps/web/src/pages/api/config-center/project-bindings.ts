import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import {
  canManageProjectSettings,
  canManageSystemSettings,
} from '@/lib/authorization';
import { getRuntimeManagerNodes } from '@/server/askPlus/runtimePlacement';
import { clearPlatformConfigValueCache } from '@/lib/platformConfig';
import {
  normalizeProjectBinding,
  normalizeRuntimePlacementInput,
  normalizeSupersetTargetInput,
  validateRuntimePlacementNodeKeys,
} from '@/server/configCenter/projectBindingsModel';
import {
  clearConfigCenterMetadataCache,
  listDatasourceConfigsCached,
  readMetadataConfigValueCached,
} from '@/server/configCenter/metadataCache';

const metadataHeaders = () => {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
};

const getDatasourceForProject = (datasources: any[], projectId: number) =>
  datasources.find((item) => {
    const projectIds = [
      item.value?.projectId,
      ...(item.value?.projectIds || []),
    ]
      .map((value: any) => Number(value))
      .filter((value: number) => Number.isFinite(value));
    return projectIds.includes(Number(projectId));
  });

const readConfigValue = async (namespace: string, key: string) => {
  const config = getConfig();
  try {
    const response = await axios.get(
      `${config.wrenMetadataEndpoint}/v1/config/${namespace}/${encodeURIComponent(key)}`,
      { headers: metadataHeaders() },
    );
    return response.data?.value || {};
  } catch (error: any) {
    if (error.response?.status === 404) return {};
    throw error;
  }
};

const writeConfigValue = async (namespace: string, key: string, value: any) => {
  const config = getConfig();
  const response = await axios.put(
    `${config.wrenMetadataEndpoint}/v1/config/${namespace}/${encodeURIComponent(key)}`,
    { namespace, key, value },
    { headers: metadataHeaders() },
  );
  return response.data;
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

  const config = getConfig();
  if (!config.wrenMetadataEndpoint) {
    res.status(503).json({ error: 'Metadata service is not configured' });
    return;
  }

  try {
    const runtimeManagerNodes = getRuntimeManagerNodes();
    if (req.method === 'GET') {
      const projects = await components.projectRepository.findAll({
        order: 'id',
      });
      const datasources = await listDatasourceConfigsCached();
      const items = await Promise.all(
        projects.map(async (project) => {
          const value = await readMetadataConfigValueCached(
            'project',
            String(project.id),
          );
          const datasource = getDatasourceForProject(
            datasources,
            Number(project.id),
          );
          return normalizeProjectBinding({
            project,
            configValue: value,
            datasource,
            runtimeManagerNodes,
          });
        }),
      );
      if (!canManageSystemSettings(user.roles || [])) {
        const manageableItems = [];
        for (const item of items) {
          if (
            await canManageProjectSettings({
              projectId: Number(item.projectId),
              email: user.email,
              roles: user.roles || [],
            })
          ) {
            manageableItems.push(item);
          }
        }
        res.status(200).json({
          items: manageableItems,
          runtimeManagerNodes,
        });
        return;
      }
      res.status(200).json({ items, runtimeManagerNodes });
      return;
    }

    if (req.method === 'PUT') {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      if (!items.length) {
        res.status(400).json({ error: 'items is required' });
        return;
      }

      const projects = await components.projectRepository.findAll({
        order: 'id',
      });
      const projectIds = new Set(projects.map((project) => Number(project.id)));
      const normalized = items
        .filter((item: any) => projectIds.has(Number(item.projectId)))
        .map((item: any) => {
          const runtimePlacement = normalizeRuntimePlacementInput(item);
          const supersetTarget = normalizeSupersetTargetInput(item);
          return {
            projectId: Number(item.projectId),
            llmProfile: item.llmProfile || 'default_generation',
            runtimePlacement,
            supersetTarget,
          };
        });
      const unknownRuntimeNodes = validateRuntimePlacementNodeKeys(
        normalized,
        runtimeManagerNodes,
      );
      if (unknownRuntimeNodes.length) {
        res.status(400).json({
          error: `运行节点不存在或已停用：${[
            ...new Set(unknownRuntimeNodes),
          ].join(', ')}`,
        });
        return;
      }
      const denied: number[] = [];
      for (const item of normalized) {
        if (
          !(await canManageProjectSettings({
            projectId: item.projectId,
            email: user.email,
            roles: user.roles || [],
          }))
        ) {
          denied.push(item.projectId);
        }
      }
      if (denied.length) {
        res.status(403).json({
          error: `无权修改项目配置：${denied.join(', ')}`,
        });
        return;
      }

      await Promise.all(
        normalized.map(async (item) => {
          const existing = await readConfigValue(
            'project',
            String(item.projectId),
          );
          const result = await writeConfigValue(
            'project',
            String(item.projectId),
            {
              ...existing,
              llmProfile: item.llmProfile,
              runtimePlacement: item.runtimePlacement,
              superset: item.supersetTarget,
            },
          );
          clearConfigCenterMetadataCache({
            namespace: 'project',
            key: String(item.projectId),
          });
          clearPlatformConfigValueCache('project', String(item.projectId));
          return result;
        }),
      );
      res.status(200).json({ items: normalized });
      return;
    }

    res.setHeader('Allow', 'GET, PUT');
    res.status(405).json({ error: 'Method not allowed' });
  } catch (error: any) {
    res.status(error.response?.status || 502).json({
      error: error.response?.data?.detail || error.message,
    });
  }
}
