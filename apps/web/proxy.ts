import {
  buildCsp,
  CATALOG_IMAGE_SOURCES,
  createNonce,
  TRAILER_FRAME_SOURCES,
} from '@openstream/ui/csp';
import { NextResponse, type NextRequest } from 'next/server';

/** Cookie indicador de sessão emitido pela API (não contém credenciais). */
const SESSION_HINT = 'os_auth';
const PROTECTED = [
  '/perfis',
  '/conta',
  '/navegar',
  '/buscar',
  '/filmes',
  '/series',
  '/animes',
  '/documentarios',
  '/generos',
  '/titulo',
  '/pessoa',
  '/colecao',
  '/franquia',
  '/assistir',
  '/minha-lista',
  '/historico',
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
  return withCsp(request);
}

/** CSP com nonce por requisição (ADR 0028): o Next lê o cabeçalho e aplica o nonce aos scripts. */
function withCsp(request: NextRequest) {
  const csp = buildCsp({
    nonce: createNonce(),
    apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000',
    imageSources: CATALOG_IMAGE_SOURCES,
    frameSources: TRAILER_FRAME_SOURCES,
    development: process.env.NODE_ENV === 'development',
  });
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  // Todas as páginas; ficam de fora arquivos estáticos e o service worker.
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|.*\\.png$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
