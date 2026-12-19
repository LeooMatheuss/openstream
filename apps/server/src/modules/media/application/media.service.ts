import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db, type DbExecutor } from '../../../platform/database/database.js';
import type { MediaAsset } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { JobsService } from '../../../platform/jobs/jobs.service.js';
import { safeFileName } from '../../../platform/storage/file-type.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { AuditService } from '../../audit/audit.service.js';
import { MAX_SUBTITLE_BYTES, toWebVtt } from '../domain/subtitles.js';
import { PART_SIZE } from './media-fetch.js';
import { MEDIA_JOBS } from './media-processor.js';

const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.mkv',
  '.mov',
  '.webm',
  '.avi',
  '.mpg',
  '.mpeg',
  '.ogv',
  '.ts',
]);

export interface MediaTarget {
  titleId: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}

const conflict = (code: string, detail: string) => new AppError(HttpStatus.CONFLICT, code, detail);

/**
 * Vídeos no painel (ADR 0016): envio em partes pela API (sem expor o S3 ao navegador), importação
 * do Internet Archive, legendas e remoção. O processamento acontece no worker (MediaProcessor).
 * Enviar ou processar não publica nada: só a licença aprovada libera a reprodução.
 */
@Injectable()
export class MediaService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly storage: ObjectStorage,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
  ) {}

  async list(titleId: string) {
    const assets = await this.db
      .selectFrom('media_assets')
      .selectAll()
      .where('title_id', '=', titleId)
      .orderBy('season_number')
      .orderBy('episode_number')
      .orderBy('id', 'desc')
      .execute();
    return this.present(assets);
  }

  async get(id: string, db: DbExecutor = this.db) {
    const asset = await db
      .selectFrom('media_assets')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!asset) throw Errors.notFound('Vídeo não encontrado.');
    return (await this.present([asset], db))[0]!;
  }

  async createUpload(
    actorId: string,
    target: MediaTarget,
    file: { name: string; sizeBytes: number },
    meta: RequestMeta,
  ) {
    await this.assertTarget(target);
    if (file.sizeBytes > this.config.MEDIA_MAX_BYTES) {
      throw Errors.badRequest('MEDIA_TOO_LARGE', 'O vídeo passa do tamanho máximo configurado.');
    }
    const ext = extname(file.name).toLowerCase();
    if (!VIDEO_EXTENSIONS.has(ext)) {
      throw Errors.badRequest(
        'MEDIA_TYPE_NOT_ALLOWED',
        `Formato não aceito. Use: ${[...VIDEO_EXTENSIONS].join(', ')}.`,
      );
    }
    const masterKey = `masters/${randomUUID()}/original${ext}`;
    const uploadId = await this.storage.createMultipart(masterKey, 'application/octet-stream');
    const id = await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .insertInto('media_assets')
        .values({
          title_id: target.titleId,
          season_number: target.seasonNumber ?? null,
          episode_number: target.episodeNumber ?? null,
          status: 'uploading',
          source: 'upload',
          original_filename: safeFileName(file.name),
          size_bytes: file.sizeBytes,
          master_key: masterKey,
          upload_id: uploadId,
          created_by: actorId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.upload_started',
          entityType: 'media_asset',
          entityId: row.id,
          metadata: { ...target, fileName: file.name, sizeBytes: file.sizeBytes },
          meta,
        },
        trx,
      );
      return row.id;
    });
    return { asset: await this.get(id), partSize: PART_SIZE };
  }

  async uploadPart(assetId: string, partNumber: number, data: Buffer) {
    const asset = await this.uploading(assetId);
    if (!data.length) throw Errors.badRequest('PART_EMPTY', 'Parte vazia.');
    const parts = Math.ceil(Number(asset.size_bytes) / PART_SIZE);
    if (partNumber > parts)
      throw Errors.badRequest('PART_OUT_OF_RANGE', 'Número de parte fora do arquivo.');
    const expected =
      partNumber < parts ? PART_SIZE : Number(asset.size_bytes) - PART_SIZE * (parts - 1);
    if (data.length !== expected) {
      throw Errors.badRequest(
        'PART_SIZE_MISMATCH',
        `A parte ${partNumber} deve ter ${expected} bytes.`,
      );
    }
    const etag = await this.storage.uploadPart(
      asset.master_key,
      asset.upload_id!,
      partNumber,
      data,
    );
    await this.db
      .insertInto('media_upload_parts')
      .values({ asset_id: assetId, part_number: partNumber, etag, size_bytes: data.length })
      .onConflict((oc) =>
        oc.columns(['asset_id', 'part_number']).doUpdateSet({ etag, size_bytes: data.length }),
      )
      .execute();
    return { partNumber, receivedParts: await this.partCount(assetId), totalParts: parts };
  }

  async completeUpload(actorId: string, assetId: string, meta: RequestMeta) {
    const asset = await this.uploading(assetId);
    const parts = await this.db
      .selectFrom('media_upload_parts')
      .select(['part_number', 'etag', 'size_bytes'])
      .where('asset_id', '=', assetId)
      .orderBy('part_number')
      .execute();
    const total = parts.reduce((sum, p) => sum + p.size_bytes, 0);
    const contiguous = parts.every((p, i) => p.part_number === i + 1);
    if (!contiguous || total !== Number(asset.size_bytes)) {
      throw conflict('UPLOAD_INCOMPLETE', 'Ainda faltam partes do arquivo.');
    }
    await this.storage.completeMultipart(
      asset.master_key,
      asset.upload_id!,
      parts.map((p) => ({ partNumber: p.part_number, etag: p.etag })),
    );
    await this.db.transaction().execute(async (trx) => {
      await trx
        .updateTable('media_assets')
        .set({ status: 'queued', upload_id: null, progress: 0 })
        .where('id', '=', assetId)
        .execute();
      await trx.deleteFrom('media_upload_parts').where('asset_id', '=', assetId).execute();
      await this.jobs.enqueue(
        MEDIA_JOBS.process,
        { assetId },
        { dedupeKey: `${MEDIA_JOBS.process}:${assetId}`, maxAttempts: 3 },
        trx,
      );
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.uploaded',
          entityType: 'media_asset',
          entityId: assetId,
          meta,
        },
        trx,
      );
    });
    return this.get(assetId);
  }

  /** Importa o vídeo de um item do Internet Archive já ligado ao título (licença aberta declarada). */
  async importFromArchive(
    actorId: string,
    target: MediaTarget,
    identifier: string,
    meta: RequestMeta,
  ) {
    await this.assertTarget(target);
    const linked = await this.db
      .selectFrom('title_external_ids')
      .select('metadata')
      .where('source', '=', 'internet_archive')
      .where('external_id', '=', identifier)
      .where('title_id', '=', target.titleId)
      .executeTakeFirst();
    if (!linked) {
      throw Errors.badRequest(
        'ARCHIVE_ITEM_NOT_LINKED',
        'Este item do Internet Archive não está ligado ao título. Ligue-o pela revisão do acervo.',
      );
    }
    const id = await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .insertInto('media_assets')
        .values({
          title_id: target.titleId,
          season_number: target.seasonNumber ?? null,
          episode_number: target.episodeNumber ?? null,
          status: 'uploading',
          source: 'internet_archive',
          source_ref: identifier,
          master_key: `masters/${randomUUID()}/original`,
          created_by: actorId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.jobs.enqueue(
        MEDIA_JOBS.importArchive,
        { assetId: row.id },
        { dedupeKey: `${MEDIA_JOBS.importArchive}:${row.id}`, maxAttempts: 3 },
        trx,
      );
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.archive_import_started',
          entityType: 'media_asset',
          entityId: row.id,
          metadata: { ...target, identifier },
          meta,
        },
        trx,
      );
      return row.id;
    });
    return this.get(id);
  }

  async remove(actorId: string, assetId: string, meta: RequestMeta) {
    const asset = await this.db
      .selectFrom('media_assets')
      .selectAll()
      .where('id', '=', assetId)
      .executeTakeFirst();
    if (!asset) throw Errors.notFound('Vídeo não encontrado.');
    if (
      asset.status === 'processing' ||
      (asset.status === 'uploading' && asset.source === 'internet_archive')
    ) {
      throw conflict('MEDIA_BUSY', 'Aguarde o fim do processamento para remover este vídeo.');
    }
    if (asset.upload_id) await this.storage.abortMultipart(asset.master_key, asset.upload_id);
    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('media_assets').where('id', '=', assetId).execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.deleted',
          entityType: 'media_asset',
          entityId: assetId,
          metadata: { titleId: asset.title_id, status: asset.status },
          meta,
        },
        trx,
      );
    });
    // Um vídeo reprocessado divide o original com a versão anterior ou a nova.
    const shared = await this.db
      .selectFrom('media_assets')
      .select('id')
      .where('master_key', '=', asset.master_key)
      .where('files_removed_at', 'is', null)
      .executeTakeFirst();
    if (!shared) await this.storage.deletePrefix(asset.master_key);
    await this.storage.deletePrefix(`packages/${assetId}/`);
  }

  async addTextTrack(
    actorId: string,
    assetId: string,
    track: { language: string; label: string },
    data: Buffer,
    meta: RequestMeta,
  ) {
    const asset = await this.db
      .selectFrom('media_assets')
      .select(['id', 'status'])
      .where('id', '=', assetId)
      .executeTakeFirst();
    if (!asset) throw Errors.notFound('Vídeo não encontrado.');
    if (asset.status === 'archived')
      throw conflict('MEDIA_ARCHIVED', 'Este vídeo foi substituído.');
    if (data.length > MAX_SUBTITLE_BYTES) {
      throw Errors.badRequest('SUBTITLE_TOO_LARGE', 'A legenda deve ter no máximo 2 MB.');
    }
    let vtt: string;
    try {
      vtt = toWebVtt(data);
    } catch (error) {
      throw Errors.badRequest('SUBTITLE_INVALID', (error as Error).message);
    }
    const key = `packages/${assetId}/text-${track.language}.vtt`;
    await this.storage.put(key, vtt, 'text/vtt; charset=utf-8');
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto('text_tracks')
        .values({
          media_asset_id: assetId,
          language: track.language,
          label: track.label.trim(),
          storage_key: key,
          created_by: actorId,
        })
        .onConflict((oc) =>
          oc.columns(['media_asset_id', 'language']).doUpdateSet({ label: track.label.trim() }),
        )
        .execute();
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.subtitle_added',
          entityType: 'media_asset',
          entityId: assetId,
          metadata: { language: track.language },
          meta,
        },
        trx,
      );
    });
    return this.get(assetId);
  }

  async removeTextTrack(actorId: string, assetId: string, trackId: string, meta: RequestMeta) {
    const track = await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .deleteFrom('text_tracks')
        .where('id', '=', trackId)
        .where('media_asset_id', '=', assetId)
        .returning(['storage_key', 'language'])
        .executeTakeFirst();
      if (!row) throw Errors.notFound('Legenda não encontrada.');
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.subtitle_removed',
          entityType: 'media_asset',
          entityId: assetId,
          metadata: { language: row.language },
          meta,
        },
        trx,
      );
      return row;
    });
    await this.storage.deletePrefix(track.storage_key);
    return this.get(assetId);
  }

  async poster(assetId: string) {
    const asset = await this.db
      .selectFrom('media_assets')
      .select('poster_key')
      .where('id', '=', assetId)
      .executeTakeFirst();
    if (!asset?.poster_key) throw Errors.notFound('Pôster não disponível.');
    return this.storage.get(asset.poster_key);
  }

  private async uploading(assetId: string) {
    const asset = await this.db
      .selectFrom('media_assets')
      .selectAll()
      .where('id', '=', assetId)
      .executeTakeFirst();
    if (!asset) throw Errors.notFound('Vídeo não encontrado.');
    if (asset.status !== 'uploading' || asset.source !== 'upload' || !asset.upload_id) {
      throw conflict('UPLOAD_NOT_IN_PROGRESS', 'Este envio não está em andamento.');
    }
    return asset;
  }

  private async partCount(assetId: string) {
    const { count } = await this.db
      .selectFrom('media_upload_parts')
      .select(({ fn }) => fn.countAll<string>().as('count'))
      .where('asset_id', '=', assetId)
      .executeTakeFirstOrThrow();
    return Number(count);
  }

  /** Filme: sem temporada/episódio. Série: o episódio precisa existir no catálogo. */
  private async assertTarget(target: MediaTarget) {
    const title = await this.db
      .selectFrom('titles')
      .select('kind')
      .where('id', '=', target.titleId)
      .executeTakeFirst();
    if (!title) throw Errors.badRequest('TITLE_NOT_FOUND', 'Título não encontrado no catálogo.');
    const hasEpisode = target.seasonNumber != null && target.episodeNumber != null;
    if (title.kind === 'movie' && (target.seasonNumber != null || target.episodeNumber != null)) {
      throw Errors.badRequest('EPISODE_NOT_ALLOWED', 'Filmes não têm temporada nem episódio.');
    }
    if (title.kind === 'series') {
      if (!hasEpisode)
        throw Errors.badRequest('EPISODE_REQUIRED', 'Informe a temporada e o episódio.');
      const episode = await this.db
        .selectFrom('episodes as e')
        .innerJoin('seasons as s', 's.id', 'e.season_id')
        .select('e.id')
        .where('s.title_id', '=', target.titleId)
        .where('s.season_number', '=', target.seasonNumber!)
        .where('e.episode_number', '=', target.episodeNumber!)
        .executeTakeFirst();
      if (!episode)
        throw Errors.badRequest('EPISODE_NOT_FOUND', 'Episódio não encontrado no catálogo.');
    }
  }

  private async present(assets: MediaAsset[], db: DbExecutor = this.db) {
    const ids = assets.map((a) => a.id);
    const [tracks, parts, audio, markers] = ids.length
      ? await Promise.all([
          db
            .selectFrom('text_tracks')
            .select(['id', 'media_asset_id', 'language', 'label'])
            .where('media_asset_id', 'in', ids)
            .orderBy('language')
            .execute(),
          db
            .selectFrom('media_upload_parts')
            .select([
              'asset_id',
              sql<string>`sum(size_bytes)`.as('bytes'),
              sql<string>`count(*)`.as('count'),
            ])
            .where('asset_id', 'in', ids)
            .groupBy('asset_id')
            .execute(),
          db
            .selectFrom('media_audio_tracks')
            .select(['media_asset_id', 'position', 'language', 'label', 'channels', 'is_default'])
            .where('media_asset_id', 'in', ids)
            .orderBy('position')
            .execute(),
          db
            .selectFrom('media_markers')
            .select(['media_asset_id', 'kind', 'start_seconds', 'end_seconds'])
            .where('media_asset_id', 'in', ids)
            .orderBy('start_seconds')
            .execute(),
        ])
      : [[], [], [], []];
    return assets.map((a) => {
      const uploaded = parts.find((p) => p.asset_id === a.id);
      return {
        id: a.id,
        titleId: a.title_id,
        seasonNumber: a.season_number,
        episodeNumber: a.episode_number,
        status: a.status,
        source: a.source,
        sourceRef: a.source_ref,
        originalFilename: a.original_filename,
        sizeBytes: a.size_bytes === null ? null : Number(a.size_bytes),
        uploadedBytes: uploaded ? Number(uploaded.bytes) : 0,
        uploadedParts: uploaded ? Number(uploaded.count) : 0,
        durationSeconds: a.duration_seconds === null ? null : Number(a.duration_seconds),
        width: a.width,
        height: a.height,
        hasAudio: a.has_audio,
        renditions: a.renditions,
        progress: a.progress,
        error: a.error,
        hasPoster: Boolean(a.poster_key),
        textTracks: tracks
          .filter((t) => t.media_asset_id === a.id)
          .map((t) => ({ id: t.id, language: t.language, label: t.label })),
        audioTracks: audio
          .filter((t) => t.media_asset_id === a.id)
          .map((t) => ({
            position: t.position,
            language: t.language,
            label: t.label,
            channels: t.channels,
            isDefault: t.is_default,
          })),
        markers: markers
          .filter((m) => m.media_asset_id === a.id)
          .map((m) => ({
            kind: m.kind,
            startSeconds: Number(m.start_seconds),
            endSeconds: Number(m.end_seconds),
          })),
        canReprocess: a.status === 'ready' && a.files_removed_at === null,
        createdAt: a.created_at,
        updatedAt: a.updated_at,
        readyAt: a.ready_at,
      };
    });
  }
}
