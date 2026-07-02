import path from 'path';
import fs from 'fs/promises';
import { Knex } from 'knex';
import {
  inferEnterpriseArtifactKind,
  normalizeEnterpriseArtifactRef,
} from './askPlus/artifactContract';
import { sanitizePostgresText, serializePostgresJson } from './postgresSafe';
import { getRequestContext } from '@/lib/requestContext';

export type ArtifactRecord = {
  id: string;
  projectId: number;
  userId?: string;
  userEmail?: string;
  sessionId?: string;
  executionId?: string;
  messageId?: string;
  kind: string;
  filename: string;
  mimeType: string;
  size: number;
  storageBackend: string;
  storageKey: string;
  visibility: string;
  status: string;
  metadata?: Record<string, any>;
  expiresAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
};

type RegisterBase64ArtifactInput = {
  projectId: number;
  userId?: string;
  userEmail?: string;
  sessionId?: string;
  executionId?: string;
  messageId?: string;
  kind: string;
  filename: string;
  mimeType: string;
  contentBase64: string;
  metadata?: Record<string, any>;
  visibility?: string;
};

export type AttachmentProcessingMode = 'docling' | 'goose';

type ResolvedArtifactRelations = {
  sessionId?: string;
  executionId?: string;
  messageId?: string;
  metadata: Record<string, any>;
};

