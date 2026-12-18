import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

export class SearchUnavailableError extends Error {}

export interface SearchTask {
  taskUid: number;
}

export interface SearchResponse<T> {
  hits: T[];
  totalHits?: number;
  totalPages?: number;
  page?: number;
  hitsPerPage?: number;
  estimatedTotalHits?: number;
  facetDistribution?: Record<string, Record<string, number>>;
}

/**
 * Cliente mínimo da API REST do Meilisearch (ADR 0011). Só o que o catálogo usa:
 * índices, configurações, documentos e busca.
 */
@Injectable()
export class SearchClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.baseUrl = config.SEARCH_URL.replace(/\/$/, '');
    this.apiKey = config.SEARCH_API_KEY;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new SearchUnavailableError(
        `Meilisearch indisponível: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const error = new SearchUnavailableError(`Meilisearch HTTP ${response.status}: ${text}`);
      (error as Error & { status?: number }).status = response.status;
      throw error;
    }
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  }

  async healthy(): Promise<boolean> {
    try {
      await this.request('GET', '/health');
      return true;
    } catch {
      return false;
    }
  }

  /** Cria o índice se não existir e aplica as configurações (operações idempotentes). */
  async ensureIndex(uid: string, primaryKey: string, settings: Record<string, unknown>) {
    const created = await this.request<SearchTask>('POST', '/indexes', { uid, primaryKey });
    await this.waitForTask(created.taskUid, { allowFailure: true });
    const updated = await this.request<SearchTask>('PATCH', `/indexes/${uid}/settings`, settings);
    await this.waitForTask(updated.taskUid);
  }

  addDocuments(uid: string, documents: Record<string, unknown>[]) {
    return this.request<SearchTask>('POST', `/indexes/${uid}/documents`, documents);
  }

  deleteDocument(uid: string, id: string) {
    return this.request<SearchTask>(
      'DELETE',
      `/indexes/${uid}/documents/${encodeURIComponent(id)}`,
    );
  }

  deleteAllDocuments(uid: string) {
    return this.request<SearchTask>('DELETE', `/indexes/${uid}/documents`);
  }

  search<T>(uid: string, body: Record<string, unknown>) {
    return this.request<SearchResponse<T>>('POST', `/indexes/${uid}/search`, body);
  }

  /** Aguarda uma tarefa assíncrona do Meilisearch terminar. */
  async waitForTask(
    taskUid: number,
    { timeoutMs = 30_000, allowFailure = false } = {},
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const task = await this.request<{ status: string; error?: { message: string } }>(
        'GET',
        `/tasks/${taskUid}`,
      );
      if (task.status === 'succeeded') return;
      if (task.status === 'failed' || task.status === 'canceled') {
        if (allowFailure) return;
        throw new SearchUnavailableError(`Tarefa ${taskUid} falhou: ${task.error?.message ?? ''}`);
      }
      if (Date.now() > deadline)
        throw new SearchUnavailableError(`Tarefa ${taskUid} demorou demais`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

@Global()
@Module({ providers: [SearchClient], exports: [SearchClient] })
export class SearchModule {}
