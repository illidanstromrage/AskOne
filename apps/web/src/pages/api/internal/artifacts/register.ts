import type { NextApiRequest, NextApiResponse } from 'next';
import { components } from '@/common';
import { registerBase64Artifact } from '@/server/artifacts';
import { assertInternalBearerToken } from '@/lib/internalAuth';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '32mb',
    },
  },
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    assertInternalBearerToken(req);

    const projectId = Number(req.body?.projectId);
    if (!Number.isFinite(projectId)) {
      res.status(400).json({ error: 'projectId is required' });
      return;
    }
    const contentBase64 = String(req.body?.contentBase64 || '');
    if (!contentBase64) {
      res.status(400).json({ error: 'contentBase64 is required' });
      return;
    }
    const requestedSessionId = req.body?.sessionId
      ? String(req.body.sessionId)
      : undefined;
    const session = requestedSessionId
      ? await components
          .knex('ask_plus_session')
          .where({ id: requestedSessionId, project_id: projectId })
          .first('id')
      : null;

    const artifact = await registerBase64Artifact(components.knex, {
      projectId,
      userId: req.body?.userId ? String(req.body.userId) : undefined,
      userEmail: req.body?.userEmail ? String(req.body.userEmail) : undefined,
      sessionId: session?.id,
      executionId: req.body?.executionId
        ? String(req.body.executionId)
        : undefined,
      messageId: req.body?.messageId ? String(req.body.messageId) : undefined,
      kind: String(req.body?.kind || 'output'),
      filename: String(req.body?.filename || 'artifact'),
      mimeType: String(req.body?.mimeType || 'application/octet-stream'),
      contentBase64,
      metadata:
        req.body?.metadata && typeof req.body.metadata === 'object'
          ? {
              ...req.body.metadata,
              requestedSessionId:
                requestedSessionId && !session?.id
                  ? requestedSessionId
                  : req.body.metadata.requestedSessionId,
            }
          : {},
    });

    res.status(200).json({
      artifactId: artifact.id,
      id: artifact.id,
      filename: artifact.filename,
      kind: artifact.kind,
      mimeType: artifact.mimeType,
      size: artifact.size,
      downloadUrl: `/api/artifacts/${artifact.id}`,
      storageBackend: artifact.storageBackend,
    });
  } catch (error: any) {
    res.status(error.statusCode || 500).json({
      error: error.message || String(error),
    });
  }
}
