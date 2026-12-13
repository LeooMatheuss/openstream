import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { AppConfig } from '../platform/config/config.js';
import type { Db } from '../platform/database/database.js';
import type { DemoEntityType } from '../platform/database/schema.js';
import type { RequestMeta } from '../platform/http/request-meta.js';
import type { ObjectStorage } from '../platform/storage/object-storage.js';
import { normalizeTitle } from '../modules/catalog/domain/normalize.js';
import type { TitleImporter } from '../modules/catalog/application/title-importer.service.js';
import type { PasswordHasher } from '../modules/identity/application/password-hasher.js';
import type { ProfileService } from '../modules/identity/application/profile.service.js';
import type { LicenseService } from '../modules/licensing/application/license.service.js';
import type { ChannelService } from '../modules/live/application/channel.service.js';
import type { MediaService } from '../modules/media/application/media.service.js';
import { PART_SIZE } from '../modules/media/application/media-fetch.js';
import { removeTitlesAndChannels, removeUsers } from '../maintenance/removal.js';
import { DEMO_CHANNEL, DEMO_FILMS, type DemoFilm } from './demo-catalog.js';

export interface DemoDeps {
  db: Db;
  config: AppConfig;
  storage: ObjectStorage;
  hasher: PasswordHasher;
  profiles: ProfileService;
  importer: TitleImporter;
  licenses: LicenseService;
  media: MediaService;
  channels: ChannelService;
}

/** Vídeo dos títulos: o do Internet Archive (importado pelo worker) ou um arquivo local. */
export type DemoVideo = { kind: 'archive' } | { kind: 'file'; path: string };

export const DEMO_ACCOUNTS = {
  viewer: { email: 'demo.espectador@exemplo.org', name: 'Espectador', roles: ['viewer'] },
  curator: { email: 'demo.curadoria@exemplo.org', name: 'Curadoria', roles: ['viewer', 'admin'] },
  reviewer: { email: 'demo.revisao@exemplo.org', name: 'Revisão', roles: ['viewer', 'admin'] },
} as const;

export class DemoAlreadySeededError extends Error {
  constructor() {
    super('A demonstração já está carregada. Rode demo:clean antes de carregar de novo.');
  }
}

const META: RequestMeta = { ip: null, userAgent: 'openstream-cli demo', requestId: null };
const KIDS_RATING = 'BR-L';

/**
 * Instância de demonstração (ADR 0033): contas, curtas de domínio público com licença aprovada em
 * quatro olhos e vídeo, e um canal ao vivo com guia. Usa os mesmos serviços do painel, com auditoria;
 * tudo o que cria fica marcado em `demo_records` para `clean` remover exatamente isso.
 */
export class DemoService {
  constructor(private readonly deps: DemoDeps) {}

