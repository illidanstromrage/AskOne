import { NextRequest } from 'next/server';
import { middleware } from './middleware';

const makeRequest = (path: string) =>
  new NextRequest(`http://localhost:3000${path}`);

describe('middleware authentication boundary', () => {
  test('returns JSON 401 for unauthenticated API requests', async () => {
    const response = middleware(makeRequest('/api/v1/knowledge/instructions'));

    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toContain('application/json');
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
  });

  test('redirects unauthenticated page requests to login', () => {
    const response = middleware(makeRequest('/settings'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/login?next=%2Fsettings',
    );
  });
});
