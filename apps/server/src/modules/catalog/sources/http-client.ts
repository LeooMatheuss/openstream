/** Erro de uma API externa. `retryable` indica falha transitória (limite de taxa, 5xx, rede). */
export class ExternalApiError extends Error {
  constructor(
    readonly service: string,
    message: string,
    readonly status: number | null,
    readonly retryable: boolean,
  ) {
    super(`${service}: ${message}`);
  }
}

export interface HttpClientOptions {
  service: string;
  userAgent: string;
  /** Intervalo mínimo entre requisições deste cliente (limite de taxa voluntário). */
  minIntervalMs?: number;
  timeoutMs?: number;
  /** Novas tentativas para 429/5xx/rede, respeitando Retry-After (até `maxRetryDelayMs`). */
  retries?: number;
  maxRetryDelayMs?: number;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Cliente JSON mínimo sobre `fetch`, com tempo limite, ritmo e novas tentativas. */
export class HttpJsonClient {
  private nextSlot = 0;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: HttpClientOptions) {
    this.fetchImpl = options.fetch ?? fetch;
  }

  async get<T>(url: string | URL, headers: Record<string, string> = {}): Promise<T> {
    return this.request<T>(url, { method: 'GET', headers });
  }

  /** POST com corpo JSON (ex.: consultas GraphQL). */
  async post<T>(
    url: string | URL,
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    return this.request<T>(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  private async request<T>(
    url: string | URL,
    init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string },
  ): Promise<T> {
    const headers = init.headers;
    const retries = this.options.retries ?? 2;
    for (let attempt = 0; ; attempt++) {
      await this.pace();
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method: init.method,
          ...(init.body === undefined ? {} : { body: init.body }),
          headers: {
            accept: 'application/json',
            'user-agent': this.options.userAgent,
            ...this.options.headers,
            ...headers,
          },
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (attempt < retries) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw new ExternalApiError(this.options.service, `falha de rede (${message})`, null, true);
      }

      if (response.ok) return (await response.json()) as T;

      const retryable = response.status === 429 || response.status >= 500;
      const delay = retryAfterMs(response.headers.get('retry-after')) ?? 1000 * 2 ** attempt;
      const body = await response.text().catch(() => '');
      if (retryable && attempt < retries && delay <= (this.options.maxRetryDelayMs ?? 10_000)) {
        await sleep(delay);
        continue;
      }
      throw new ExternalApiError(
        this.options.service,
        `HTTP ${response.status} ${body.slice(0, 200)}`.trim(),
        response.status,
        retryable,
      );
    }
  }

  private async pace(): Promise<void> {
    const interval = this.options.minIntervalMs ?? 0;
    if (!interval) return;
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot);
    this.nextSlot = slot + interval;
    if (slot > now) await sleep(slot - now);
  }
}

/** Converte o cabeçalho Retry-After (segundos ou data HTTP) em milissegundos. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}
