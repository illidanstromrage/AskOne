import type { SessionUser } from '@/lib/auth';
import type { UserConfig } from '@/utils/env';

type PublicConfigSource = {
  telemetryEnabled?: boolean;
  posthogApiKey?: string;
  posthogHost?: string;
  userUUID?: string;
};

export type AppContextProject = {
  id: number;
  displayName: string;
  type: string;
  catalog?: string;
  schema?: string;
  datasourceId?: string | number | null;
  llmProfile?: string;
  allowedModelIds?: Array<string | number>;
};

export type AppContextPayload = {
  user: SessionUser;
  currentProjectId?: number;
  permissions: {
    modules: string[];
    source?: string;
  };
  projects: AppContextProject[];
  config: UserConfig;
};

export const buildPublicConfigPayload = (
  config: PublicConfigSource,
): UserConfig => ({
  isTelemetryEnabled: config.telemetryEnabled || false,
  telemetryKey: config.posthogApiKey
    ? Buffer.from(config.posthogApiKey).toString('base64')
    : '',
  telemetryHost: config.posthogHost || '',
  userUUID: config.userUUID || '',
});

export const buildAppContextPayload = (input: AppContextPayload) => ({
  user: input.user,
  currentProjectId: input.currentProjectId,
  permissions: input.permissions,
  projects: input.projects.map((project) => ({
    id: project.id,
    displayName: project.displayName,
    type: project.type,
    catalog: project.catalog,
    schema: project.schema,
    datasourceId: project.datasourceId,
    llmProfile: project.llmProfile,
    allowedModelIds: project.allowedModelIds || [],
  })),
  config: input.config,
});
