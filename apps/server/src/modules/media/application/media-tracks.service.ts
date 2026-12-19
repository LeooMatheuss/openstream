import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { MediaMarkerKind } from '../../../platform/database/schema.js';
import { AppError, Errors } from '../../../platform/http/problem.js';
import type { RequestMeta } from '../../../platform/http/request-meta.js';
import { JobsService } from '../../../platform/jobs/jobs.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { AuditService } from '../../audit/audit.service.js';
import { rewriteHlsAudio, rewriteMpdAudio } from '../domain/audio.js';
import { validateMarkers } from '../domain/markers.js';
import { MEDIA_JOBS } from './media-processor.js';
import { MediaService } from './media.service.js';

const conflict = (code: string, detail: string) => new AppError(HttpStatus.CONFLICT, code, detail);

/**
 * Faixas de áudio, marcações (abertura, recapitulação, créditos) e reprocessamento de um vídeo
 * no painel (Fase 14, ADR 0039).
 */
@Injectable()
export class MediaTracksService {
  constructor(
    @Inject(KYSELY) private readonly db: Db,
    private readonly storage: ObjectStorage,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
  ) {}

  private async activeAsset(assetId: string) {
    const asset = await this.db
      .selectFrom('media_assets')
      .selectAll()
      .where('id', '=', assetId)
      .executeTakeFirst();
    if (!asset) throw Errors.notFound('Vídeo não encontrado.');
    if (asset.status === 'archived') {
      throw conflict('MEDIA_ARCHIVED', 'Este vídeo foi substituído.');
    }
    return asset;
  }

