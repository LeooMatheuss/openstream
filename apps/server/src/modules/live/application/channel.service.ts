import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { LiveChannelStatus, LiveSourceKind } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { assertPublicUrl, OutboundBlockedError } from '../../../platform/net/safe-fetch.js';
import { detectDocumentType } from '../../../platform/storage/file-type.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { AuditService } from '../../audit/audit.service.js';
import { LicenseCheck } from '../../licensing/application/license-check.service.js';
import { mtxPath, newStreamKey, type LiveCategory } from '../domain/channel-rules.js';
import { EpgService } from './epg.service.js';
import { MediaMtx, MediaMtxError } from './mediamtx.client.js';

export const MAX_LOGO_BYTES = 1024 * 1024;
const LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export interface ChannelInput {
  name: string;
  description?: string | null;
  category: LiveCategory;
  country: string;
  language: string;
  maturityRatingId?: string | null;
  sourceKind: LiveSourceKind;
  sourceUrl?: string | null;
  epgUrl?: string | null;
  epgChannelId?: string | null;
}

export interface ChannelQuery {
  q?: string;
  status?: LiveChannelStatus;
  page: number;
  pageSize: number;
}

const conflict = (code: string, detail: string) => new AppError(HttpStatus.CONFLICT, code, detail);

/**
 * Canais ao vivo no painel (ADR 0020): cadastro, fonte (envio do parceiro ou captação de HLS
 * oficial), chave de envio, logotipo, guia, publicação e suspensão. Toda mudança é auditada.
 * Publicar exige licença aprovada e válida para o canal (o mesmo módulo de licenças dos títulos).
 */
