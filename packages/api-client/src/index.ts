import createClient from 'openapi-fetch';
import type { components, paths } from './schema';

export type { paths } from './schema';
export type Schemas = components['schemas'];

/** Erro no formato application/problem+json (RFC 9457) retornado pela API. */
export interface Problem {
  status: number;
  code: string;
  detail: string;
  errors?: { field: string; messages: string[] }[];
  requestId?: string;
}

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail);
    this.name = 'ApiError';
  }

  get code() {
    return this.problem.code;
  }

  get status() {
    return this.problem.status;
  }

  /** Mensagens de validação do campo informado. */
  fieldMessages(field: string): string[] {
    return this.problem.errors?.find((e) => e.field === field)?.messages ?? [];
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Chamado quando a sessão não pode mais ser renovada (ex.: redirecionar para o login). */
  onSessionExpired?: () => void;
  fetch?: typeof globalThis.fetch;
}

const NO_REFRESH = ['/v1/auth/login', '/v1/auth/refresh', '/v1/auth/logout'];

/**
 * Cliente tipado da API para navegadores (cookies httpOnly).
 * Ao receber 401, renova a sessão uma única vez (chamadas concorrentes compartilham a renovação)
 * e repete a requisição original.
 */
export function createApiClient(options: ApiClientOptions) {
  const baseFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  let refreshing: Promise<boolean> | null = null;

  const refresh = () =>
    (refreshing ??= baseFetch(new URL('/v1/auth/refresh', options.baseUrl), {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      }));

  const fetchWithRefresh = async (input: Request): Promise<Response> => {
    const retry = input.clone();
    const response = await baseFetch(input);
    const path = new URL(input.url).pathname;
    if (response.status !== 401 || NO_REFRESH.includes(path)) return response;
    if (await refresh()) return baseFetch(retry);
    options.onSessionExpired?.();
    return response;
  };

  return createClient<paths>({
    baseUrl: options.baseUrl,
    credentials: 'include',
    fetch: fetchWithRefresh,
  });
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Retorna os dados ou lança ApiError com o problema descrito pela API. */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await call;
  if (response.ok) return data as T;
  const problem =
    error && typeof error === 'object' && 'code' in error
      ? (error as Problem)
      : {
          status: response.status,
          code: 'NETWORK_ERROR',
          detail: 'Não foi possível falar com o servidor. Tente novamente.',
        };
  throw new ApiError(problem);
}
