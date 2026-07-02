import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest } from '@/lib/auth';
import { bootstrapPlatform } from '@/lib/metadataConfig';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const user = getSessionFromRequest(req);
  if (!user || !user.roles.includes('admin')) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  try {
    res.status(200).json(await bootstrapPlatform(req.body));
  } catch (error: any) {
    res.status(error.response?.status || 502).json({
      error: error.response?.data?.detail || error.message,
    });
  }
}