  async isSeeded(): Promise<boolean> {
    const row = await this.deps.db
      .selectFrom('demo_records')
      .select('entity_id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async seed(options: { password: string; video: DemoVideo; log?: (line: string) => void }) {
    const log = options.log ?? (() => undefined);
    if (await this.isSeeded()) throw new DemoAlreadySeededError();

    const accounts = await this.createAccounts(options.password);
    log(
      `Contas criadas: ${Object.values(DEMO_ACCOUNTS)
        .map((a) => a.email)
        .join(', ')}`,
    );

    const titles: { id: string; film: DemoFilm }[] = [];
    for (const film of DEMO_FILMS) {
      const id = await this.createTitle(film);
      await this.approvedLicense(
        accounts,
        { titleId: id },
        {
          kind: 'public_domain',
          licensor: 'Domínio público',
          sourceUrl: `${this.deps.config.INTERNET_ARCHIVE_URL.replace(/\/$/, '')}/details/${film.identifier}`,
          // Lei 9.610/98, art. 44: 70 anos a partir de 1º de janeiro do ano seguinte à publicação.
          validFrom: `${film.year + 71}-01-01`,
          notes: `Publicado em ${film.year}: domínio público no Brasil (Lei 9.610/98, art. 44) e nos EUA. Item do Internet Archive com a licença declarada ${film.licenseUrl}.`,
        },
      );
      await this.addVideo(accounts.curator, id, film, options.video);
      titles.push({ id, film });
      log(`Título: ${film.pt.title} (${film.year})`);
    }

    const channelId = await this.createChannel(accounts);
    log(`Canal ao vivo: ${DEMO_CHANNEL.name} (envie o sinal com demo:live)`);

    await this.deps.db
      .insertInto('audit_logs')
      .values({
        actor_user_id: null,
        action: 'demo.seeded',
        entity_type: 'system',
        entity_id: null,
        metadata: JSON.stringify({ titles: titles.length, channelId, video: options.video.kind }),
      })
      .execute();
    return { accounts, titleIds: titles.map((t) => t.id), channelId };
  }

  /** Estado dos vídeos da demonstração, para acompanhar a conversão no worker. */
  async mediaStatus() {
    return this.deps.db
      .selectFrom('media_assets as m')
      .innerJoin('demo_records as d', (join) =>
        join.onRef('d.entity_id', '=', 'm.title_id').on('d.entity_type', '=', 'title'),
      )
      .select(['m.title_id as titleId', 'm.status', 'm.progress', 'm.error'])
      .execute();
  }

  /** Gera uma nova chave de envio para o canal e devolve o endereço SRT de publicação. */
  async liveIngest(): Promise<{ channelId: string; srtUrl: string }> {
    const channelId = (await this.records('channel'))[0];
    const curator = await this.accountId(DEMO_ACCOUNTS.curator.email);
    if (!channelId || !curator) {
      throw new Error('A demonstração não está carregada: rode demo:seed antes.');
    }
    const { srtUrl } = await this.deps.channels.rotateStreamKey(curator, channelId, META);
    return { channelId, srtUrl };
  }

  /** Remove tudo o que a demonstração criou, pela marca em `demo_records`. */
  async clean() {
    const [titleIds, channelIds, userIds] = await Promise.all([
      this.records('title'),
      this.records('channel'),
      this.records('user'),
    ]);
    const { prefixes, users } = await this.deps.db.transaction().execute(async (trx) => {
      const prefixes = await removeTitlesAndChannels(trx, { titleIds, channelIds });
      const users = await removeUsers(trx, userIds);
      await trx.deleteFrom('demo_records').execute();
      await trx
        .insertInto('audit_logs')
        .values({
          actor_user_id: null,
          action: 'demo.cleaned',
          entity_type: 'system',
          entity_id: null,
          metadata: JSON.stringify({ titles: titleIds.length, channels: channelIds.length, users }),
        })
        .execute();
      return { prefixes, users };
    });
    for (const prefix of prefixes) await this.deps.storage.deletePrefix(prefix);
    return { titles: titleIds.length, channels: channelIds.length, users };
  }

  // ---------- Etapas ----------

  private async createAccounts(password: string) {
    const hash = await this.deps.hasher.hash(password);
    const ids = await this.deps.db.transaction().execute(async (trx) => {
      const result = {} as Record<keyof typeof DEMO_ACCOUNTS, string>;
      for (const [key, account] of Object.entries(DEMO_ACCOUNTS) as [
        keyof typeof DEMO_ACCOUNTS,
        (typeof DEMO_ACCOUNTS)[keyof typeof DEMO_ACCOUNTS],
      ][]) {
        const { id } = await trx
          .insertInto('users')
          .values({
            email: account.email,
            password_hash: hash,
            display_name: account.name,
            email_verified_at: new Date(),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('user_roles')
          .columns(['user_id', 'role_id'])
          .expression((eb) =>
            eb
              .selectFrom('roles')
              .select([eb.val(id).as('user_id'), 'id'])
              .where('key', 'in', [...account.roles]),
          )
          .execute();
        await trx.insertInto('profiles').values({ user_id: id, name: account.name }).execute();
        await this.mark(trx, 'user', id);
        result[key] = id;
      }
      return result;
    });
    // Perfil infantil pelo serviço do app (regra de classificação máxima, auditoria).
    await this.deps.profiles.create(
      ids.viewer,
      { name: 'Crianças', isKids: true, maxMaturityRatingId: KIDS_RATING },
      META,
    );
    return ids;
  }

  private async createTitle(film: DemoFilm): Promise<string> {
    return this.deps.db.transaction().execute(async (trx) => {
      const id = await this.deps.importer.createFromArchive(
        {
          identifier: film.identifier,
          title: film.originalTitle,
          year: film.year,
          licenseUrl: film.licenseUrl,
          description: film.en.overview,
          runtimeMinutes: film.runtimeMinutes,
          language: film.language,
        },
        trx,
      );
      // Filmes mudos e animações sem violência: livres para todos os públicos (ClassInd L).
      await trx
        .updateTable('titles')
        .set({ maturity_rating_id: KIDS_RATING })
        .where('id', '=', id)
        .execute();
      for (const [locale, text] of [
        ['pt-BR', film.pt],
        ['en-US', film.en],
      ] as const) {
        await trx
          .insertInto('title_localizations')
          .values({
            title_id: id,
            locale,
            title: text.title,
            normalized_title: normalizeTitle(text.title),
            overview: text.overview,
            tagline: null,
          })
          .onConflict((oc) =>
            oc.columns(['title_id', 'locale']).doUpdateSet({
              title: text.title,
              normalized_title: normalizeTitle(text.title),
              overview: text.overview,
            }),
          )
          .execute();
      }
      await this.mark(trx, 'title', id);
      return id;
    });
  }

  /** Cadastro pela curadoria, envio para revisão e aprovação por outra pessoa (quatro olhos). */
  private async approvedLicense(
    accounts: { curator: string; reviewer: string },
    subject: { titleId?: string; channelId?: string },
    terms: {
      kind: 'public_domain' | 'own_production';
      licensor: string;
      sourceUrl: string;
      validFrom: string;
      notes: string;
    },
  ) {
    const { licenses } = this.deps;
    const draft = await licenses.create(
      accounts.curator,
      subject,
      {
        ...terms,
        territories: ['BR', 'US'],
        allowsStreaming: true,
        allowsHosting: true,
        allowsPublicPerformance: true,
      },
      META,
    );
    await licenses.submit(accounts.curator, draft.id, META);
    await licenses.review(accounts.reviewer, draft.id, 'approve', undefined, META);
  }

  private async addVideo(curator: string, titleId: string, film: DemoFilm, video: DemoVideo) {
    const { media } = this.deps;
    if (video.kind === 'archive') {
      await media.importFromArchive(curator, { titleId }, film.identifier, META);
      return;
    }
    // Sem internet: o mesmo caminho do envio pelo painel, em partes.
    const { size } = await stat(video.path);
    const { asset } = await media.createUpload(
      curator,
      { titleId },
      { name: basename(video.path), sizeBytes: size },
      META,
    );
    let partNumber = 1;
    for await (const chunk of createReadStream(video.path, { highWaterMark: PART_SIZE })) {
      await media.uploadPart(asset.id, partNumber++, chunk as Buffer);
    }
    await media.completeUpload(curator, asset.id, META);
  }

  private async createChannel(accounts: { curator: string; reviewer: string }) {
    const { channels } = this.deps;
    const channel = await channels.create(
      accounts.curator,
      {
        name: DEMO_CHANNEL.name,
        description: DEMO_CHANNEL.description,
        category: 'education',
        country: this.deps.config.CATALOG_REGION,
        language: 'pt',
        maturityRatingId: KIDS_RATING,
        sourceKind: 'push',
        epgChannelId: DEMO_CHANNEL.epgChannelId,
      },
      META,
    );
    await this.mark(this.deps.db, 'channel', channel.id);
    await this.approvedLicense(
      accounts,
      { channelId: channel.id },
      {
        kind: 'own_production',
        licensor: 'Projeto Open Stream',
        sourceUrl: 'https://github.com/LeooMatheuss/openstream',
        validFrom: '2026-01-01',
        notes: 'Sinal de teste gerado pelo próprio Open Stream (comando demo:live).',
      },
    );
    await channels.rotateStreamKey(accounts.curator, channel.id, META);
    await channels.publish(accounts.curator, channel.id, META);
    await channels.importGuide(accounts.curator, channel.id, Buffer.from(guideXml()), META);
    return channel.id;
  }

  // ---------- Apoio ----------

  private async mark(db: Pick<Db, 'insertInto'>, type: DemoEntityType, id: string) {
    await db.insertInto('demo_records').values({ entity_type: type, entity_id: id }).execute();
  }

  private async records(type: DemoEntityType): Promise<string[]> {
    const rows = await this.deps.db
      .selectFrom('demo_records')
      .select('entity_id')
      .where('entity_type', '=', type)
      .orderBy('created_at')
      .execute();
    return rows.map((r) => r.entity_id);
  }

  private async accountId(email: string): Promise<string | undefined> {
    const row = await this.deps.db
      .selectFrom('users')
      .innerJoin('demo_records as d', (join) =>
        join.onRef('d.entity_id', '=', 'users.id').on('d.entity_type', '=', 'user'),
      )
      .select('users.id')
      .where('users.email', '=', email)
      .executeTakeFirst();
    return row?.id;
  }
}

/** Guia XMLTV das próximas 24 horas, em blocos de 30 minutos a partir da última meia hora. */
export function guideXml(now = new Date()): string {
  const slot = 30 * 60_000;
  const start = Math.floor(now.getTime() / slot) * slot;
  const fmt = (ms: number) =>
    `${new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14)} +0000`;
  const programmes = Array.from({ length: 48 }, (_, i) => {
    const title = DEMO_CHANNEL.programs[i % DEMO_CHANNEL.programs.length]!;
    return `  <programme start="${fmt(start + i * slot)}" stop="${fmt(start + (i + 1) * slot)}" channel="${DEMO_CHANNEL.epgChannelId}"><title lang="pt">${title}</title><desc lang="pt">Programação de demonstração do Open Stream.</desc></programme>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<tv generator-info-name="openstream-demo">
  <channel id="${DEMO_CHANNEL.epgChannelId}"><display-name>${DEMO_CHANNEL.name}</display-name></channel>
${programmes.join('\n')}
</tv>
`;
}
