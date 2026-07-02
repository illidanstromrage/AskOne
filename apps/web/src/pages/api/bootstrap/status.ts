import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest } from '@/lib/auth';
import { fetchBootstrapStatus } from '@/lib/metadataConfig';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (!getSessionFromRequest(req)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    res.status(200).json(await fetchBootstrapStatus());
  } catch (error: any) {
    res.status(502).json({ error: error.message });
  }
}
