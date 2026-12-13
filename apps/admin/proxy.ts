import { buildCsp, CATALOG_IMAGE_SOURCES, createNonce } from '@openstream/ui/csp';
import { NextResponse, type NextRequest } from 'next/server';

/** Sem indício de sessão, qualquer página do painel leva à entrada. As permissões são verificadas pela API. */
export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has('os_auth');
  const isLogin = request.nextUrl.pathname.startsWith('/entrar');
  if (!hasSession && !isLogin) return NextResponse.redirect(new URL('/entrar', request.url));
  if (request.nextUrl.pathname === '/')
    return NextResponse.redirect(new URL('/painel', request.url));

  // CSP com nonce por requisição (ADR 0028).
  const csp = buildCsp({
    nonce: createNonce(),
    apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000',
    imageSources: CATALOG_IMAGE_SOURCES,
    development: process.env.NODE_ENV === 'development',
  });
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: ['/((?!_next/|favicon.ico).*)'],
};