@Injectable()
export class ChannelService {
  private readonly logger = new Logger(ChannelService.name);
  private readonly apiBase: string;
  private readonly srtUrl: string;
  private readonly rtmpUrl: string;
  private readonly allowPrivate: boolean;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly audit: AuditService,
    private readonly storage: ObjectStorage,
    private readonly licenses: LicenseCheck,
    private readonly mtx: MediaMtx,
    private readonly epg: EpgService,
  ) {
    this.apiBase = config.API_PUBLIC_URL.replace(/\/$/, '');
    this.srtUrl = config.LIVE_INGEST_SRT_URL;
    this.rtmpUrl = config.LIVE_INGEST_RTMP_URL.replace(/\/$/, '');
    this.allowPrivate = config.OUTBOUND_ALLOW_PRIVATE;
  }

  /** O nome do arquivo muda a cada envio: serve de versão para o cache do navegador. */
  logoUrl(channel: { id: string; logo_key: string | null }): string | null {
    return channel.logo_key
      ? `${this.apiBase}/v1/live/channels/${channel.id}/logo?v=${channel.logo_key.split('/').pop()}`
      : null;
  }

  async list(query: ChannelQuery) {
    const base = this.db
      .selectFrom('live_channels')
      .$if(Boolean(query.status), (qb) => qb.where('status', '=', query.status!))
      .$if(Boolean(query.q), (qb) => qb.where('name', 'ilike', `%${escapeLike(query.q!)}%`));
    const [{ total }, rows] = await Promise.all([
      base.select(({ fn }) => fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
      base
        .select([
          'id',
          'name',
          'category',
          'status',
          'source_kind',
          'health',
          'health_checked_at',
          'logo_key',
        ])
        .orderBy('name')
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize)
        .execute(),
    ]);
    const playable = await this.licenses.playableChannelLicenses(rows.map((r) => r.id));
    return {
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        status: r.status,
        sourceKind: r.source_kind,
        health: r.health,
        healthCheckedAt: r.health_checked_at,
        licensed: playable.has(r.id),
        logoUrl: this.logoUrl(r),
      })),
      total: Number(total),
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async get(id: string, db: DbExecutor = this.db) {
    const row = await db
      .selectFrom('live_channels')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row) throw Errors.notFound('Canal não encontrado.');
    const [licenseRows, playable, checks, upcoming] = await Promise.all([
      db
        .selectFrom('licenses')
        .select(['id', 'status', 'licensor', 'valid_from', 'valid_until'])
        .where('channel_id', '=', id)
        .orderBy('id', 'desc')
        .execute(),
      this.licenses.playableChannelLicenses([id], db),
      db
        .selectFrom('live_health_checks')
        .select(['checked_at', 'health', 'bitrate_kbps', 'width', 'height', 'detail'])
        .where('channel_id', '=', id)
        .orderBy('checked_at', 'desc')
        .limit(30)
        .execute(),
      db
        .selectFrom('channel_programs')
        .select(['starts_at', 'ends_at', 'title'])
        .where('channel_id', '=', id)
        .where('ends_at', '>', new Date())
        .orderBy('starts_at')
        .limit(5)
        .execute(),
    ]);
    const path = mtxPath(row.id);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      category: row.category,
      country: row.country,
      language: row.language,
      maturityRatingId: row.maturity_rating_id,
      status: row.status,
      sourceKind: row.source_kind,
      sourceUrl: row.source_url,
      hasStreamKey: row.stream_key_hash !== null,
      streamKeyRotatedAt: row.stream_key_rotated_at,
      // Endereços de envio sem a chave: ela só aparece ao ser gerada.
      ingest:
        row.source_kind === 'push'
          ? {
              srt: `${this.srtUrl}?streamid=publish:${path}:openstream:CHAVE`,
              rtmp: `${this.rtmpUrl}/${path}?user=openstream&pass=CHAVE`,
            }
          : null,
      epgUrl: row.epg_url,
      epgChannelId: row.epg_channel_id,
      epgSyncedAt: row.epg_synced_at,
      epgError: row.epg_error,
      upcoming: upcoming.map((p) => ({ startsAt: p.starts_at, endsAt: p.ends_at, title: p.title })),
      health: row.health,
      healthCheckedAt: row.health_checked_at,
      healthChangedAt: row.health_changed_at,
      videoCodec: row.video_codec,
      width: row.width,
      height: row.height,
      bitrateKbps: row.bitrate_kbps,
      logoUrl: this.logoUrl(row),
      licensed: playable.has(id),
      licenses: licenseRows.map((l) => ({
        id: l.id,
        status: l.status,
        licensor: l.licensor,
        validFrom: l.valid_from,
        validUntil: l.valid_until,
      })),
      recentChecks: checks.map((c) => ({
        checkedAt: c.checked_at,
        health: c.health,
        bitrateKbps: c.bitrate_kbps,
        width: c.width,
        height: c.height,
        detail: c.detail,
      })),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async create(actorId: string, input: ChannelInput, meta: RequestMeta) {
    const columns = await this.columns(input);
    return this.db.transaction().execute(async (trx) => {
      const { id } = await trx
        .insertInto('live_channels')
        .values({ ...columns, created_by: actorId })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.record(
        trx,
        actorId,
        'live.channel_created',
        id,
        { name: input.name, source: input.sourceKind },
        meta,
      );
      return this.get(id, trx);
    });
  }

  async update(actorId: string, id: string, input: ChannelInput, meta: RequestMeta) {
    const columns = await this.columns(input);
    const result = await this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      const sourceChanged =
        current.source_kind !== columns.source_kind || current.source_url !== columns.source_url;
      await trx
        .updateTable('live_channels')
        .set({
          ...columns,
          // Ao trocar de tipo de fonte, a chave antiga deixa de valer.
          ...(current.source_kind !== columns.source_kind
            ? { stream_key_hash: null, stream_key_rotated_at: null }
            : {}),
        })
        .where('id', '=', id)
        .execute();
      await this.record(trx, actorId, 'live.channel_updated', id, { sourceChanged }, meta);
      return { sourceChanged, detail: await this.get(id, trx) };
    });
    if (result.sourceChanged) await this.dropPath(id);
    return result.detail;
  }

  /** Gera (ou troca) a chave de envio. Quem estava enviando com a chave antiga é desconectado. */
  async rotateStreamKey(actorId: string, id: string, meta: RequestMeta) {
    const { key, hash } = newStreamKey();
    const suspended = await this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (current.source_kind !== 'push') {
        throw Errors.badRequest('CHANNEL_NOT_PUSH', 'Só canais com envio pelo parceiro têm chave.');
      }
      await trx
        .updateTable('live_channels')
        .set({ stream_key_hash: hash, stream_key_rotated_at: new Date() })
        .where('id', '=', id)
        .execute();
      await this.record(trx, actorId, 'live.stream_key_rotated', id, {}, meta);
      return current.status === 'suspended';
    });
    // Derruba quem enviava com a chave antiga e já deixa o caminho pronto para a nova: o parceiro
    // pode começar a enviar na hora, sem esperar a próxima reconciliação do worker.
    await this.dropPath(id);
    const path = mtxPath(id);
    try {
      if (!suspended) await this.mtx.addPath(path, { source: 'publisher' });
    } catch (error) {
      if (!(error instanceof MediaMtxError)) throw error;
      this.logger.warn(`Caminho do canal ${id} fica para o worker: ${error.message}`);
    }
    return {
      streamKey: key,
      srtUrl: `${this.srtUrl}?streamid=publish:${path}:openstream:${key}&pkt_size=1316`,
      rtmpUrl: `${this.rtmpUrl}/${path}?user=openstream&pass=${key}`,
    };
  }

  async publish(actorId: string, id: string, meta: RequestMeta) {
    return this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (current.status === 'published') return this.get(id, trx);
      if (current.source_kind === 'push' && !current.stream_key_hash) {
        throw conflict('CHANNEL_SOURCE_INCOMPLETE', 'Gere a chave de envio antes de publicar.');
      }
      const playable = await this.licenses.playableChannelLicenses([id], trx);
      if (!playable.has(id)) {
        throw conflict(
          'CHANNEL_NOT_LICENSED',
          'O canal precisa de uma licença aprovada e válida, que permita a transmissão no território.',
        );
      }
      await trx
        .updateTable('live_channels')
        .set({ status: 'published' })
        .where('id', '=', id)
        .execute();
      await this.record(
        trx,
        actorId,
        'live.channel_published',
        id,
        { licenseId: playable.get(id)!.id },
        meta,
      );
      return this.get(id, trx);
    });
  }

  /** Tira do ar na hora: some do app, o sinal é derrubado e as reproduções em andamento terminam. */
  async suspend(actorId: string, id: string, reason: string, meta: RequestMeta) {
    if (!reason.trim())
      throw Errors.badRequest('SUSPEND_REASON_REQUIRED', 'Informe o motivo da suspensão.');
    const detail = await this.db.transaction().execute(async (trx) => {
      await this.lock(trx, id);
      await trx
        .updateTable('live_channels')
        .set({ status: 'suspended' })
        .where('id', '=', id)
        .execute();
      const ended = await trx
        .updateTable('playback_sessions')
        .set({ ended_at: new Date(), end_reason: 'stopped' })
        .where('channel_id', '=', id)
        .where('ended_at', 'is', null)
        .executeTakeFirst();
      await this.record(
        trx,
        actorId,
        'live.channel_suspended',
        id,
        { reason: reason.trim(), playbackSessionsEnded: Number(ended.numUpdatedRows) },
        meta,
      );
      return this.get(id, trx);
    });
    await this.dropPath(id);
    return detail;
  }

  /** Só rascunhos sem licenças (licenças são registro de autorização e não somem). */
  async remove(actorId: string, id: string, meta: RequestMeta) {
    await this.db.transaction().execute(async (trx) => {
      const current = await this.lock(trx, id);
      if (current.status !== 'draft') {
        throw conflict(
          'CHANNEL_NOT_DRAFT',
          'Só canais em rascunho podem ser excluídos; suspenda os demais.',
        );
      }
      const license = await trx
        .selectFrom('licenses')
        .select('id')
        .where('channel_id', '=', id)
        .executeTakeFirst();
      if (license)
        throw conflict(
          'CHANNEL_HAS_LICENSES',
          'O canal tem licenças registradas e não pode ser excluído.',
        );
      await trx.deleteFrom('live_channels').where('id', '=', id).execute();
      await this.record(trx, actorId, 'live.channel_deleted', id, { name: current.name }, meta);
    });
    await this.dropPath(id);
    await this.storage.deletePrefix(`channels/${id}/`).catch(() => undefined);
  }

  async setLogo(actorId: string, id: string, data: Buffer, meta: RequestMeta) {
    const type = detectDocumentType(data);
    if (!type || !LOGO_TYPES.has(type.contentType)) {
      throw Errors.badRequest('LOGO_TYPE_NOT_ALLOWED', 'Envie o logotipo em PNG, JPEG ou WebP.');
    }
    const key = `channels/${id}/logo-${randomUUID()}.${type.extension}`;
    const previous = await this.db
      .selectFrom('live_channels')
      .select('logo_key')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!previous) throw Errors.notFound('Canal não encontrado.');
    await this.storage.put(key, data, type.contentType);
    const detail = await this.db.transaction().execute(async (trx) => {
      await trx.updateTable('live_channels').set({ logo_key: key }).where('id', '=', id).execute();
      await this.record(
        trx,
        actorId,
        'live.logo_updated',
        id,
        { contentType: type.contentType, sizeBytes: data.length },
        meta,
      );
      return this.get(id, trx);
    });
    if (previous.logo_key)
      await this.storage.deletePrefix(previous.logo_key).catch(() => undefined);
    return detail;
  }

  async logo(id: string) {
    const row = await this.db
      .selectFrom('live_channels')
      .select(['logo_key', 'status'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row?.logo_key) throw Errors.notFound('Logotipo não encontrado.');
    return this.storage.get(row.logo_key);
  }

  async importGuide(actorId: string, id: string, data: Buffer, meta: RequestMeta) {
    const result = await this.epg.importFile(id, data);
    await this.record(
      this.db,
      actorId,
      'live.guide_imported',
      id,
      { source: 'file', imported: result.imported },
      meta,
    );
    return result;
  }

  async syncGuide(actorId: string, id: string, meta: RequestMeta) {
    const result = await this.epg.syncFromUrl(id);
    if ('error' in result) throw Errors.badRequest('GUIDE_FETCH_FAILED', result.error);
    await this.record(
      this.db,
      actorId,
      'live.guide_imported',
      id,
      { source: 'url', imported: result.imported },
      meta,
    );
    return result;
  }

  private async columns(input: ChannelInput) {
    const sourceUrl = input.sourceKind === 'pull' ? input.sourceUrl?.trim() || null : null;
    if (input.sourceKind === 'pull') {
      if (!sourceUrl || !sourceUrl.startsWith('https://')) {
        throw Errors.badRequest(
          'CHANNEL_SOURCE_URL_REQUIRED',
          'Informe o endereço https do HLS oficial.',
          [{ field: 'sourceUrl', messages: ['Informe o endereço https do HLS oficial.'] }],
        );
      }
      await this.publicUrl(sourceUrl, 'sourceUrl');
    }
    const epgUrl = input.epgUrl?.trim() || null;
    if (epgUrl) await this.publicUrl(epgUrl, 'epgUrl');
    if (input.maturityRatingId) {
      const rating = await this.db
        .selectFrom('maturity_ratings')
        .select('id')
        .where('id', '=', input.maturityRatingId)
        .executeTakeFirst();
      if (!rating)
        throw Errors.badRequest('INVALID_MATURITY_RATING', 'Classificação indicativa inválida.');
    }
    return {
      name: input.name.trim(),
      description: input.description?.trim() || null,
      category: input.category,
      country: input.country,
      language: input.language,
      maturity_rating_id: input.maturityRatingId || null,
      source_kind: input.sourceKind,
      source_url: sourceUrl,
      epg_url: epgUrl,
      epg_channel_id: input.epgChannelId?.trim() || null,
    };
  }

  private async publicUrl(url: string, field: string) {
    try {
      await assertPublicUrl(url, this.allowPrivate);
    } catch (error) {
      if (error instanceof OutboundBlockedError) {
        throw Errors.badRequest('URL_NOT_ALLOWED', error.message, [
          { field, messages: [error.message] },
        ]);
      }
      throw error;
    }
  }

  private async lock(trx: DbExecutor, id: string) {
    const row = await trx
      .selectFrom('live_channels')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw Errors.notFound('Canal não encontrado.');
    return row;
  }

  /** Derruba o caminho no MediaMTX; o worker recria com a configuração nova. */
  private async dropPath(id: string) {
    try {
      await this.mtx.deletePath(mtxPath(id));
    } catch (error) {
      if (!(error instanceof MediaMtxError)) throw error;
      this.logger.warn(`Não foi possível derrubar o caminho do canal ${id}: ${error.message}`);
    }
  }

  private record(
    db: DbExecutor,
    actorId: string,
    action: string,
    id: string,
    metadata: Record<string, unknown>,
    meta: RequestMeta,
  ) {
    return this.audit.record(
      { actorUserId: actorId, action, entityType: 'live_channel', entityId: id, metadata, meta },
      db,
    );
  }
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
