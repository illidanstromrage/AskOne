import {
  buildMcpServerAuthHeaders,
  toPublicAskOneToolName,
} from '@/server/projectMcpRegistry';
import { getInternalBearerToken } from '@/lib/internalAuth';
import { signMcpContextToken } from '@/server/mcpContextToken';
import { resolvePptEngineRoute } from '@/server/runtimeTools/pptEngineRouter';
import {
  filterToolIdsForCapabilityPack,
  resolveGooseCapabilityPackId,
  shouldExposeExternalMcpDirect,
  shouldExposeExternalMcpProxy,
} from '@/server/goosePlatform/capabilityPacks';
import {
  createManifestBoundary,
  gooseExtensionToolBoundaryFromManifest,
  isAllowedByManifestBoundary,
} from '@/server/capabilityCenter/manifestBoundary';
import { stripNegatedArtifactMentions } from './runtimeCapabilities';
import type { AskPlusOutputRoute } from './runtimeCapabilities';

const isPptRequest = (value: any) =>
  /\b(ppt|pptx|powerpoint)\b|演示文稿|幻灯片/i.test(String(value || ''));

const isGooseLocalExecutionMcpEnabled = () =>
  process.env.ASK_PLUS_EXECUTION_IN_GOOSE === 'true';

export const resolveAskPlusExternalMcpMode = () => {
  const value = String(process.env.ASK_PLUS_EXTERNAL_MCP_MODE || 'proxy')
    .trim()
    .toLowerCase();
  if (value === 'direct') return 'direct';
  if (['disabled', 'off', 'false', '0', 'none'].includes(value)) {
    return 'disabled';
  }
  return 'proxy';
};

export const resolveAskOneMcpUrl = () =>
  (isGooseLocalExecutionMcpEnabled()
    ? process.env.ASK_PLUS_RUNTIME_MCP_URL ||
      `http://127.0.0.1:${process.env.ASKONE_EXECUTION_MCP_PORT || '3310'}/mcp`
    : process.env.ASKONE_MCP_SERVER_URL || `http://web:3000/api/mcp/askone`
  ).replace(/\/$/, '');

const resolveExternalMcpProxyBaseUrl = () =>
  (
    process.env.ASK_PLUS_EXTERNAL_MCP_PROXY_BASE_URL ||
    process.env.ASKONE_WEB_INTERNAL_BASE_URL ||
    process.env.ASKONE_WEB_BASE_URL ||
    'http://web:3000'
  ).replace(/\/$/, '');

const buildExternalMcpProxyUrl = ({
  serverKey,
  projectId,
}: {
  serverKey: string;
  projectId: number;
}) => {
  const params = new URLSearchParams({ projectId: String(projectId) });
  return `${resolveExternalMcpProxyBaseUrl()}/api/mcp/project-external/${encodeURIComponent(
    serverKey,
  )}?${params.toString()}`;
};

