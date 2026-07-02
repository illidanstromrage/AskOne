import type { NextApiRequest, NextApiResponse } from 'next';
import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { clearAccessSnapshotCache } from '@/lib/accessSnapshot';
import { getSessionFromRequest, hashMemberPassword } from '@/lib/auth';
import {
  normalizeDataAccessPolicy,
  validateDataAccessPolicyConfig,
} from '@/lib/dataAccessPolicy';
import { normalizeFunctionalModules } from '@/lib/functionalModules';
import {
  canManageProjectSettings,
  canManageSystemSettings,
} from '@/lib/authorization';
import { ROLE_OPTIONS } from '@/lib/roles';
import { recordAuditEvent } from '@/lib/audit';
import {
  readPlatformConfigValue,
  recordConfigHistory,
} from '@/lib/configHistory';
import {
  normalizeProjectToolPolicyConfig,
  validateProjectToolPolicyConfig,
} from '@/server/runtimeTools/projectToolPolicyConfig';

const metadataHeaders = () => {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
};

const validRoleValues = new Set(ROLE_OPTIONS.map((role) => role.value));

const normalizeRoles = (roles: any, fallback: string[] = ['analyst']) => {
  const values = (Array.isArray(roles) ? roles : [])
    .map((role) => String(role || '').trim())
    .filter((role) => validRoleValues.has(role));
  return values.length ? Array.from(new Set(values)) : fallback;
};

const buildPreviousMemberMap = (value: any) =>
  new Map(
    (Array.isArray(value?.members) ? value.members : [])
      .map((member: any) => [
        String(member?.username || member?.email || '')
          .trim()
          .toLowerCase(),
        member,
      ])
      .filter(([username]) => Boolean(username)),
  );

const resolveMemberPasswordHash = (member: any, previousMember: any) => {
  const rawPassword =
    typeof member?.password === 'string' ? member.password : '';
  if (rawPassword) return hashMemberPassword(rawPassword);

  const incomingHash = String(member?.passwordHash || '').trim();
  if (incomingHash) return incomingHash;

  const previousHash = String(previousMember?.passwordHash || '').trim();
  if (previousHash) return previousHash;

  const previousPassword =
    typeof previousMember?.password === 'string' ? previousMember.password : '';
  return previousPassword ? hashMemberPassword(previousPassword) : '';
};

const normalizeUserConfig = (value: any, previousValue?: any) => {
  const previousMembers = buildPreviousMemberMap(previousValue);
  return {
    adminUsername: String(
      value?.adminUsername || value?.adminEmail || '',
    ).trim(),
    defaultRole: validRoleValues.has(value?.defaultRole)
      ? value.defaultRole
      : 'analyst',
    allowSelfService: Boolean(value?.allowSelfService),
    members: (Array.isArray(value?.members) ? value.members : [])
      .map((member: any) => {
        const username = String(member?.username || member?.email || '').trim();
        const previousMember = previousMembers.get(username.toLowerCase());
        const passwordHash = resolveMemberPasswordHash(member, previousMember);
        const normalizedMember: Record<string, any> = {
          username,
          displayName: String(member?.displayName || '').trim(),
          roles: normalizeRoles(member?.roles),
          projectIds: (Array.isArray(member?.projectIds)
            ? member.projectIds
            : []
          )
            .map((projectId: any) => Number(projectId))
            .filter((projectId: number) => Number.isFinite(projectId)),
          modelIds: (Array.isArray(member?.modelIds) ? member.modelIds : [])
            .map((modelId: any) => String(modelId || '').trim())
            .filter(Boolean),
          projectPermissions: (Array.isArray(member?.projectPermissions)
            ? member.projectPermissions
            : []
          )
            .map((permission: any) => ({
              projectId: Number(permission?.projectId),
              functionalModules: Array.isArray(permission?.functionalModules)
                ? normalizeFunctionalModules(permission.functionalModules)
                : [],
              modelIds: (Array.isArray(permission?.modelIds)
                ? permission.modelIds
                : []
              )
                .map((modelId: any) => String(modelId || '').trim())
                .filter(Boolean),
              llmProfile: String(permission?.llmProfile || '').trim(),
            }))
            .filter((permission: any) => Number.isFinite(permission.projectId)),
        };
        if (passwordHash) normalizedMember.passwordHash = passwordHash;
        return normalizedMember;
      })
      .filter((member: any) => member.username),
  };
};

