import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest } from '@/lib/auth';
import { canManageSystemSettings } from '@/lib/authorization';
import { listAuditEvents } from '@/lib/audit';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!canManageSystemSettings(user.roles || [])) {
    res.status(403).json({ error: '仅系统管理员可以查看审计日志' });
    return;
  }

  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
    const items = await listAuditEvents({
      projectId: req.query.projectId ? String(req.query.projectId) : undefined,
      eventType: req.query.eventType ? String(req.query.eventType) : undefined,
      limit,
    });
    res.status(200).json({ items });
  } catch (error: any) {
    if (error.code === 'ECONNABORTED') {
      res.status(200).json({
        items: [],
        warning: '审计服务响应超时，已降级为空列表，请稍后刷新',
      });
      return;
    }
    res.status(error.response?.status || 502).json({
      error: error.response?.data?.detail || error.message,
    });
  }
}