  /**
   * Corrige idioma, rótulo e faixa principal. Os manifestos são reescritos no armazenamento (arquivos
   * pequenos, sem cache): o vídeo não é convertido de novo.
   */
  async updateAudioTracks(
    actorId: string,
    assetId: string,
    input: { position: number; language: string; label?: string | null; isDefault: boolean }[],
    meta: RequestMeta,
  ) {
    const asset = await this.activeAsset(assetId);
    if (asset.status !== 'ready' || !asset.package_prefix) {
      throw conflict('MEDIA_NOT_READY', 'O vídeo ainda não está pronto.');
    }
    const current = await this.db
      .selectFrom('media_audio_tracks')
      .selectAll()
      .where('media_asset_id', '=', assetId)
      .orderBy('position')
      .execute();
    const positions = input.map((t) => t.position).sort((a, b) => a - b);
    if (
      positions.length !== current.length ||
      positions.some((p, i) => p !== current[i]!.position)
    ) {
      throw Errors.badRequest(
        'AUDIO_TRACKS_MISMATCH',
        'Informe todas as faixas de áudio do vídeo, uma vez cada.',
      );
    }
    if (input.filter((t) => t.isDefault).length !== 1) {
      throw Errors.badRequest('AUDIO_DEFAULT_REQUIRED', 'Escolha uma faixa principal.');
    }
    const tracks = [...input]
      .sort((a, b) => a.position - b.position)
      .map((t) => ({ ...t, label: t.label?.trim() ? t.label.trim() : null }));

    await this.db.transaction().execute(async (trx) => {
      for (const t of tracks) {
        await trx
          .updateTable('media_audio_tracks')
          .set({
            language: t.language,
            label: t.label,
            is_default: t.isDefault,
            updated_at: new Date(),
          })
          .where('media_asset_id', '=', assetId)
          .where('position', '=', t.position)
          .execute();
      }
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.audio_tracks_updated',
          entityType: 'media_asset',
          entityId: assetId,
          metadata: { languages: tracks.map((t) => t.language) },
          meta,
        },
        trx,
      );
    });
    const prefix = asset.package_prefix;
    const [mpd, m3u8] = await Promise.all([
      this.storage.getBuffer(`${prefix}manifest.mpd`),
      this.storage.getBuffer(`${prefix}master.m3u8`),
    ]);
    await Promise.all([
      this.storage.put(
        `${prefix}manifest.mpd`,
        rewriteMpdAudio(mpd.toString('utf8'), tracks),
        'application/dash+xml',
      ),
      this.storage.put(
        `${prefix}master.m3u8`,
        rewriteHlsAudio(m3u8.toString('utf8'), tracks),
        'application/vnd.apple.mpegurl',
      ),
    ]);
    return this.media.get(assetId);
  }

  /** Substitui as marcações do vídeo (lista completa; vazia apaga todas). */
  async setMarkers(
    actorId: string,
    assetId: string,
    markers: { kind: MediaMarkerKind; startSeconds: number; endSeconds: number }[],
    meta: RequestMeta,
  ) {
    const asset = await this.activeAsset(assetId);
    if (asset.duration_seconds === null) {
      throw conflict('MEDIA_NOT_READY', 'O vídeo ainda não foi processado.');
    }
    const problem = validateMarkers(markers, Number(asset.duration_seconds));
    if (problem) throw Errors.badRequest('MARKERS_INVALID', problem);
    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('media_markers').where('media_asset_id', '=', assetId).execute();
      if (markers.length) {
        await trx
          .insertInto('media_markers')
          .values(
            markers.map((m) => ({
              media_asset_id: assetId,
              kind: m.kind,
              start_seconds: m.startSeconds,
              end_seconds: m.endSeconds,
              updated_by: actorId,
            })),
          )
          .execute();
      }
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.markers_updated',
          entityType: 'media_asset',
          entityId: assetId,
          metadata: { kinds: markers.map((m) => m.kind) },
          meta,
        },
        trx,
      );
    });
    return this.media.get(assetId);
  }

  /**
   * Processa de novo o original guardado (ex.: vídeo de antes da Fase 14, com uma faixa de áudio).
   * Cria uma versão nova que divide o original com a atual, com as mesmas legendas e marcações; quando
   * fica pronta, substitui a atual como qualquer vídeo novo.
   */
  async reprocess(actorId: string, assetId: string, meta: RequestMeta) {
    const asset = await this.activeAsset(assetId);
    if (asset.status !== 'ready' || asset.files_removed_at !== null) {
      throw conflict('MEDIA_NOT_READY', 'Só um vídeo pronto pode ser reprocessado.');
    }
    const busy = await this.db
      .selectFrom('media_assets')
      .select('id')
      .where('master_key', '=', asset.master_key)
      .where('status', 'in', ['queued', 'processing'])
      .executeTakeFirst();
    if (busy) throw conflict('MEDIA_BUSY', 'Este vídeo já está sendo reprocessado.');

    const texts = await this.db
      .selectFrom('text_tracks')
      .selectAll()
      .where('media_asset_id', '=', assetId)
      .execute();
    const markers = await this.db
      .selectFrom('media_markers')
      .selectAll()
      .where('media_asset_id', '=', assetId)
      .execute();

    const id = await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .insertInto('media_assets')
        .values({
          title_id: asset.title_id,
          season_number: asset.season_number,
          episode_number: asset.episode_number,
          status: 'queued',
          source: asset.source,
          source_ref: asset.source_ref,
          original_filename: asset.original_filename,
          size_bytes: asset.size_bytes,
          master_key: asset.master_key,
          created_by: actorId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      if (markers.length) {
        await trx
          .insertInto('media_markers')
          .values(
            markers.map((m) => ({
              media_asset_id: row.id,
              kind: m.kind,
              start_seconds: m.start_seconds,
              end_seconds: m.end_seconds,
              updated_by: m.updated_by,
            })),
          )
          .execute();
      }
      for (const t of texts) {
        const key = `packages/${row.id}/text-${t.language}.vtt`;
        await this.storage.put(
          key,
          await this.storage.getBuffer(t.storage_key),
          'text/vtt; charset=utf-8',
        );
        await trx
          .insertInto('text_tracks')
          .values({
            media_asset_id: row.id,
            language: t.language,
            label: t.label,
            storage_key: key,
            created_by: t.created_by,
          })
          .execute();
      }
      await this.jobs.enqueue(
        MEDIA_JOBS.process,
        { assetId: row.id },
        { dedupeKey: `${MEDIA_JOBS.process}:${row.id}`, maxAttempts: 3 },
        trx,
      );
      await this.audit.record(
        {
          actorUserId: actorId,
          action: 'media.reprocessed',
          entityType: 'media_asset',
          entityId: row.id,
          metadata: { from: assetId, titleId: asset.title_id },
          meta,
        },
        trx,
      );
      return row.id;
    });
    return this.media.get(id);
  }
}
