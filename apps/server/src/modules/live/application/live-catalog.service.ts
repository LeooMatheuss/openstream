import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { License } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { Viewer } from '../../identity/application/viewer.service.js';
import { LicenseCheck } from '../../licensing/application/license-check.service.js';

export interface ChannelProgram {
  title: string;
  subtitle: string | null;
  description: string | null;
  category: string | null;
  rating: string | null;
  startsAt: Date;
  endsAt: Date;
}

const MAX_GUIDE_HOURS = 24;
const FAVORITES_LIMIT = 200;

type ChannelRow = {
  id: string;
  name: string;
  description: string | null;
  logo_key: string | null;
  category: string;
  country: string;
  language: string;
  maturity_rating_id: string | null;
  health: string;
};

/**
 * Canais para quem assiste. Um canal aparece se estiver publicado, tiver licença válida agora e
 * respeitar a classificação indicativa do perfil (sem classificação, não aparece em perfil com
 * limite). Canais fora do ar continuam visíveis, marcados como indisponíveis.
 */
@Injectable()
export class LiveCatalog {
  private readonly apiBase: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly licenses: LicenseCheck,
  ) {
    this.apiBase = config.API_PUBLIC_URL.replace(/\/$/, '');
  }

  async list(viewer: Viewer, filters: { q?: string; category?: string } = {}) {
    const rows = await this.visibleQuery(viewer)
      .$if(Boolean(filters.category), (qb) => qb.where('c.category', '=', filters.category!))
      .$if(Boolean(filters.q), (qb) =>
        qb.where(
          sql<boolean>`(c.name ILIKE ${`%${escapeLike(filters.q!)}%`} OR similarity(c.name, ${filters.q!}) > 0.3)`,
        ),
      )
      .execute();
    const visible = await this.licensed(rows);
    const [favorites, programs] = await Promise.all([
      this.favoriteIds(
        viewer,
        visible.map((c) => c.id),
      ),
      this.nowAndNext(visible.map((c) => c.id)),
    ]);
    return visible
      .map((c) => ({
        ...this.card(c),
        favorite: favorites.has(c.id),
        now: programs.get(c.id)?.now ?? null,
        next: programs.get(c.id)?.next ?? null,
      }))
      .sort(
        (a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'pt-BR'),
      );
  }

  async detail(viewer: Viewer, id: string) {
    const { channel, license } = await this.visible(viewer, id);
    const [favorites, schedule] = await Promise.all([
      this.favoriteIds(viewer, [id]),
      this.db
        .selectFrom('channel_programs')
        .select(['title', 'subtitle', 'description', 'category', 'rating', 'starts_at', 'ends_at'])
        .where('channel_id', '=', id)
        .where('ends_at', '>', new Date())
        .where('starts_at', '<', sql<Date>`now() + interval '24 hours'`)
        .orderBy('starts_at')
        .execute(),
    ]);
    const programs = schedule.map(program);
    const now = new Date();
    const current = programs.find((p) => p.startsAt <= now && p.endsAt > now) ?? null;
    return {
      ...this.card(channel),
      description: channel.description,
      favorite: favorites.has(id),
      now: current,
      next: programs.find((p) => p.startsAt > now) ?? null,
      schedule: programs,
      license: {
        kind: license.kind,
        ccVariant: license.cc_variant,
        attribution: license.attribution,
        sourceUrl: license.source_url,
      },
    };
  }

  /** Grade: canais visíveis com os programas de uma janela (até 24 h). */
  async guide(viewer: Viewer, from: Date, hours: number) {
    const span = Math.min(Math.max(hours, 1), MAX_GUIDE_HOURS);
    const to = new Date(from.getTime() + span * 3_600_000);
    const visible = await this.licensed(await this.visibleQuery(viewer).execute());
    const ids = visible.map((c) => c.id);
    const [favorites, rows] = await Promise.all([
      this.favoriteIds(viewer, ids),
      ids.length
        ? this.db
            .selectFrom('channel_programs')
            .select([
              'channel_id',
              'title',
              'subtitle',
              'description',
              'category',
              'rating',
              'starts_at',
              'ends_at',
            ])
            .where('channel_id', 'in', ids)
            .where('ends_at', '>', from)
            .where('starts_at', '<', to)
            .orderBy('starts_at')
            .execute()
        : [],
    ]);
    const byChannel = new Map<string, ChannelProgram[]>();
    for (const r of rows) {
      const list = byChannel.get(r.channel_id) ?? [];
      list.push(program(r));
      byChannel.set(r.channel_id, list);
    }
    return {
      from,
      to,
      channels: visible
        .map((c) => ({
          ...this.card(c),
          favorite: favorites.has(c.id),
          programs: byChannel.get(c.id) ?? [],
        }))
        .sort(
          (a, b) =>
            Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'pt-BR'),
        ),
    };
  }

  /** Fileira "Ao vivo agora" da home: canais no ar, favoritos primeiro. */
  async onAirNow(viewer: Viewer, limit = 20) {
    const channels = await this.list(viewer);
    return channels.filter((c) => c.health === 'online' || c.health === 'unstable').slice(0, limit);
  }

  /** Canal e licença para iniciar a reprodução (usado pelo módulo de reprodução). */
  async forPlayback(
    viewer: Viewer,
    id: string,
  ): Promise<{ id: string; name: string; logoUrl: string | null; license: License }> {
    const { channel, license } = await this.visible(viewer, id);
    return { id: channel.id, name: channel.name, logoUrl: this.logoUrl(channel), license };
  }

  /** O canal ainda pode tocar? (Checagem a cada batimento.) */
  async stillOnAir(channelId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('live_channels')
      .select('status')
      .where('id', '=', channelId)
      .executeTakeFirst();
    return row?.status === 'published';
  }

  async addFavorite(viewer: Viewer, channelId: string) {
    await this.visible(viewer, channelId);
    const { count } = await this.db
      .selectFrom('profile_favorite_channels')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .where('profile_id', '=', viewer.profileId)
      .executeTakeFirstOrThrow();
    if (Number(count) >= FAVORITES_LIMIT) {
      throw new AppError(
        HttpStatus.CONFLICT,
        'FAVORITES_FULL',
        `Você já tem ${FAVORITES_LIMIT} canais favoritos.`,
      );
    }
    await this.db
      .insertInto('profile_favorite_channels')
      .values({ profile_id: viewer.profileId, channel_id: channelId })
      .onConflict((oc) => oc.doNothing())
      .execute();
  }

  async removeFavorite(viewer: Viewer, channelId: string) {
    await this.db
      .deleteFrom('profile_favorite_channels')
      .where('profile_id', '=', viewer.profileId)
      .where('channel_id', '=', channelId)
      .execute();
  }

  private async visible(viewer: Viewer, id: string) {
    const channel = await this.visibleQuery(viewer).where('c.id', '=', id).executeTakeFirst();
    if (!channel) throw Errors.notFound('Canal não encontrado.');
    const license = (await this.licenses.playableChannelLicenses([id])).get(id);
    if (!license) throw Errors.notFound('Canal não encontrado.');
    return { channel, license };
  }

  private visibleQuery(viewer: Viewer) {
    return this.db
      .selectFrom('live_channels as c')
      .leftJoin('maturity_ratings as m', 'm.id', 'c.maturity_rating_id')
      .select([
        'c.id',
        'c.name',
        'c.description',
        'c.logo_key',
        'c.category',
        'c.country',
        'c.language',
        'c.maturity_rating_id',
        'c.health',
      ])
      .where('c.status', '=', 'published')
      .$if(viewer.maxAge !== null, (qb) =>
        qb.where('m.min_age', 'is not', null).where('m.min_age', '<=', viewer.maxAge!),
      );
  }

  private async licensed<T extends { id: string }>(rows: T[]): Promise<T[]> {
    const playable = await this.licenses.playableChannelLicenses(rows.map((r) => r.id));
    return rows.filter((r) => playable.has(r.id));
  }

  private async favoriteIds(viewer: Viewer, ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.db
      .selectFrom('profile_favorite_channels')
      .select('channel_id')
      .where('profile_id', '=', viewer.profileId)
      .where('channel_id', 'in', ids)
      .execute();
    return new Set(rows.map((r) => r.channel_id));
  }

  private async nowAndNext(ids: string[]) {
    const result = new Map<string, { now: ChannelProgram | null; next: ChannelProgram | null }>();
    if (!ids.length) return result;
    const rows = await this.db
      .selectFrom('channel_programs')
      .select([
        'channel_id',
        'title',
        'subtitle',
        'description',
        'category',
        'rating',
        'starts_at',
        'ends_at',
      ])
      .where('channel_id', 'in', ids)
      .where('ends_at', '>', new Date())
      .where('starts_at', '<', sql<Date>`now() + interval '12 hours'`)
      .orderBy('starts_at')
      .execute();
    const now = new Date();
    for (const r of rows) {
      const entry = result.get(r.channel_id) ?? { now: null, next: null };
      if (r.starts_at <= now && !entry.now) entry.now = program(r);
      else if (r.starts_at > now && !entry.next) entry.next = program(r);
      result.set(r.channel_id, entry);
    }
    return result;
  }

  private logoUrl(c: { id: string; logo_key: string | null }) {
    return c.logo_key
      ? `${this.apiBase}/v1/live/channels/${c.id}/logo?v=${c.logo_key.split('/').pop()}`
      : null;
  }

  private card(c: ChannelRow) {
    return {
      id: c.id,
      name: c.name,
      logoUrl: this.logoUrl(c),
      category: c.category,
      country: c.country,
      language: c.language,
      maturityRatingId: c.maturity_rating_id,
      health: c.health,
    };
  }
}

function program(r: {
  title: string;
  subtitle: string | null;
  description: string | null;
  category: string | null;
  rating: string | null;
  starts_at: Date;
  ends_at: Date;
}): ChannelProgram {
  return {
    title: r.title,
    subtitle: r.subtitle,
    description: r.description,
    category: r.category,
    rating: r.rating,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
  };
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
