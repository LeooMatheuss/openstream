import { NextResponse, type NextRequest } from 'next/server';

/** Cookie indicador de sessão emitido pela API (não contém credenciais). */
const SESSION_HINT = 'os_auth';
const PROTECTED = [
  '/perfis',
  '/conta',
  '/navegar',
  '/buscar',
  '/titulo',
  '/pessoa',
  '/assistir',
  '/minha-lista',
  '/historico',
  '/ao-vivo',
];
const GUEST_ONLY = ['/entrar', '/cadastro'];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = request.cookies.has(SESSION_HINT);

  if (!hasSession && PROTECTED.some((p) => pathname.startsWith(p))) {
    const url = new URL('/entrar', request.url);
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
  if (hasSession && (pathname === '/' || GUEST_ONLY.some((p) => pathname.startsWith(p)))) {
    return NextResponse.redirect(new URL('/perfis', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/perfis/:path*',
    '/conta/:path*',
    '/navegar/:path*',
    '/buscar/:path*',
    '/titulo/:path*',
    '/pessoa/:path*',
    '/assistir/:path*',
    '/minha-lista/:path*',
    '/historico/:path*',
    '/ao-vivo/:path*',
    '/entrar',
    '/cadastro',
  ],
};
