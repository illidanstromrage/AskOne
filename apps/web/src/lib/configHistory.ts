import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import { clearPlatformConfigValueCache } from '@/lib/platformConfig';

export type ConfigHistoryInput = {
  namespace: string;
  key: string;
  action: 'upsert' | 'delete' | 'rollback' | string;
  actorId?: string;
  workspaceId?: string;
  projectId?: string | number;
  previousValue?: Record<string, any> | null;
  nextValue?: Record<string, any> | null;
  metadata?: Record<string, any>;
};

const HISTORY_NAMESPACE = 'config_history';

const metadataHeaders = () => {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
};

const historyKey = (namespace: string, key: string, createdAt: string) =>
  Buffer.from(`${namespace}:${key}:${createdAt}`).toString('base64url');

const safeObject = (value: any) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : null;

export async function readPlatformConfigValue(
  namespace: string,
  key: string,
): Promise<Record<string, any> | null> {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) return null;
  try {
    const response = await axios.get(
      `${config.wrenMetadataEndpoint}/v1/config/${namespace}/${encodeURIComponent(key)}`,
      { headers: metadataHeaders(), timeout: 5000 },
    );
    return response.data?.value || {};
  } catch (error: any) {
    if (error.response?.status === 404) return null;
    throw error;
  }
}

export async function writePlatformConfigValue(
  namespace: string,
  key: string,
  value: Record<string, any>,
) {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) {
    throw new Error('Metadata service is not configured');
  }
  const response = await axios.put(
    `${config.wrenMetadataEndpoint}/v1/config/${namespace}/${encodeURIComponent(key)}`,
    { namespace, key, value },
    { headers: metadataHeaders(), timeout: 5000 },
  );
  clearPlatformConfigValueCache(namespace, key);
  return response.data;
}

export async function recordConfigHistory(input: ConfigHistoryInput) {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) return null;
  const createdAt = new Date().toISOString();
  const id = historyKey(input.namespace, input.key, createdAt);
  const value = {
    id,
    namespace: input.namespace,
    key: input.key,
    action: input.action,
    actorId: input.actorId || '',
    workspaceId: input.workspaceId || '',
    projectId:
      input.projectId === undefined ? '' : String(input.projectId || ''),
    previousValue: safeObject(input.previousValue),
    nextValue: safeObject(input.nextValue),
    metadata: input.metadata || {},
    createdAt,
  };
  try {
    return await writePlatformConfigValue(HISTORY_NAMESPACE, id, value);
  } catch (error) {
    console.warn('Failed to record config history', error);
    return null;
  }
}

export async function getConfigHistoryItem(id: string) {
  return readPlatformConfigValue(HISTORY_NAMESPACE, id);
}

export async function listConfigHistory({
  namespace,
  key,
  limit = 100,
}: {
  namespace?: string;
  key?: string;
  limit?: number;
} = {}) {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) return [];
  let response;
  try {
    response = await axios.get(
      `${config.wrenMetadataEndpoint}/v1/config/${HISTORY_NAMESPACE}`,
      { headers: metadataHeaders(), timeout: 5000 },
    );
  } catch (error: any) {
    if (error.response?.status === 404) return [];
    throw error;
  }
  return (response.data?.items || [])
    .map((item: any) => item.value || item)
    .filter((item: any) => !namespace || item.namespace === namespace)
    .filter((item: any) => !key || item.key === key)
    .sort((left: any, right: any) =>
      String(right.createdAt || '').localeCompare(String(left.createdAt || '')),
    )
    .slice(0, Math.min(Math.max(Number(limit) || 100, 1), 500));
}
