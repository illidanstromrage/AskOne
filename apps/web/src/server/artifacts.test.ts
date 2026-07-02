import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  ArtifactRecord,
  normalizeAttachmentProcessingMode,
  readArtifactParseResult,
  registerBase64Artifact,
  requestAttachmentParse,
  waitForArtifactParseResult,
} from './artifacts';
import { withRequestContext } from '@/lib/requestContext';

const buildArtifact = (overrides: Partial<ArtifactRecord> = {}) =>
  ({
    id: 'art_test_parser',
    projectId: 23,
    userId: 'user-1',
    userEmail: 'user@example.com',
    sessionId: 'session-1',
    messageId: 'message-1',
    kind: 'upload',
    filename: 'case.pdf',
    mimeType: 'application/pdf',
    size: 128,
    storageBackend: 'local-fs',
    storageKey: 'projects/23/users/user-1/case.pdf',
    visibility: 'project',
    status: 'READY',
    metadata: {},
    ...overrides,
  }) as ArtifactRecord;

const createKnexMock = () => {
  const inserts: any[] = [];
  const knex: any = (table: string) => {
    if (table !== 'artifact') {
      throw new Error(`Unexpected table ${table}`);
    }
    return {
      insert(row: any) {
        inserts.push(row);
        return {
          returning: async () => [row],
        };
      },
    };
  };
  knex.fn = {
    now: () => new Date('2026-06-27T00:00:00.000Z'),
  };
  return { knex, inserts };
};

