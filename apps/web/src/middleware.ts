import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

const SESSION_COOKIE_NAMES = ['askone_session', 'wren_session'];

const PUBLIC_PATHS = [
  '/login',
  '/api/auth/login',
  '/api/config',
  '/favicon.ico',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/images/askone-icon.png',
];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const hasSession = SESSION_COOKIE_NAMES.some((name) =>
    Boolean(req.cookies.get(name)?.value),
  );
  if (!hasSession) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

function isPublicPath(pathname: string) {
  return (
    PUBLIC_PATHS.includes(pathname) ||
    pathname.startsWith('/api/mcp/') ||
    pathname.startsWith('/api/internal/mcp/') ||
    pathname.startsWith('/api/internal/artifacts/') ||
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/static/') ||
    pathname.startsWith('/images/')
  );
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