export const buildNativeMcpServers = (
  payload: any,
  route?: AskPlusOutputRoute,
) => {
  if (route?.intent === 'capability' || route?.intent === 'analysis') {
    return [];
  }

  const projectId = Number(payload.projectId || payload.context?.projectId);
  const token = getInternalBearerToken();
  const mcpUrl = resolveAskOneMcpUrl();
  const projectMcp = payload.context?.projectMcp || {};
  const manifest =
    payload.context?.capabilityManifest &&
    typeof payload.context.capabilityManifest === 'object'
      ? payload.context.capabilityManifest
      : null;
  const manifestToolBoundary = createManifestBoundary(
    manifest,
    'allowedToolIds',
  );
  const manifestAskOneToolBoundary =
    gooseExtensionToolBoundaryFromManifest(manifest, 'askone') ||
    createManifestBoundary(manifest, 'askOneToolIds') ||
    manifestToolBoundary;
  const manifestRuntimeToolBoundary =
    createManifestBoundary(manifest, 'runtimeToolIds') || manifestToolBoundary;
  const manifestMcpServerBoundary = createManifestBoundary(
    manifest,
    'mcpServerKeys',
  );
  const manifestExternalMcpBoundary = createManifestBoundary(
    manifest,
    'externalMcpServerKeys',
  );
  const capabilityPack = resolveGooseCapabilityPackId(
    payload.context?.capabilityPack || payload.context?.executionMode,
  );
  const askOneToolNames = Array.isArray(projectMcp.askOneToolNames)
    ? projectMcp.askOneToolNames.filter((tool: string) =>
        isAllowedByManifestBoundary(
          String(tool || ''),
          manifestAskOneToolBoundary,
        ),
      )
    : [];
  const enabledToolIds = Array.isArray(payload.context?.enabledTools)
    ? payload.context.enabledTools
        .filter((tool: any) => tool?.enabled !== false)
        .map((tool: any) => String(tool?.toolId || ''))
        .filter((toolId: string) =>
          isAllowedByManifestBoundary(toolId, manifestRuntimeToolBoundary),
        )
    : [];
  const pptRoute = resolvePptEngineRoute({
    engine: payload.context?.pptEngine,
    enabledToolIds,
  });
  const executableArtifactQuestion = stripNegatedArtifactMentions(
    payload.question,
  );
  const routeAsPpt = isPptRequest(executableArtifactQuestion);
  const runtimeAskOneToolNames = enabledToolIds.flatMap((toolId: string) => {
    if (toolId === 'askdata.python') {
      return ['askdata.python'];
    }
    if (toolId === 'presentation.deck') {
      if (route && !routeAsPpt) return [];
      return routeAsPpt ? pptRoute.toolIds : ['presentation.deck'];
    }
    return [];
  });
  const effectiveAskOneToolNames = filterToolIdsForCapabilityPack(
    Array.from(new Set([...askOneToolNames, ...runtimeAskOneToolNames])),
    capabilityPack,
  ).filter((tool: string) =>
    isAllowedByManifestBoundary(tool, manifestToolBoundary),
  );
  const rawExternalServers = Array.isArray(projectMcp.externalServers)
    ? projectMcp.externalServers
    : [];
  const externalServers = rawExternalServers.filter((server: any) =>
    isAllowedByManifestBoundary(
      String(server.key || ''),
      manifestExternalMcpBoundary,
    ),
  );
  const enabledServers = Array.isArray(projectMcp.enabledServers)
    ? projectMcp.enabledServers.filter((server: any) =>
        isAllowedByManifestBoundary(
          String(server.key || ''),
          manifestMcpServerBoundary,
        ),
      )
    : [];
  const askOneServerKeys = enabledServers
    .filter((server: any) =>
      (server.toolNames || []).some((tool: string) =>
        askOneToolNames.includes(tool),
      ),
    )
    .map((server: any) => server.key);
  const askOneToolQuery = effectiveAskOneToolNames
    .map((tool: string) => toPublicAskOneToolName(tool))
    .filter(Boolean)
    .join(',');
  const askOneParams = new URLSearchParams({
    projectId: String(projectId),
  });
  if (askOneToolQuery) askOneParams.set('tools', askOneToolQuery);
  if (payload.userId) askOneParams.set('userId', String(payload.userId));
  if (payload.userEmail) {
    askOneParams.set('userEmail', String(payload.userEmail));
  }
  if (Array.isArray(payload.userRoles) && payload.userRoles.length) {
    askOneParams.set('roles', payload.userRoles.join(','));
  }
  const askOneUrl = `${mcpUrl}${mcpUrl.includes('?') ? '&' : '?'}${askOneParams.toString()}`;
  const askOneContextToken = signMcpContextToken({
    projectId,
    sessionId: String(payload.sessionId || ''),
    userId: payload.userId ? String(payload.userId) : undefined,
    userEmail: payload.userEmail ? String(payload.userEmail) : undefined,
    userRoles: Array.isArray(payload.userRoles) ? payload.userRoles : [],
    allowedServerKeys: askOneServerKeys.length ? askOneServerKeys : ['askone'],
    allowedTools: effectiveAskOneToolNames,
    ttlMs: Number(
      process.env.ASK_PLUS_MCP_CONTEXT_TOKEN_TTL_MS || 10 * 60 * 1000,
    ),
  });
  const askOneHeaders = [
    ...(token
      ? [
          {
            name: 'Authorization',
            value: `Bearer ${token}`,
          },
        ]
      : []),
    {
      name: 'x-askdata-context-token',
      value: askOneContextToken,
    },
    {
      name: 'x-askdata-project-id',
      value: String(projectId),
    },
    {
      name: 'x-askdata-session-id',
      value: String(payload.sessionId || ''),
    },
    {
      name: 'x-askdata-enabled-tools',
      value: effectiveAskOneToolNames.join(','),
    },
    {
      name: 'x-askdata-mcp-servers',
      value: askOneServerKeys.join(','),
    },
    ...(payload.context?.pptEngine
      ? [
          {
            name: 'x-askdata-ppt-engine',
            value: pptRoute.engine,
          },
        ]
      : []),
    ...(payload.userId
      ? [
          {
            name: 'x-askdata-user-id',
            value: String(payload.userId),
          },
        ]
      : []),
    ...(payload.userEmail
      ? [
          {
            name: 'x-askdata-user-email',
            value: String(payload.userEmail),
          },
        ]
      : []),
    ...(Array.isArray(payload.userRoles) && payload.userRoles.length
      ? [
          {
            name: 'x-askdata-user-roles',
            value: payload.userRoles.join(','),
          },
        ]
      : []),
  ];
  const askOneServer =
    effectiveAskOneToolNames.length > 0
      ? [
          {
            type: 'http',
            name: 'askone',
            url: askOneUrl,
            headers: askOneHeaders,
          },
        ]
      : [];
  const externalMcpMode = resolveAskPlusExternalMcpMode();
  const forwardedContextHeaders = [
    {
      name: 'x-askdata-project-id',
      value: String(projectId),
    },
    {
      name: 'x-askdata-session-id',
      value: String(payload.sessionId || ''),
    },
    ...(payload.userId
      ? [
          {
            name: 'x-askdata-user-id',
            value: String(payload.userId),
          },
        ]
      : []),
    ...(payload.userEmail
      ? [
          {
            name: 'x-askdata-user-email',
            value: String(payload.userEmail),
          },
        ]
      : []),
    ...(Array.isArray(payload.userRoles) && payload.userRoles.length
      ? [
          {
            name: 'x-askdata-user-roles',
            value: payload.userRoles.join(','),
          },
        ]
      : []),
  ];
  const buildExternalProxyHeaders = (server: any) => [
    {
      name: 'Authorization',
      value: `Bearer ${signMcpContextToken({
        projectId,
        sessionId: String(payload.sessionId || ''),
        userId: payload.userId ? String(payload.userId) : undefined,
        userEmail: payload.userEmail ? String(payload.userEmail) : undefined,
        userRoles: Array.isArray(payload.userRoles) ? payload.userRoles : [],
        allowedServerKeys: [String(server.key || '')].filter(Boolean),
        allowedTools: Array.isArray(server.toolNames) ? server.toolNames : [],
        ttlMs: Number(
          process.env.ASK_PLUS_MCP_CONTEXT_TOKEN_TTL_MS || 10 * 60 * 1000,
        ),
      })}`,
    },
    ...forwardedContextHeaders,
  ];
  const configuredExternalServers = shouldExposeExternalMcpDirect(
    capabilityPack,
    externalMcpMode,
  )
    ? externalServers
        .filter(
          (server: any) => server.endpoint && server.transport !== 'stdio',
        )
        .map((server: any) => ({
          type: server.transport === 'sse' ? 'sse' : 'http',
          name: server.key,
          url: server.endpoint,
          headers: [
            ...buildMcpServerAuthHeaders(server),
            ...(token
              ? [
                  {
                    name: 'x-askdata-internal-token',
                    value: `Bearer ${token}`,
                  },
                ]
              : []),
            ...forwardedContextHeaders,
          ],
        }))
    : shouldExposeExternalMcpProxy(capabilityPack, externalMcpMode)
      ? externalServers
          .filter(
            (server: any) => server.endpoint && server.transport === 'http',
          )
          .map((server: any) => ({
            type: 'http',
            name: server.key,
            url: buildExternalMcpProxyUrl({
              serverKey: server.key,
              projectId,
            }),
            headers: buildExternalProxyHeaders(server),
          }))
      : [];
  return [...askOneServer, ...configuredExternalServers];
};
