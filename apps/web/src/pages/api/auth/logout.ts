import type { NextApiRequest, NextApiResponse } from 'next';
import { clearSessionCookie, getSessionFromRequest } from '@/lib/auth';
import { logAuthDiagnostic } from '@/lib/authDiagnostics';

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = getSessionFromRequest(req);
  clearSessionCookie(res);
  logAuthDiagnostic({
    action: 'logout',
    status: 'success',
    email: user?.email,
    userId: user?.userId,
    roles: user?.roles,
    projectId: user?.currentProjectId,
    req,
  });
  res.status(200).json({ ok: true });
}
