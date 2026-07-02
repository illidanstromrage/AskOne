import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { getSessionFromRequest } from '@/lib/auth';
import {
  canAccessFunctionalModule,
  canManageSystemSettings,
} from '@/lib/authorization';
import { recordAuditEvent } from '@/lib/audit';
import { getDefaultProjectId } from '@/lib/projects';
import {
  readPlatformConfigValue,
  recordConfigHistory,
} from '@/lib/configHistory';
import { clearPlatformConfigValueCache } from '@/lib/platformConfig';
import {
  listRuntimeTools,
  normalizeRuntimeToolRegistry,
} from '@/server/runtimeTools/registry';
import {
  buildPptMasterExecutionSpec,
  getPptMasterPromptCapability,
} from '@/server/runtimeTools/pptMasterAdapter';

const metadataHeaders = () => {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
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
    res.status(403).json({ error: '无权访问工具注册表' });
    return;
  }

  if (!['GET', 'PUT'].includes(req.method || '')) {
    res.setHeader('Allow', 'GET, PUT');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (req.method === 'PUT') {
    if (!canManageSystemSettings(user.roles || [])) {
      res.status(403).json({ error: '仅系统管理员可以维护工具注册表' });
      return;
    }
    const config = getConfig();
    if (!config.wrenMetadataEndpoint) {
      res.status(503).json({ error: 'Metadata service is not configured' });
      return;
    }
    try {
      const value = normalizeRuntimeToolRegistry(req.body?.value || req.body);
      const previousValue = await readPlatformConfigValue(
        'runtime_tools',
        'registry',
      );
      const response = await axios.put(
        `${config.wrenMetadataEndpoint}/v1/config/runtime_tools/registry`,
        { namespace: 'runtime_tools', key: 'registry', value },
        { headers: metadataHeaders() },
      );
      clearPlatformConfigValueCache('runtime_tools', 'registry');
      await recordAuditEvent({
        eventType: 'platform_config',
        actorId: user.email,
        workspaceId: user.workspaceId,
        status: 'success',
        action: 'upsert',
        resourceType: 'runtime_tools',
        resourceId: 'registry',
        metadata: {
          toolCount: value.tools.length,
          providerCount: value.tools.reduce(
            (count, tool) => count + tool.providers.length,
            0,
          ),
          roles: user.roles,
        },
      });
      await recordConfigHistory({
        namespace: 'runtime_tools',
        key: 'registry',
        action: 'upsert',
        actorId: user.email,
        workspaceId: user.workspaceId,
        previousValue,
        nextValue: value,
        metadata: {
          toolCount: value.tools.length,
          providerCount: value.tools.reduce(
            (count, tool) => count + tool.providers.length,
            0,
          ),
          roles: user.roles,
        },
      });
      res.status(200).json(response.data);
    } catch (error: any) {
      res.status(error.response?.status || 502).json({
        error: error.response?.data?.detail || error.message,
      });
    }
    return;
  }

  const tools = await listRuntimeTools();
  const presentationProvider =
    tools
      .find((tool) => tool.toolId === 'presentation.deck')
      ?.providers.find((provider) => provider.status === 'ACTIVE') ||
    tools.find((tool) => tool.toolId === 'presentation.deck')?.providers[0] ||
    null;

  res.status(200).json({
    items: tools,
    adapters: presentationProvider
      ? [
          {
            providerId: presentationProvider.id,
            promptCapability:
              getPptMasterPromptCapability(presentationProvider),
            executionSpecExample: buildPptMasterExecutionSpec(
              presentationProvider,
              {
                projectId: defaultProjectId,
                sessionId: 'example-session',
                title: '示例 PPT',
                sourceArtifactIds: ['artifact-id'],
              },
            ),
          },
        ]
      : [],
  });
}
