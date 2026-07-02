import axios from 'axios';
import { getConfig } from '@/apollo/server/config';

export async function fetchBootstrapStatus() {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) {
    return {
      initialized: true,
      defaultWorkspaceId: 'default',
      defaultLocale: 'zh-CN',
      completedSteps: [],
    };
  }
  const response = await axios.get(
    `${config.wrenMetadataEndpoint}/v1/bootstrap/status`,
    {
      headers: metadataHeaders(),
      timeout: 5000,
    },
  );
  return response.data;
}

export async function bootstrapPlatform(payload: {
  workspaceId: string;
  workspaceName: string;
  adminEmail: string;
  adminDisplayName: string;
  defaultLocale: string;
}) {
  const config = getConfig();
  if (!config.wrenMetadataEndpoint) {
    throw new Error('WREN_METADATA_ENDPOINT is not configured');
  }
  const response = await axios.post(
    `${config.wrenMetadataEndpoint}/v1/bootstrap`,
    payload,
    {
      headers: metadataHeaders(),
      timeout: 10000,
    },
  );
  return response.data;
}

function metadataHeaders() {
  const config = getConfig();
  return config.wrenMetadataServiceToken
    ? { Authorization: `Bearer ${config.wrenMetadataServiceToken}` }
    : {};
}
