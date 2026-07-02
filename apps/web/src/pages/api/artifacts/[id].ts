import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import { components } from '@/common';
import { getSessionFromRequest } from '@/lib/auth';
import { canAccessProject } from '@/lib/projects';
import { getArtifactById, getArtifactPath } from '@/server/artifacts';
import { assertInternalBearerToken, readBearerToken } from '@/lib/internalAuth';

const encodeFilename = (filename: string) =>
  encodeURIComponent(filename).replace(/['()]/g, escape);

const fallbackFilename = (filename: string) =>
  String(filename || 'artifact')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_')
    .slice(0, 180) || 'artifact';

const sameIdentity = (left?: string, right?: string) =>
  Boolean(
    left && right && String(left).toLowerCase() === String(right).toLowerCase(),
  );

const canReadArtifactByVisibility = (user: any, artifact: any) => {
  const visibility = String(artifact?.visibility || 'project').toLowerCase();
  if (visibility === 'project') return true;
  if ((user?.roles || []).includes('admin')) return true;
  return (
    sameIdentity(user?.userId, artifact?.userId) ||
    sameIdentity(user?.email, artifact?.userEmail)
  );
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  const hasInternalToken = Boolean(readBearerToken(req));

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const id = String(req.query.id || '');
  const artifact = await getArtifactById(components.knex, id);
  if (!artifact || artifact.status !== 'READY') {
    res.status(404).json({ error: 'Artifact not found' });
    return;
  }

  if (hasInternalToken) {
    try {
      assertInternalBearerToken(req);
    } catch (error: any) {
      res.status(error.statusCode || 401).json({ error: error.message });
      return;
    }
  } else {
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!(await canAccessProject(user, Number(artifact.projectId)))) {
      res.status(403).json({ error: 'No permission to access this artifact' });
      return;
    }
    if (!canReadArtifactByVisibility(user, artifact)) {
      res.status(403).json({ error: 'No permission to access this artifact' });
      return;
    }
  }

  const filePath = getArtifactPath(artifact);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Artifact file not found' });
    return;
  }

  res.setHeader('Content-Type', artifact.mimeType);
  res.setHeader('Content-Length', String(artifact.size));
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${fallbackFilename(
      artifact.filename,
    )}"; filename*=UTF-8''${encodeFilename(artifact.filename)}`,
  );

  fs.createReadStream(filePath).pipe(res);
}
