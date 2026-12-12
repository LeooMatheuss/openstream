'use client';

import { createApiClient } from '@openstream/api-client';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export const api = createApiClient({
  baseUrl: API_URL,
  onSessionExpired: () => {
    if (!window.location.pathname.startsWith('/entrar')) {
      window.location.assign(`/entrar?next=${encodeURIComponent(window.location.pathname)}`);
    }
  },
});

/** Lê o token enviado por e-mail no fragmento da URL (#token=...) e o remove da barra de endereço. */
export function takeTokenFromHash(): string | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const token = params.get('token');
  if (token) window.history.replaceState(null, '', window.location.pathname);
  return token;
}

/** Aceita apenas caminhos internos como destino após o login (evita redirecionamento aberto). */
export function safeNext(value: string | null, fallback = '/perfis'): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}
