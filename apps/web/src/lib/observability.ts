import type { NextApiRequest } from 'next';

export type RequestObservabilityContext = {
  correlationId: string;
  requestId: string;
  method?: string;
  path?: string;
};

const readHeader = (req: Pick<NextApiRequest, 'headers'>, key: string) => {
  const value = req.headers?.[key.toLowerCase()] || req.headers?.[key];
  return Array.isArray(value) ? value[0] : value;
};

export const normalizeCorrelationId = (value?: string | null) =>
  String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.:-]+/g, '-')
    .replace(/[_.:-]{2,}/g, '-')
    .replace(/^[_.:-]+|[_.:-]+$/g, '')
    .slice(0, 80);

const generateCorrelationId = () =>
  `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const requestPath = (url?: string) => {
  const raw = String(url || '');
  if (!raw) return undefined;
  return raw.split('?')[0] || raw;
};

export const buildRequestObservabilityContext = (
  req: Pick<NextApiRequest, 'headers' | 'method' | 'url'>,
): RequestObservabilityContext => {
  const requestId = normalizeCorrelationId(
    readHeader(req, 'x-request-id') || '',
  );
  const correlationId =
    normalizeCorrelationId(readHeader(req, 'x-correlation-id') || '') ||
    requestId ||
    generateCorrelationId();

  return {
    correlationId,
    requestId: requestId || correlationId,
    method: req.method,
    path: requestPath(req.url),
  };
};