const normalizeConfigValue = (
  namespace: string,
  key: string,
  value: any,
  previousValue?: any,
) => {
  if (namespace === 'project_tool_policy') {
    return normalizeProjectToolPolicyConfig(key, value);
  }
  if (namespace === 'permission' && key === 'default') {
    return normalizeDataAccessPolicy(value);
  }
  if (namespace === 'user' && key === 'default') {
    return normalizeUserConfig(value, previousValue);
  }
  return value || {};
};

const prepareConfigValue = async (
  namespace: string,
  key: string,
  value: any,
  previousValue?: any,
) => {
  const normalizedValue = normalizeConfigValue(
    namespace,
    key,
    value,
    previousValue,
  );
  if (namespace === 'project_tool_policy') {
    return validateProjectToolPolicyConfig(normalizedValue);
  }
  if (namespace === 'permission' && key === 'default') {
    return validateDataAccessPolicyConfig(normalizedValue);
  }
  return normalizedValue;
};

const isSensitiveConfigKey = (key: string) => {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return [
    'password',
    'passwordhash',
    'secret',
    'secretref',
    'token',
    'authorization',
    'credential',
    'privatekey',
    'apikey',
    'accesskey',
    'clientsecret',
  ].some((item) => normalized.includes(item));
};

const redactConfigValueForHistory = (value: any): any => {
  if (Array.isArray(value)) return value.map(redactConfigValueForHistory);
  if (!value || typeof value !== 'object') return value;
  return Object.entries(value).reduce(
    (record, [key, item]) => {
      record[key] = isSensitiveConfigKey(key)
        ? '[REDACTED]'
        : redactConfigValueForHistory(item);
      return record;
    },
    {} as Record<string, any>,
  );
};

const projectScopedNamespaces = new Set([
  'project',
  'project_tool_policy',
  'project_mcp',
]);

const systemScopedNamespaces = new Set([
  'permission',
  'runtime_tools',
  'user',
  'system',
  'llm',
  'datasource',
]);

const assertCanWriteConfig = async ({
  user,
  namespace,
  key,
}: {
  user: ReturnType<typeof getSessionFromRequest>;
  namespace: string;
  key: string;
}) => {
  if (!user) {
    const error = new Error('Unauthorized') as Error & { statusCode?: number };
    error.statusCode = 401;
    throw error;
  }
  if (projectScopedNamespaces.has(namespace)) {
    const projectId = Number(key);
    if (
      Number.isFinite(projectId) &&
      (await canManageProjectSettings({
        projectId,
        email: user.email,
        roles: user.roles || [],
      }))
    ) {
      return;
    }
  }
  if (
    systemScopedNamespaces.has(namespace) &&
    canManageSystemSettings(user.roles || [])
  ) {
    return;
  }
  const error = new Error('当前角色无权修改该配置') as Error & {
    statusCode?: number;
  };
  error.statusCode = 403;
  throw error;
};

