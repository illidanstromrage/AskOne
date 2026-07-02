import type { NextApiRequest, NextApiResponse } from 'next';
import { evaluateProjectToolAccess } from '@/server/runtimeTools/projectToolAccess';
import { assertInternalBearerToken } from '@/lib/internalAuth';

const readHeader = (req: NextApiRequest, name: string) => {
  const value = req.headers[name.toLowerCase()];
  if (Array.isArray(value)) return String(value[0] || '');
  return String(value || '');
};

const readRequestUserContext = (req: NextApiRequest, args: any = {}) => ({
  userId: readHeader(req, 'x-askdata-user-id') || args.context?.userId || '',
  email:
    readHeader(req, 'x-askdata-user-email') ||
    args.context?.userEmail ||
    args.context?.email ||
    '',
  roles: (readHeader(req, 'x-askdata-user-roles') || '')
    .split(',')
    .map((role) => role.trim())
    .filter(Boolean)
    .concat(
      Array.isArray(args.context?.roles)
        ? args.context.roles.map((role: any) => String(role).trim())
        : [],
    )
    .filter(Boolean),
});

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
    const args = req.body?.arguments || {};
    const projectId = Number(args.context?.projectId || args.projectId);
    const tool = String(req.body?.tool || args.tool || '');
    if (!Number.isFinite(projectId)) {
      throw new Error('projectId is required');
    }
    if (!tool) throw new Error('tool is required');

    const result = await evaluateProjectToolAccess({
      projectId,
      tool,
      userContext: readRequestUserContext(req, args),
    });
    res.status(result.allowed ? 200 : result.statusCode || 403).json(result);
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
}
