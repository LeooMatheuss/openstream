'use client';

import { ApiError, createApiClient, type Problem } from '@openstream/api-client';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export const api = createApiClient({
  baseUrl: API_URL,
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

/**
 * Envia bytes crus (documentos, partes de vídeo, legendas). O cliente tipado só serializa JSON;
 * aqui vale o mesmo cookie de sessão, com uma renovação em caso de 401.
 */
export async function sendBinary<T>(
  method: 'POST' | 'PUT',
  path: string,
  body: Blob | ArrayBuffer,
  signal?: AbortSignal,
): Promise<T> {
  const send = () =>
    fetch(`${API_URL}${path}`, {
      method,
      body,
      signal,
      credentials: 'include',
      headers: { 'content-type': 'application/octet-stream' },
    });
  let response = await send();
  if (response.status === 401) {
    const refreshed = await fetch(`${API_URL}/v1/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    if (refreshed.ok) response = await send();
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      data && typeof data === 'object' && 'code' in data
        ? (data as Problem)
        : {
            status: response.status,
            code: 'NETWORK_ERROR',
            detail: 'Falha no envio. Tente novamente.',
          },
    );
  }
  return data as T;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}