const assertCanReadConfig = async ({
  user,
  namespace,
  key,
}: {
  user: ReturnType<typeof getSessionFromRequest>;
  namespace: string;
  key: string;
}) => {
  if (!user) {
    const error = new Error('Unauthorized') as Error & { statusCode?: number };
    error.statusCode = 401;
    throw error;
  }
  if (projectScopedNamespaces.has(namespace)) {
    const projectId = Number(key);
    if (
      Number.isFinite(projectId) &&
      (await canManageProjectSettings({
        projectId,
        email: user.email,
        roles: user.roles || [],
      }))
    ) {
      return;
    }
  }
  if (canManageSystemSettings(user.roles || [])) return;
  const error = new Error('当前角色无权读取该配置') as Error & {
    statusCode?: number;
  };
  error.statusCode = 403;
  throw error;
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
  const namespace = String(req.query.namespace || '');
  const key = String(req.query.key || '');

  if (!namespace || !key) {
    res.status(400).json({ error: 'namespace and key are required' });
    return;
  }

  if (req.method === 'GET') {
    try {
      await assertCanReadConfig({ user, namespace, key });
    } catch (error: any) {
      res.status(error.statusCode || 403).json({ error: error.message });
      return;
    }
  }

  if (!config.wrenMetadataEndpoint) {
    if (req.method === 'GET') {
      res.status(200).json({ namespace, key, value: {} });
      return;
    }
    res.status(503).json({ error: 'Metadata service is not configured' });
    return;
  }

  try {
    if (req.method === 'GET') {
      const response = await axios.get(
        `${config.wrenMetadataEndpoint}/v1/config/${namespace}/${key}`,
        { headers: metadataHeaders() },
      );
      res.status(200).json(response.data);
      return;
    }

    if (req.method === 'PUT') {
      await assertCanWriteConfig({ user, namespace, key });
      const previousValue = await readPlatformConfigValue(namespace, key);
      const value = await prepareConfigValue(
        namespace,
        key,
        req.body?.value || req.body || {},
        previousValue,
      );
      const response = await axios.put(
        `${config.wrenMetadataEndpoint}/v1/config/${namespace}/${key}`,
        { namespace, key, value },
        { headers: metadataHeaders() },
      );
      await recordAuditEvent({
        eventType: 'platform_config',
        actorId: user.email,
        workspaceId: user.workspaceId,
        projectId: projectScopedNamespaces.has(namespace) ? key : undefined,
        status: 'success',
        action: 'upsert',
        resourceType: namespace,
        resourceId: key,
        metadata: {
          method: req.method,
          namespace,
          key,
          roles: user.roles,
          valueKeys: Object.keys(value || {}),
        },
      });
      await recordConfigHistory({
        namespace,
        key,
        action: 'upsert',
        actorId: user.email,
        workspaceId: user.workspaceId,
        projectId: projectScopedNamespaces.has(namespace) ? key : undefined,
        previousValue: redactConfigValueForHistory(previousValue),
        nextValue: redactConfigValueForHistory(value),
        metadata: {
          roles: user.roles,
          valueKeys: Object.keys(value || {}),
        },
      });
      clearAccessSnapshotCache();
      res.status(200).json(response.data);
      return;
    }

    if (req.method === 'DELETE') {
      await assertCanWriteConfig({ user, namespace, key });
      const previousValue = await readPlatformConfigValue(namespace, key);
      const response = await axios.delete(
        `${config.wrenMetadataEndpoint}/v1/config/${namespace}/${key}`,
        { headers: metadataHeaders() },
      );
      await recordAuditEvent({
        eventType: 'platform_config',
        actorId: user.email,
        workspaceId: user.workspaceId,
        projectId: projectScopedNamespaces.has(namespace) ? key : undefined,
        status: 'success',
        action: 'delete',
        resourceType: namespace,
        resourceId: key,
        metadata: {
          method: req.method,
          namespace,
          key,
          roles: user.roles,
        },
      });
      await recordConfigHistory({
        namespace,
        key,
        action: 'delete',
        actorId: user.email,
        workspaceId: user.workspaceId,
        projectId: projectScopedNamespaces.has(namespace) ? key : undefined,
        previousValue,
        nextValue: null,
        metadata: { roles: user.roles },
      });
      clearAccessSnapshotCache();
      res.status(200).json(response.data);
      return;
    }

    res.setHeader('Allow', 'GET, PUT, DELETE');
    res.status(405).json({ error: 'Method not allowed' });
  } catch (error: any) {
    if (error.statusCode) {
      if (req.method === 'PUT' || req.method === 'DELETE') {
        await recordAuditEvent({
          eventType: 'platform_config',
          actorId: user?.email,
          workspaceId: user?.workspaceId,
          projectId: projectScopedNamespaces.has(namespace) ? key : undefined,
          status: error.statusCode === 403 ? 'blocked' : 'failed',
          action: req.method === 'PUT' ? 'upsert' : 'delete',
          resourceType: namespace,
          resourceId: key,
          metadata: {
            namespace,
            key,
            roles: user?.roles,
            error: error.message,
          },
        });
      }
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const status = error.response?.status || 502;
    if (req.method === 'GET' && status === 404) {
      res.status(200).json({ namespace, key, value: {} });
      return;
    }
    res.status(status).json({
      error: error.response?.data?.detail || error.message,
    });
  }
}