const newId = () =>
  `art_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const artifactRoot = () =>
  process.env.ASKDATA_ARTIFACT_DIR ||
  path.join(process.cwd(), '.tmp', 'artifacts');

const artifactParseRoot = () => path.join(artifactRoot(), '.askone-parse');

const webInternalBaseUrl = () =>
  (
    process.env.ASKONE_WEB_INTERNAL_BASE_URL ||
    process.env.ASKONE_WEB_BASE_URL ||
    process.env.NEXTAUTH_URL ||
    (process.env.NODE_ENV === 'development'
      ? 'http://127.0.0.1:3000'
      : 'http://web:3000')
  ).replace(/\/$/, '');

export const buildArtifactDownloadUrl = (artifactId: string) =>
  `${webInternalBaseUrl()}/api/artifacts/${encodeURIComponent(artifactId)}`;

export const buildArtifactDownloadHeaders = (token?: string) => {
  const context = getRequestContext();
  return {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(context.correlationId
      ? { 'x-correlation-id': context.correlationId }
      : {}),
    ...(context.requestId ? { 'x-request-id': context.requestId } : {}),
  };
};

export const normalizeAttachmentProcessingMode = (
  value: any,
): AttachmentProcessingMode =>
  String(value || '').toLowerCase() === 'docling' ? 'docling' : 'goose';

const normalizeArtifactVisibility = (input: {
  visibility?: string;
  userId?: string;
  userEmail?: string;
}) => {
  const requested = String(input.visibility || '')
    .trim()
    .toLowerCase();
  if (['project', 'user', 'private', 'session'].includes(requested)) {
    return requested;
  }
  return input.userId || input.userEmail ? 'user' : 'project';
};

const isDoclingAttachmentParserEnabled = () =>
  String(process.env.ATTACHMENT_DOCLING_ENABLED || '').toLowerCase() === 'true';

const safePathPart = (
  value: string | number | undefined,
  fallback = 'unknown',
) =>
  String(value || fallback)
    .replace(/[^a-zA-Z0-9_.-]/g, '-')
    .slice(0, 120);

const parseJson = (value: any) => {
  if (!value || typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const fromDb = (row: any): ArtifactRecord => ({
  id: row.id,
  projectId: row.project_id,
  userId: row.user_id,
  userEmail: row.user_email,
  sessionId: row.session_id,
  executionId: row.execution_id,
  messageId: row.message_id,
  kind: row.kind,
  filename: row.filename,
  mimeType: row.mime_type,
  size: row.size,
  storageBackend: row.storage_backend,
  storageKey: row.storage_key,
  visibility: row.visibility,
  status: row.status,
  metadata: parseJson(row.metadata) || {},
  expiresAt: row.expires_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toDb = (input: ArtifactRecord) => ({
  id: input.id,
  project_id: input.projectId,
  user_id: input.userId ? sanitizePostgresText(input.userId) : input.userId,
  user_email: input.userEmail
    ? sanitizePostgresText(input.userEmail)
    : input.userEmail,
  session_id: input.sessionId
    ? sanitizePostgresText(input.sessionId)
    : input.sessionId,
  execution_id: input.executionId
    ? sanitizePostgresText(input.executionId)
    : input.executionId,
  message_id: input.messageId
    ? sanitizePostgresText(input.messageId)
    : input.messageId,
  kind: sanitizePostgresText(input.kind),
  filename: sanitizePostgresText(input.filename),
  mime_type: sanitizePostgresText(input.mimeType),
  size: input.size,
  storage_backend: sanitizePostgresText(input.storageBackend),
  storage_key: sanitizePostgresText(input.storageKey),
  visibility: sanitizePostgresText(input.visibility),
  status: sanitizePostgresText(input.status),
  metadata: serializePostgresJson(input.metadata || {}),
  expires_at: input.expiresAt,
});

const resolveArtifactRelations = async (
  knex: Knex,
  input: {
    projectId: number;
    sessionId?: string;
    executionId?: string;
    messageId?: string;
    metadata?: Record<string, any>;
  },
): Promise<ResolvedArtifactRelations> => {
  const metadata = { ...(input.metadata || {}) };
  let sessionId = input.sessionId;
  let executionId = input.executionId;
  let messageId = input.messageId;

  if (sessionId) {
    const session = await knex('ask_plus_session')
      .where({ id: sessionId, project_id: input.projectId })
      .first('id');
    if (!session) {
      metadata.requestedSessionId = sessionId;
      sessionId = undefined;
    }
  }

  if (executionId) {
    const execution = await knex('ask_execution')
      .where({ id: executionId, project_id: input.projectId })
      .first('id', 'ask_plus_session_id', 'ask_plus_message_id');
    if (!execution) {
      metadata.requestedExecutionId = executionId;
      executionId = undefined;
    } else {
      sessionId = sessionId || execution.ask_plus_session_id || undefined;
      messageId = messageId || execution.ask_plus_message_id || undefined;
    }
  }

  if (messageId) {
    const message = await knex('ask_plus_message')
      .where({ id: messageId })
      .first('id', 'session_id');
    if (!message || (sessionId && message.session_id !== sessionId)) {
      metadata.requestedMessageId = messageId;
      messageId = undefined;
    } else {
      sessionId = sessionId || message.session_id || undefined;
    }
  }

  return { sessionId, executionId, messageId, metadata };
};

export const getArtifactPath = (artifact: ArtifactRecord) => {
  const resolvedRoot = path.resolve(artifactRoot());
  const resolvedPath = path.resolve(resolvedRoot, artifact.storageKey);
  if (!resolvedPath.startsWith(resolvedRoot)) {
    throw new Error('Invalid artifact storage key');
  }
  return resolvedPath;
};

const getLegacyArtifactParseResultPath = (artifactId: string) => {
  const resolvedRoot = path.resolve(artifactParseRoot());
  const resolvedPath = path.resolve(
    resolvedRoot,
    `${safePathPart(artifactId, 'artifact')}.json`,
  );
  if (!resolvedPath.startsWith(resolvedRoot)) {
    throw new Error('Invalid artifact parse result key');
  }
  return resolvedPath;
};

export const getArtifactParseResultStorageKey = (artifact: ArtifactRecord) =>
  [
    'projects',
    safePathPart(artifact.projectId),
    'users',
    safePathPart(artifact.userId || artifact.userEmail),
    'sessions',
    safePathPart(artifact.sessionId),
    'executions',
    safePathPart(artifact.executionId),
    'artifacts',
    `${safePathPart(artifact.id, 'artifact')}.json`,
  ].join('/');

const getArtifactParseResultPath = (artifact: ArtifactRecord) => {
  const resolvedRoot = path.resolve(artifactParseRoot());
  const resolvedPath = path.resolve(
    resolvedRoot,
    getArtifactParseResultStorageKey(artifact),
  );
  if (!resolvedPath.startsWith(resolvedRoot)) {
    throw new Error('Invalid artifact parse result key');
  }
  return resolvedPath;
};

export const getArtifactById = async (knex: Knex, id: string) => {
  const row = await knex('artifact').where({ id }).first();
  return row ? fromDb(row) : null;
};

export const readArtifactContentBase64 = async (artifact: ArtifactRecord) => {
  const filePath = getArtifactPath(artifact);
  const buffer = await fs.readFile(filePath);
  return buffer.toString('base64');
};

export const readArtifactParseResult = async (artifact: ArtifactRecord) => {
  const candidates = [
    getArtifactParseResultPath(artifact),
    getLegacyArtifactParseResultPath(artifact.id),
  ];
  for (const candidate of candidates) {
    try {
      const content = await fs.readFile(candidate, {
        encoding: 'utf8',
      });
      const parsed = JSON.parse(content);
      if (parsed?.artifactId === artifact.id) return parsed;
    } catch {
      // Try the next compatible location.
    }
  }
  return null;
};

const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export const waitForArtifactParseResult = async (
  artifact: ArtifactRecord,
  timeoutMs = 0,
  intervalMs = 200,
) => {
  const first = await readArtifactParseResult(artifact);
  if (timeoutMs <= 0 || ['FINISHED', 'FAILED'].includes(first?.status)) {
    return first;
  }

  const deadline = Date.now() + timeoutMs;
  let latest = first;
  while (Date.now() < deadline) {
    await sleep(Math.max(10, intervalMs));
    const parsed = await readArtifactParseResult(artifact);
    if (parsed) {
      latest = parsed;
      if (['FINISHED', 'FAILED'].includes(parsed.status)) return parsed;
    }
  }
  return latest;
};

export const requestAttachmentParse = async (artifact: ArtifactRecord) => {
  const endpoint = process.env.ATTACHMENT_PARSER_ENDPOINT;
  if (!endpoint || artifact.kind !== 'upload') return;
  if (!isDoclingAttachmentParserEnabled()) return;
  if (
    normalizeAttachmentProcessingMode(artifact.metadata?.processingMode) !==
    'docling'
  ) {
    return;
  }
  const token =
    process.env.ATTACHMENT_PARSER_TOKEN || process.env.INTERNAL_MCP_TOKEN || '';
  const url = `${endpoint.replace(/\/$/, '')}/parse`;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { 'x-askone-internal-token': token } : {}),
      },
      body: JSON.stringify({
        artifactId: artifact.id,
        filename: artifact.filename,
        mimeType: artifact.mimeType,
        projectId: artifact.projectId,
        userId: artifact.userId,
        userEmail: artifact.userEmail,
        sessionId: artifact.sessionId,
        executionId: artifact.executionId,
        messageId: artifact.messageId,
        size: artifact.size,
        artifactDownloadUrl: buildArtifactDownloadUrl(artifact.id),
        artifactDownloadHeaders: buildArtifactDownloadHeaders(token),
        storageKey: artifact.storageKey,
        parseResultStorageKey: getArtifactParseResultStorageKey(artifact),
      }),
    });
    if (!response.ok) {
      console.warn('attachment parser request failed', {
        artifactId: artifact.id,
        error: `HTTP ${response.status}`,
      });
    }
  } catch (error: any) {
    console.warn('attachment parser request failed', {
      artifactId: artifact.id,
      error: error?.message || String(error),
    });
  }
};

export const registerBase64Artifact = async (
  knex: Knex,
  input: RegisterBase64ArtifactInput,
) => {
  const relations = await resolveArtifactRelations(knex, input);
  const id = newId();
  const filename = safePathPart(input.filename, 'artifact');
  const buffer = Buffer.from(input.contentBase64 || '', 'base64');
  const storageKey = [
    'projects',
    safePathPart(input.projectId),
    'users',
    safePathPart(input.userId || input.userEmail),
    'sessions',
    safePathPart(relations.sessionId),
    'executions',
    safePathPart(relations.executionId),
    safePathPart(input.kind),
    `${id}-${filename}`,
  ].join('/');
  const record: ArtifactRecord = {
    id,
    projectId: input.projectId,
    userId: input.userId,
    userEmail: input.userEmail,
    sessionId: relations.sessionId,
    executionId: relations.executionId,
    messageId: relations.messageId,
    kind: input.kind,
    filename: sanitizePostgresText(input.filename || filename),
    mimeType: sanitizePostgresText(
      input.mimeType || 'application/octet-stream',
    ),
    size: buffer.length,
    storageBackend: 'local-fs',
    storageKey,
    visibility: normalizeArtifactVisibility(input),
    status: 'READY',
    metadata: relations.metadata,
    expiresAt: null,
  };

  const filePath = getArtifactPath(record);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, buffer);

  const [created] = await knex('artifact')
    .insert({
      ...toDb(record),
      created_at: knex.fn.now(),
      updated_at: knex.fn.now(),
    })
    .returning('*');
  return fromDb(created);
};

export const registerAttachmentArtifacts = async ({
  knex,
  projectId,
  userId,
  userEmail,
  sessionId,
  messageId,
  attachments,
}: {
  knex: Knex;
  projectId: number;
  userId?: string;
  userEmail?: string;
  sessionId: string;
  messageId: string;
  attachments: any[];
}) => {
  const registered = [];
  for (const [index, attachment] of attachments.entries()) {
    const artifact = await registerBase64Artifact(knex, {
      projectId,
      userId,
      userEmail,
      sessionId,
      messageId,
      kind: 'upload',
      filename: attachment.filename || `attachment-${index}`,
      mimeType: attachment.mimeType || 'application/octet-stream',
      contentBase64: attachment.contentBase64,
      metadata: {
        originalAttachmentId: attachment.id,
        uploadIndex: index,
        processingMode: normalizeAttachmentProcessingMode(
          attachment.processingMode,
        ),
      },
    });
    registered.push({
      id: attachment.id,
      artifactId: artifact.id,
      filename: artifact.filename,
      mimeType: artifact.mimeType,
      size: artifact.size,
      processingMode: normalizeAttachmentProcessingMode(
        artifact.metadata?.processingMode,
      ),
      downloadUrl: `/api/artifacts/${artifact.id}`,
      storageBackend: artifact.storageBackend,
    });
    void requestAttachmentParse(artifact);
  }
  return registered;
};

export const registerToolArtifacts = async ({
  knex,
  projectId,
  userId,
  userEmail,
  sessionId,
  executionId,
  messageId,
  answer,
}: {
  knex: Knex;
  projectId: number;
  userId?: string;
  userEmail?: string;
  sessionId: string;
  executionId?: string;
  messageId: string;
  answer: any;
}) => {
  const toolCalls = Array.isArray(answer?.toolCalls) ? answer.toolCalls : [];
  const registeredByKey = new Map<string, ArtifactRecord>();

  for (const [toolIndex, toolCall] of toolCalls.entries()) {
    const artifacts = toolCall?.result?.data?.artifacts || [];
    for (const [artifactIndex, artifact] of artifacts.entries()) {
      const existingArtifactId = artifact?.artifactId || artifact?.id;
      if (existingArtifactId && !artifact?.contentBase64) {
        const attached = await attachExistingArtifact(
          knex,
          existingArtifactId,
          {
            projectId,
            userId,
            userEmail,
            sessionId,
            executionId,
            messageId,
            metadata: {
              tool: toolCall.name,
              toolName: toolCall.name,
              runId: toolCall.runId,
              sessionId,
              toolIndex,
              artifactIndex,
              attachedFromToolResult: true,
            },
          },
        );
        if (attached) {
          registeredByKey.set(`${toolIndex}:${artifactIndex}`, attached);
          artifact.artifactId = attached.id;
          artifact.id = attached.id;
          artifact.downloadUrl = `/api/artifacts/${attached.id}`;
          artifact.storageBackend = attached.storageBackend;
          artifact.storageKey = attached.storageKey;
          const normalized = normalizeEnterpriseArtifactRef({
            ...artifact,
            id: attached.id,
            artifactId: attached.id,
            metadata: attached.metadata,
          });
          artifact.kind = normalized.kind;
          artifact.source = normalized.source;
          continue;
        }
      }
      if (!artifact?.contentBase64) continue;
      const registered = await registerBase64Artifact(knex, {
        projectId,
        userId,
        userEmail,
        sessionId,
        executionId,
        messageId,
        kind: artifact.kind || inferArtifactKind(artifact),
        filename: artifact.filename || `artifact-${artifactIndex}`,
        mimeType: artifact.mimeType || 'application/octet-stream',
        contentBase64: artifact.contentBase64,
        metadata: {
          tool: toolCall.name,
          toolName: toolCall.name,
          runId: toolCall.runId,
          sessionId,
          toolIndex,
          artifactIndex,
        },
      });
      registeredByKey.set(`${toolIndex}:${artifactIndex}`, registered);
      artifact.artifactId = registered.id;
      artifact.downloadUrl = `/api/artifacts/${registered.id}`;
      artifact.storageBackend = registered.storageBackend;
      artifact.storageKey = registered.storageKey;
      const normalized = normalizeEnterpriseArtifactRef({
        ...artifact,
        id: registered.id,
        artifactId: registered.id,
        metadata: registered.metadata,
      });
      artifact.kind = normalized.kind;
      artifact.source = normalized.source;
    }
  }

  return [...registeredByKey.values()];
};

export const attachExistingArtifact = async (
  knex: Knex,
  artifactId: string,
  input: {
    projectId: number;
    userId?: string;
    userEmail?: string;
    sessionId?: string;
    executionId?: string;
    messageId?: string;
    metadata?: Record<string, any>;
  },
) => {
  const artifact = await getArtifactById(knex, artifactId);
  if (!artifact || artifact.status !== 'READY') return null;
  if (Number(artifact.projectId) !== Number(input.projectId)) return null;
  const relations = await resolveArtifactRelations(knex, {
    projectId: input.projectId,
    sessionId: input.sessionId,
    executionId: input.executionId,
    messageId: input.messageId,
    metadata: input.metadata,
  });
  if (
    artifact.sessionId &&
    relations.sessionId &&
    artifact.sessionId !== relations.sessionId
  ) {
    return null;
  }
  const metadata = {
    ...(artifact.metadata || {}),
    ...(relations.metadata || {}),
  };
  await knex('artifact')
    .where({ id: artifactId })
    .update({
      user_id: input.userId || artifact.userId,
      user_email: input.userEmail || artifact.userEmail,
      session_id: relations.sessionId || artifact.sessionId,
      execution_id: relations.executionId || artifact.executionId,
      message_id: relations.messageId || artifact.messageId,
      metadata: serializePostgresJson(metadata),
      updated_at: knex.fn.now(),
    });
  return getArtifactById(knex, artifactId);
};

const inferArtifactKind = (artifact: any) => {
  return inferEnterpriseArtifactKind({
    kind: artifact?.kind,
    filename: artifact?.filename,
    mimeType: artifact?.mimeType,
  });
};
