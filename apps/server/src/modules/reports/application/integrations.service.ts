import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { SearchClient } from '../../../platform/search/search.client.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { MediaMtx } from '../../live/application/mediamtx.client.js';

export type IntegrationState = 'ok' | 'degraded' | 'down' | 'not_configured';

export interface LastRun {
  kind: string;
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  error: string | null;
}

export interface Integration {
  key: string;
  state: IntegrationState;
  /** Endereço sem credenciais (nunca o token ou a senha). */
  endpoint: string | null;
  detail: string | null;
  lastRun: LastRun | null;
}

const withoutCredentials = (raw: string): string | null => {
  try {
    const url = new URL(raw);
    return `${url.protocol}//${url.host}${url.pathname === '/' ? '' : url.pathname}`;
  } catch {
    return null;
  }
};

/**
 * Saúde das integrações, somente leitura (credenciais ficam nas variáveis de ambiente). Serviços
 * internos são consultados na hora; fontes externas não (evita gastar a cota delas a cada visita):
 * o estado vem da última sincronização registrada.
 */
@Injectable()
export class IntegrationsService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly search: SearchClient,
    private readonly storage: ObjectStorage,
    private readonly mediaMtx: MediaMtx,
  ) {}

  async list(): Promise<Integration[]> {
    const [runs, searchOk, storageOk, mtx, mail] = await Promise.all([
      this.lastRuns(),
      this.search.healthy(),
      this.storage.healthy(),
      this.mediaMtx
        .listPaths()
        .then((paths) => ({ ok: true, paths: paths.size }))
        .catch(() => ({ ok: false, paths: 0 })),
      this.db
        .selectFrom('outbox_events')
        .select([
          sql<string>`count(*) FILTER (WHERE processed_at IS NULL AND failed_at IS NULL)`.as(
            'pending',
          ),
          sql<string>`count(*) FILTER (WHERE failed_at > now() - interval '7 days')`.as('failed'),
          sql<Date | null>`max(processed_at)`.as('last_sent'),
        ])
        .where('type', '=', 'mail.send')
        .executeTakeFirstOrThrow(),
    ]);
    const fromRun = (
      key: string,
      kinds: string[],
      endpoint: string,
      configured = true,
    ): Integration => {
      const run =
        kinds
          .map((k) => runs.get(k))
          .filter(Boolean)
          .sort((a, b) => +b!.startedAt - +a!.startedAt)[0] ?? null;
      const state: IntegrationState = !configured
        ? 'not_configured'
        : !run || run.status === 'running'
          ? 'ok'
          : run.status === 'failed'
            ? 'degraded'
            : 'ok';
      return {
        key,
        state,
        endpoint: withoutCredentials(endpoint),
        detail: run ? null : 'Nenhuma sincronização registrada.',
        lastRun: run,
      };
    };
    const failed = Number(mail.failed);
    const pending = Number(mail.pending);
    return [
      fromRun(
        'tmdb',
        ['tmdb-reference', 'tmdb-lists', 'tmdb-changes'],
        this.config.TMDB_API_URL,
        Boolean(this.config.TMDB_API_TOKEN),
      ),
      fromRun('wikidata', ['wikidata'], this.config.WIKIDATA_SPARQL_URL),
      fromRun('internet_archive', ['internet-archive'], this.config.INTERNET_ARCHIVE_URL),
      {
        ...fromRun('search', ['search-reindex'], this.config.SEARCH_URL),
        state: searchOk ? 'ok' : 'down',
        detail: null,
      },
      {
        key: 'storage',
        state: storageOk ? 'ok' : 'down',
        endpoint: withoutCredentials(this.config.S3_ENDPOINT),
        detail: `Bucket ${this.config.S3_BUCKET}`,
        lastRun: null,
      },
      {
        key: 'smtp',
        state: failed > 0 ? 'degraded' : 'ok',
        endpoint: withoutCredentials(this.config.SMTP_URL),
        detail: `${pending} na fila, ${failed} com falha em 7 dias${mail.last_sent ? `, último envio ${mail.last_sent.toISOString()}` : ''}`,
        lastRun: null,
      },
      {
        key: 'mediamtx',
        state: mtx.ok ? 'ok' : 'down',
        endpoint: withoutCredentials(this.config.MEDIAMTX_API_URL),
        detail: mtx.ok ? `${mtx.paths} caminho(s) ativo(s)` : null,
        lastRun: null,
      },
    ];
  }

  private async lastRuns(): Promise<Map<string, LastRun>> {
    const rows = await this.db
      .selectFrom('sync_runs')
      .distinctOn('kind')
      .select(['kind', 'status', 'started_at', 'finished_at', 'error'])
      .orderBy('kind')
      .orderBy('started_at', 'desc')
      .execute();
    return new Map(
      rows.map((r) => [
        r.kind,
        {
          kind: r.kind,
          status: r.status,
          startedAt: r.started_at,
          finishedAt: r.finished_at,
          error: r.error,
        },
      ]),
    );
  }
}
