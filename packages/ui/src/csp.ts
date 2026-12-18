/**
 * Política de segurança de conteúdo (CSP) do site e do painel (ADR 0028). Scripts só com o nonce da
 * requisição ('strict-dynamic': o que eles carregarem herda a confiança); nada de eval em produção.
 */
export interface CspOptions {
  nonce: string;
  /** Endereço público da API: chamadas, manifestos e segmentos de vídeo. */
  apiUrl: string;
  /** Origens extras de imagens (pôsteres do TMDB e do Internet Archive). */
  imageSources?: readonly string[];
  /** Origens que podem aparecer em <iframe> (trailers, ADR 0036). Sem elas, nenhum iframe. */
  frameSources?: readonly string[];
  development?: boolean;
}

/** Imagens de catálogo servidas por fontes externas autorizadas (ADR 0013). */
export const CATALOG_IMAGE_SOURCES = [
  'https://image.tmdb.org',
  'https://archive.org',
  // As capas do Internet Archive redirecionam para os servidores ia*.us.archive.org.
  'https://*.archive.org',
] as const;

/**
 * Players de trailer (ADR 0036): o YouTube no domínio sem cookies e o player do Vimeo. O iframe só é
 * criado quando a pessoa clica para assistir.
 */
export const TRAILER_FRAME_SOURCES = [
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
] as const;

export function buildCsp({
  nonce,
  apiUrl,
  imageSources = [],
  frameSources = [],
  development = false,
}: CspOptions) {
  const api = new URL(apiUrl).origin;
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      // Em desenvolvimento o React usa eval para reconstruir pilhas de erro.
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    // Em desenvolvimento o Next injeta <style> sem nonce (recarga rápida e overlay de erros). Com um
    // nonce presente o navegador ignora 'unsafe-inline', por isso o nonce só vale em produção.
    'style-src': ["'self'", development ? "'unsafe-inline'" : `'nonce-${nonce}'`],
    // Atributos style="" (posição de barras e menus do player); não executam código.
    'style-src-attr': ["'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', api, ...imageSources],
    'media-src': ["'self'", 'blob:', api],
    'connect-src': ["'self'", api, ...(development ? ['ws:'] : [])],
    'font-src': ["'self'"],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'frame-src': frameSources.length ? [...frameSources] : ["'none'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const policy = Object.entries(directives)
    .map(([name, values]) => `${name} ${[...new Set(values)].join(' ')}`)
    .join('; ');
  // Instância em HTTPS: qualquer endereço http:// esquecido é pedido por HTTPS.
  return api.startsWith('https:') ? `${policy}; upgrade-insecure-requests` : policy;
}

/** Nonce de 128 bits em base64, novo a cada requisição. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