describe('artifact parser integration contract', () => {
  const previousEnv = process.env;
  let tmpDir = '';
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    jest.resetModules();
    process.env = { ...previousEnv };
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'askone-artifacts-'));
    process.env.ASKDATA_ARTIFACT_DIR = tmpDir;
    process.env.ATTACHMENT_PARSER_ENDPOINT = 'http://docling-parser:3400/';
    process.env.ATTACHMENT_PARSER_TOKEN = 'parser-token';
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock as any;
  });

  afterEach(async () => {
    process.env = previousEnv;
    jest.restoreAllMocks();
    await fs.rm(tmpDir, { force: true, recursive: true });
  });

  test('defaults attachment processing to Goose data analysis', () => {
    expect(normalizeAttachmentProcessingMode(undefined)).toBe('goose');
    expect(normalizeAttachmentProcessingMode('')).toBe('goose');
    expect(normalizeAttachmentProcessingMode('docling')).toBe('docling');
  });

  test('does not notify the reserved Docling parser by default', async () => {
    await requestAttachmentParse(
      buildArtifact({ metadata: { processingMode: 'docling' } }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('defaults user-owned registered artifacts to user visibility', async () => {
    const { knex, inserts } = createKnexMock();

    const artifact = await registerBase64Artifact(knex, {
      projectId: 23,
      userId: 'user-1',
      userEmail: 'user@example.com',
      kind: 'csv',
      filename: 'result.csv',
      mimeType: 'text/csv',
      contentBase64: Buffer.from('a,b\n1,2').toString('base64'),
    });

    expect(artifact.visibility).toBe('user');
    expect(inserts[0]).toMatchObject({
      project_id: 23,
      user_id: 'user-1',
      user_email: 'user@example.com',
      visibility: 'user',
    });
  });

  test('keeps system registered artifacts project visible when no owner exists', async () => {
    const { knex } = createKnexMock();

    const artifact = await registerBase64Artifact(knex, {
      projectId: 23,
      kind: 'csv',
      filename: 'shared.csv',
      mimeType: 'text/csv',
      contentBase64: Buffer.from('a,b\n1,2').toString('base64'),
    });

    expect(artifact.visibility).toBe('project');
  });

  test('notifies the independent parser only when Docling is explicitly enabled', async () => {
    process.env.ASKONE_WEB_INTERNAL_BASE_URL = 'http://web:3000';
    process.env.ATTACHMENT_DOCLING_ENABLED = 'true';
    await withRequestContext({ correlationId: 'trace-parser-1' }, () =>
      requestAttachmentParse(
        buildArtifact({ metadata: { processingMode: 'docling' } }),
      ),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'http://docling-parser:3400/parse',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'content-type': 'application/json',
          'x-askone-internal-token': 'parser-token',
        }),
      }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      artifactId: 'art_test_parser',
      filename: 'case.pdf',
      mimeType: 'application/pdf',
      projectId: 23,
      userId: 'user-1',
      userEmail: 'user@example.com',
      sessionId: 'session-1',
      messageId: 'message-1',
      size: 128,
      artifactDownloadUrl: 'http://web:3000/api/artifacts/art_test_parser',
      artifactDownloadHeaders: {
        authorization: 'Bearer parser-token',
        'x-correlation-id': 'trace-parser-1',
      },
      parseResultStorageKey:
        'projects/23/users/user-1/sessions/session-1/executions/unknown/artifacts/art_test_parser.json',
      storageKey: 'projects/23/users/user-1/case.pdf',
    });
  });

  test('does not notify parser for generated tool artifacts', async () => {
    await requestAttachmentParse(buildArtifact({ kind: 'generated' }));

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('does not notify parser for Goose data-analysis uploads', async () => {
    await requestAttachmentParse(
      buildArtifact({ metadata: { processingMode: 'goose' } }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('does not throw when parser notification fails', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.ATTACHMENT_DOCLING_ENABLED = 'true';
    fetchMock.mockRejectedValueOnce(new Error('parser down'));

    await expect(
      requestAttachmentParse(
        buildArtifact({ metadata: { processingMode: 'docling' } }),
      ),
    ).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalledWith(
      'attachment parser request failed',
      expect.objectContaining({
        artifactId: 'art_test_parser',
        error: 'parser down',
      }),
    );
  });

  test('reads a finished parse result from the session scoped parse directory', async () => {
    const artifact = buildArtifact();
    const resultDir = path.join(
      tmpDir,
      '.askone-parse/projects/23/users/user-1/sessions/session-1/executions/unknown/artifacts',
    );
    await fs.mkdir(resultDir, { recursive: true });
    await fs.writeFile(
      path.join(resultDir, `${artifact.id}.json`),
      JSON.stringify({
        artifactId: artifact.id,
        status: 'FINISHED',
        parser: 'docling',
        markdown: '# case.pdf\n\n正文',
        extracted: true,
      }),
    );

    await expect(readArtifactParseResult(artifact)).resolves.toMatchObject({
      status: 'FINISHED',
      parser: 'docling',
      markdown: expect.stringContaining('正文'),
    });
  });

  test('keeps reading legacy flat parse results for existing attachments', async () => {
    const artifact = buildArtifact();
    const resultDir = path.join(tmpDir, '.askone-parse');
    await fs.mkdir(resultDir, { recursive: true });
    await fs.writeFile(
      path.join(resultDir, `${artifact.id}.json`),
      JSON.stringify({
        artifactId: artifact.id,
        status: 'FINISHED',
        parser: 'docling',
        markdown: '# legacy ready',
        extracted: true,
      }),
    );

    await expect(readArtifactParseResult(artifact)).resolves.toMatchObject({
      status: 'FINISHED',
      markdown: '# legacy ready',
    });
  });

  test('keeps polling while parse result is queued or running', async () => {
    const artifact = buildArtifact();
    const resultDir = path.join(
      tmpDir,
      '.askone-parse/projects/23/users/user-1/sessions/session-1/executions/unknown/artifacts',
    );
    await fs.mkdir(resultDir, { recursive: true });
    await fs.writeFile(
      path.join(resultDir, `${artifact.id}.json`),
      JSON.stringify({
        artifactId: artifact.id,
        status: 'QUEUED',
        parser: 'docling',
      }),
    );

    const pending = waitForArtifactParseResult(artifact, 120, 5);
    setTimeout(async () => {
      await fs.writeFile(
        path.join(resultDir, `${artifact.id}.json`),
        JSON.stringify({
          artifactId: artifact.id,
          status: 'RUNNING',
          parser: 'docling',
        }),
      );
    }, 10);
    setTimeout(async () => {
      await fs.writeFile(
        path.join(resultDir, `${artifact.id}.json`),
        JSON.stringify({
          artifactId: artifact.id,
          status: 'FINISHED',
          parser: 'docling',
          markdown: '# ready',
          extracted: true,
        }),
      );
    }, 30);

    await expect(pending).resolves.toMatchObject({
      status: 'FINISHED',
      markdown: '# ready',
    });
  });

  test('returns latest parser progress when inline wait times out', async () => {
    const artifact = buildArtifact();
    const resultDir = path.join(
      tmpDir,
      '.askone-parse/projects/23/users/user-1/sessions/session-1/executions/unknown/artifacts',
    );
    await fs.mkdir(resultDir, { recursive: true });
    await fs.writeFile(
      path.join(resultDir, `${artifact.id}.json`),
      JSON.stringify({
        artifactId: artifact.id,
        status: 'RUNNING',
        parser: 'docling',
        progress: { stage: 'converting', message: '正在解析文档' },
      }),
    );

    await expect(waitForArtifactParseResult(artifact, 10, 2)).resolves.toEqual(
      expect.objectContaining({
        status: 'RUNNING',
        progress: expect.objectContaining({ stage: 'converting' }),
      }),
    );
  });

  test('stops waiting when the parse result is not ready', async () => {
    const startedAt = Date.now();

    await expect(
      waitForArtifactParseResult(buildArtifact(), 10, 2),
    ).resolves.toBeNull();
    expect(Date.now() - startedAt).toBeLessThan(200);
  });
});
