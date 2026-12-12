'use client';

import { ApiError, createApiClient } from '@openstream/api-client';

export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000',
  onSessionExpired: () => {
    if (!window.location.pathname.startsWith('/entrar')) window.location.assign('/entrar');
  },
});

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Não foi possível concluir a operação. Verifique sua conexão e tente novamente.';
}

export const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'medium',
});
export const formatDate = (value: string | null | undefined) =>
  value ? dateTime.format(new Date(value)) : '—';
