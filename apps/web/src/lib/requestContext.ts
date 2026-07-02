import { AsyncLocalStorage } from 'async_hooks';

type RequestContext = {
  currentProjectId?: number;
  userId?: string;
  email?: string;
  roles?: string[];
  correlationId?: string;
  requestId?: string;
  method?: string;
  path?: string;
};

const requestContextStorage = new AsyncLocalStorage<RequestContext>();

export function withRequestContext<T>(
  context: RequestContext,
  callback: () => T,
) {
  return requestContextStorage.run(context, callback);
}

export function getRequestContext() {
  return requestContextStorage.getStore() || {};
}
