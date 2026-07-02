import type { NextApiRequest, NextApiResponse } from 'next';
import {
  authorizeProjectExternalMcpToken,
  handleProjectExternalMcpRpcBatch,
} from '@/server/mcpExternalProxy';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '4mb',
    },
  },
};

const readHeader = (req: NextApiRequest, name: string) => {
  const value = req.headers[name.toLowerCase()];
  if (Array.isArray(value)) return String(value[0] || '');
  return String(value || '');
};

const readQuery = (req: NextApiRequest, name: string) => {
  const value = req.query[name];
  if (Array.isArray(value)) return String(value[0] || '');
  return String(value || '');
};

const getBearerToken = (req: NextApiRequest) => {
  const authorization = String(req.headers.authorization || '');
  return authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : '';
};

const readServerKey = (req: NextApiRequest) => {
  const value = req.query.serverKey;
  return Array.isArray(value) ? String(value[0] || '') : String(value || '');
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  try {
    const projectId = Number(
      req.query.projectId || readHeader(req, 'x-askdata-project-id'),
    );
    const serverKey = readServerKey(req);
    if (!Number.isFinite(projectId) || !serverKey) {
      res.status(400).json({ error: 'projectId and serverKey are required' });
      return;
    }
    const authContext = authorizeProjectExternalMcpToken({
      token: getBearerToken(req),
      projectId,
      serverKey,
    });

    if (req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(': askone external mcp proxy ready\n\n');
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const result = await handleProjectExternalMcpRpcBatch({
      projectId,
      serverKey,
      body: req.body,
      userContext: authContext.userContext,
      sessionId:
        authContext.sessionId ||
        readHeader(req, 'x-askdata-session-id') ||
        readQuery(req, 'sessionId'),
      allowedToolNames: authContext.allowedToolNames,
    });
    res.status(200).json(result);
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
}
