import axios from 'axios';
import { getConfig } from '@/apollo/server/config';

export type AuditEventInput = {
  eventType: string;
  actorId?: string;
  workspaceId?: string;
  projectId?: string | number;
  datasourceId?: string;
  requestId?: string;
  status?: 'success' | 'failed' | 'blocked' | string;
  action: string;
  resourceType?: string;
  resourceId?: string | number;
  metadata?: Record<string, any>;
};

const metadataHeaders = () => {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
};

const scrubMetadata = (metadata: Record<string, any> = {}) => {
  const sensitiveKeys = new Set([
    'password',
    'token',
    'secret',
    'authorization',
    'accessToken',
    'clientSecret',
    'privateKey',
    'credentials',
  ]);
  return Object.entries(metadata).reduce(
    (record, [key, value]) => {
      const lowerKey = key.toLowerCase();
      record[key] = Array.from(sensitiveKeys).some((item) =>
        lowerKey.includes(item.toLowerCase()),
      )
        ? '[REDACTED]'
        : value;
      return record;
    },
    {} as Record<string, any>,
  );
};

export async function recordAuditEvent(input: AuditEventInput) {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) return null;
  try {
    const response = await axios.post(
      `${config.wrenMetadataEndpoint}/v1/audit/events`,
      {
        eventType: input.eventType,
        actorId: input.actorId,
        workspaceId: input.workspaceId,
        projectId:
          input.projectId === undefined ? undefined : String(input.projectId),
        datasourceId: input.datasourceId,
        requestId: input.requestId,
        status: input.status || 'success',
        action: input.action,
        resourceType: input.resourceType,
        resourceId:
          input.resourceId === undefined ? undefined : String(input.resourceId),
        metadata: scrubMetadata(input.metadata),
      },
      { headers: metadataHeaders(), timeout: 3000 },
    );
    return response.data;
  } catch (error) {
    console.warn('Failed to record audit event', error);
    return null;
  }
}

export async function listAuditEvents({
  projectId,
  eventType,
  limit = 100,
}: {
  projectId?: string | number;
  eventType?: string;
  limit?: number;
} = {}) {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) return [];
  const response = await axios.get(
    `${config.wrenMetadataEndpoint}/v1/audit/events`,
    {
      headers: metadataHeaders(),
      params: {
        project_id: projectId,
        event_type: eventType || undefined,
        limit,
      },
      timeout: 10000,
    },
  );
  return response.data?.items || [];
}
