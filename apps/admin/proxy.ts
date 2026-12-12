import { NextResponse, type NextRequest } from 'next/server';

/** Sem indício de sessão, qualquer página do painel leva à entrada. As permissões são verificadas pela API. */
export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has('os_auth');
  const isLogin = request.nextUrl.pathname.startsWith('/entrar');
  if (!hasSession && !isLogin) return NextResponse.redirect(new URL('/entrar', request.url));
  if (request.nextUrl.pathname === '/')
    return NextResponse.redirect(new URL('/usuarios', request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/|favicon.ico).*)'],
};
