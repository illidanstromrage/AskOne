import type { NextApiRequest, NextApiResponse } from 'next';
import { getSessionFromRequest } from '@/lib/auth';
import { canManageSystemSettings } from '@/lib/authorization';
import { recordAuditEvent } from '@/lib/audit';
import {
  getConfigHistoryItem,
  listConfigHistory,
  readPlatformConfigValue,
  recordConfigHistory,
  writePlatformConfigValue,
} from '@/lib/configHistory';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (!canManageSystemSettings(user.roles || [])) {
    res.status(403).json({ error: '仅系统管理员可以查看或回滚配置历史' });
    return;
  }

  if (req.method === 'GET') {
    try {
      const items = await listConfigHistory({
        namespace: req.query.namespace
          ? String(req.query.namespace)
          : undefined,
        key: req.query.key ? String(req.query.key) : undefined,
        limit: Number(req.query.limit) || 100,
      });
      res.status(200).json({ items });
    } catch (error: any) {
      res.status(error.response?.status || 502).json({
        error: error.response?.data?.detail || error.message,
      });
    }
    return;
  }

  if (req.method === 'POST') {
    try {
      const historyId = String(req.body?.historyId || '');
      if (!historyId) {
        res.status(400).json({ error: 'historyId is required' });
        return;
      }
      const history = await getConfigHistoryItem(historyId);
      if (!history) {
        res.status(404).json({ error: '配置历史不存在' });
        return;
      }
      const namespace = String(history.namespace || '');
      const key = String(history.key || '');
      const rollbackValue = history.previousValue;
      if (!namespace || !key || !rollbackValue) {
        res.status(400).json({ error: '该历史记录没有可回滚的配置值' });
        return;
      }
      const currentValue = await readPlatformConfigValue(namespace, key);
      const response = await writePlatformConfigValue(
        namespace,
        key,
        rollbackValue,
      );
      await recordConfigHistory({
        namespace,
        key,
        action: 'rollback',
        actorId: user.email,
        workspaceId: user.workspaceId,
        previousValue: currentValue,
        nextValue: rollbackValue,
        metadata: {
          rollbackFromHistoryId: historyId,
          roles: user.roles,
        },
      });
      await recordAuditEvent({
        eventType: 'platform_config',
        actorId: user.email,
        workspaceId: user.workspaceId,
        status: 'success',
        action: 'rollback',
        resourceType: namespace,
        resourceId: key,
        metadata: {
          historyId,
          roles: user.roles,
        },
      });
      res.status(200).json(response);
    } catch (error: any) {
      res.status(error.response?.status || 502).json({
        error: error.response?.data?.detail || error.message,
      });
    }
    return;
  }

  res.setHeader('Allow', 'GET, POST');
  res.status(405).json({ error: 'Method not allowed' });
}
