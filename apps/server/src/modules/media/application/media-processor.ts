import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql, type Updateable } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { Job, MediaAsset, MediaAssetsTable } from '../../../platform/database/schema.js';
import { PermanentJobError, type JobHandler } from '../../../platform/jobs/job.runner.js';
import { JobsService } from '../../../platform/jobs/jobs.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { pickArchiveVideo, type ArchiveFile } from '../domain/archive-files.js';
import { rewriteHlsAudio, rewriteMpdAudio, type AudioTrack } from '../domain/audio.js';
import {
  contentTypeOf,
  PACKAGE_FILE,
  packagingArgs,
  parseProbe,
  posterArgs,
  progressSeconds,
  selectRenditions,
} from '../domain/packaging.js';
import { STALE_AFTER_SECONDS } from '../../playback/domain/sessions.js';
import { FfmpegError, runTool } from './ffmpeg.js';
import { MEDIA_FETCH, PART_SIZE, type FetchLike } from './media-fetch.js';

export const MEDIA_JOBS = {
  process: 'media.process',
  importArchive: 'media.import_archive',
} as const;
const LEASE_SECONDS = 900;
const UPLOAD_CONCURRENCY = 8;
/** Prazo máximo para um vídeo substituído continuar servindo sessões abertas. */
export const ARCHIVED_GRACE_HOURS = 24;

/**
 * Processamento de vídeo no worker (ADR 0016): baixa o original do S3, valida com ffprobe, gera as
 * qualidades em CMAF com manifestos DASH e HLS (FFmpeg), cria o pôster e publica o pacote no S3.
 * Também importa vídeos do Internet Archive direto para o S3, sem passar pelo disco.
 */
@Injectable()
export class MediaProcessor {
  private readonly logger = new Logger(MediaProcessor.name);

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MEDIA_FETCH) private readonly fetch: FetchLike,
    private readonly storage: ObjectStorage,
    private readonly jobs: JobsService,
  ) {}

  handlers(): JobHandler[] {
    return [
      {
        type: MEDIA_JOBS.process,
        leaseSeconds: LEASE_SECONDS,
        handle: (payload, job) => this.process(String(payload.assetId), job),
      },
      {
        type: MEDIA_JOBS.importArchive,
        leaseSeconds: LEASE_SECONDS,
        handle: (payload, job) => this.importArchive(String(payload.assetId), job),
      },
    ];
  }

  async process(assetId: string, job: Job): Promise<void> {
    const asset = await this.db
      .selectFrom('media_assets')
      .selectAll()
      .where('id', '=', assetId)
      .executeTakeFirst();
    // Removido ou já tratado (ex.: tarefa repetida depois de concluída): nada a fazer.
    if (!asset || !['queued', 'processing'].includes(asset.status)) return;
    await this.update(assetId, { status: 'processing', progress: 0, error: null });

    const workDir = await mkdtemp(
      join(this.config.MEDIA_WORK_DIR ?? tmpdir(), 'openstream-media-'),
    );
    try {
      const input = join(workDir, 'source');
      const sha256 = await this.downloadWithHash(asset.master_key, input);

      let probe;
      try {
        const { stdout } = await runTool(this.config.FFPROBE_PATH, [
          '-v',
          'error',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          input,
        ]);
        probe = parseProbe(JSON.parse(stdout));
      } catch (error) {
        // Arquivo inválido: repetir não adianta.
        throw new PermanentJobError(error instanceof Error ? error.message : String(error));
      }
      await this.update(assetId, {
        sha256,
        duration_seconds: probe.durationSeconds,
        width: probe.width,
        height: probe.height,
        has_audio: probe.hasAudio,
      });

      const renditions = selectRenditions(probe.width, probe.height);
      const outputDir = join(workDir, 'out');
      await mkdir(outputDir);
      let lastReport = 0;
      await runTool(
        this.config.FFMPEG_PATH,
        packagingArgs({
          input,
          outputDir,
          renditions,
          audioTracks: probe.audioTracks,
          preset: this.config.MEDIA_X264_PRESET,
        }),
        {
          // Proporcional à duração; teto de 12 h para não prender o worker para sempre.
          timeoutMs: Math.min(12 * 3600_000, Math.max(600_000, probe.durationSeconds * 20_000)),
          onLine: (line) => {
            const seconds = progressSeconds(line);
            if (seconds === null || Date.now() - lastReport < 5000) return;
            lastReport = Date.now();
            const progress = Math.min(95, Math.floor((seconds / probe.durationSeconds) * 95));
            void Promise.all([
              this.update(assetId, { progress }),
              this.jobs.extendLease(job.id, LEASE_SECONDS),
            ]).catch((error) => this.logger.warn(`Progresso de ${assetId}: ${String(error)}`));
          },
        },
      );
      await runTool(
        this.config.FFMPEG_PATH,
        posterArgs(input, join(outputDir, 'poster.jpg'), probe.durationSeconds),
      );

      const prefix = `packages/${assetId}/`;
      const files = (await readdir(outputDir)).filter((f) => PACKAGE_FILE.test(f));
      if (!files.includes('manifest.mpd') || !files.includes('master.m3u8')) {
        throw new FfmpegError('O empacotamento não gerou os manifestos DASH e HLS.');
      }
      // Idioma, rótulo e faixa principal nos dois manifestos (o FFmpeg não escreve tudo no HLS).
      const mpdPath = join(outputDir, 'manifest.mpd');
      const hlsPath = join(outputDir, 'master.m3u8');
      await writeFile(mpdPath, rewriteMpdAudio(await readFile(mpdPath, 'utf8'), probe.audioTracks));
      await writeFile(hlsPath, rewriteHlsAudio(await readFile(hlsPath, 'utf8'), probe.audioTracks));
      await this.jobs.extendLease(job.id, LEASE_SECONDS);
      await mapLimit(files, UPLOAD_CONCURRENCY, (file) =>
        this.storage.putFile(`${prefix}${file}`, join(outputDir, file), contentTypeOf(file)),
      );

      // O vídeo substituído fica arquivado com os arquivos: quem já assistia continua até o fim, e a
      // manutenção apaga o pacote depois (removeArchivedFiles).
      await this.publish(asset, {
        renditions,
        prefix,
        durationSeconds: probe.durationSeconds,
        audioTracks: probe.audioTracks,
      });
      this.logger.log(
        `Vídeo ${assetId} pronto: ${renditions.map((r) => `${r.height}p`).join(', ')}`,
      );
    } catch (error) {
      await this.fail(assetId, job, error);
      throw error;
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  }

  /** Torna o pacote o vídeo ativo do filme/episódio e arquiva o anterior, numa transação. */
  private async publish(
    asset: MediaAsset,
    result: {
      renditions: ReturnType<typeof selectRenditions>;
      prefix: string;
      durationSeconds: number;
      audioTracks: AudioTrack[];
    },
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('media_audio_tracks').where('media_asset_id', '=', asset.id).execute();
      if (result.audioTracks.length) {
        await trx
          .insertInto('media_audio_tracks')
          .values(
            result.audioTracks.map((t) => ({
              media_asset_id: asset.id,
              position: t.position,
              language: t.language,
              label: t.label,
              channels: t.channels,
              is_default: t.isDefault,
            })),
          )
          .execute();
      }
      await trx
        .updateTable('media_assets')
        .set({ status: 'archived', archived_at: new Date() })
        .where('title_id', '=', asset.title_id)
        .where(sql<boolean>`season_number IS NOT DISTINCT FROM ${asset.season_number}`)
        .where(sql<boolean>`episode_number IS NOT DISTINCT FROM ${asset.episode_number}`)
        .where('status', '=', 'ready')
        .where('id', '<>', asset.id)
        .execute();
      await trx
        .updateTable('media_assets')
        .set({
          status: 'ready',
          renditions: JSON.stringify(result.renditions),
          package_prefix: result.prefix,
          poster_key: `${result.prefix}poster.jpg`,
          progress: 100,
          error: null,
          ready_at: new Date(),
        })
        .where('id', '=', asset.id)
        .execute();
    });
  }

  /** Apaga do S3 o original e o pacote de uma versão substituída (a linha fica como histórico). */
  /**
   * Apaga os arquivos dos vídeos substituídos que ninguém mais está assistindo. Um vídeo arquivado há
   * mais de `ARCHIVED_GRACE_HOURS` sai mesmo com sessão aberta: o player pausado não segura o
   * armazenamento para sempre. Retorna quantos vídeos tiveram os arquivos apagados.
   */
  /** O original é usado por outro vídeo cujos arquivos ainda existem? */
  async masterInUse(masterKey: string, exceptId: string): Promise<boolean> {
    const other = await this.db
      .selectFrom('media_assets')
      .select('id')
      .where('master_key', '=', masterKey)
      .where('id', '<>', exceptId)
      .where('files_removed_at', 'is', null)
      .executeTakeFirst();
    return Boolean(other);
  }

  async removeArchivedFiles(): Promise<number> {
    const assets = await this.db
      .selectFrom('media_assets as a')
      .select(['a.id', 'a.master_key', 'a.package_prefix'])
      .where('a.status', '=', 'archived')
      .where('a.files_removed_at', 'is', null)
      .where((eb) =>
        eb.or([
          eb(
            'a.archived_at',
            '<',
            sql<Date>`now() - make_interval(hours => ${ARCHIVED_GRACE_HOURS})`,
          ),
          eb.not(
            eb.exists(
              eb
                .selectFrom('playback_sessions as p')
                .select('p.id')
                .whereRef('p.media_asset_id', '=', 'a.id')
                .where('p.ended_at', 'is', null)
                .where(
                  'p.last_heartbeat_at',
                  '>',
                  sql<Date>`now() - make_interval(secs => ${STALE_AFTER_SECONDS})`,
                ),
            ),
          ),
        ]),
      )
      .execute();
    let removed = 0;
    for (const asset of assets) {
      try {
        // Um vídeo reprocessado divide o original com o novo: só apaga quando ninguém mais usa.
        if (!(await this.masterInUse(asset.master_key, asset.id))) {
          await this.storage.deletePrefix(asset.master_key.replace(/[^/]+$/, ''));
        }
        await this.storage.deletePrefix(asset.package_prefix ?? `packages/${asset.id}/`);
        await this.db
          .updateTable('media_assets')
          .set({ files_removed_at: new Date() })
          .where('id', '=', asset.id)
          .execute();
        removed++;
      } catch (error) {
        this.logger.warn(`Não foi possível apagar os arquivos de ${asset.id}: ${String(error)}`);
      }
    }
    return removed;
  }

  async importArchive(assetId: string, job: Job): Promise<void> {
    const asset = await this.db
      .selectFrom('media_assets')
      .selectAll()
      .where('id', '=', assetId)
      .executeTakeFirst();
    if (!asset || asset.status !== 'uploading' || asset.source !== 'internet_archive') return;
    const identifier = asset.source_ref!.split('/')[0]!;
    const base = this.config.INTERNET_ARCHIVE_URL.replace(/\/$/, '');
    const headers = { 'user-agent': this.config.CATALOG_USER_AGENT };

    let uploadId: string | undefined;
    try {
      const metaResponse = await this.fetch(`${base}/metadata/${encodeURIComponent(identifier)}`, {
        headers,
        signal: AbortSignal.timeout(30_000),
      });
      if (!metaResponse.ok) throw new Error(`Internet Archive respondeu ${metaResponse.status}.`);
      const meta = (await metaResponse.json()) as { files?: ArchiveFile[]; is_dark?: boolean };
      if (meta.is_dark || !meta.files?.length) {
        throw new PermanentJobError('O item não está disponível no Internet Archive.');
      }
      const file = pickArchiveVideo(meta.files, this.config.MEDIA_MAX_BYTES);
      if (!file) throw new PermanentJobError('O item não tem um arquivo de vídeo utilizável.');

      const url = `${base}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(file.name)}`;
      const response = await this.fetch(url, { headers, redirect: 'follow' });
      if (response.status === 404 || response.status === 403) {
        throw new PermanentJobError(
          `O arquivo ${file.name} não pode ser baixado (${response.status}).`,
        );
      }
      if (!response.ok || !response.body) throw new Error(`Download respondeu ${response.status}.`);
      // Redirecionamentos só para servidores do próprio acervo.
      if (response.url && !/(^|\.)archive\.org$/.test(new URL(response.url).hostname)) {
        throw new PermanentJobError('O download foi redirecionado para fora do Internet Archive.');
      }

      uploadId = await this.storage.createMultipart(asset.master_key, contentTypeOf(file.name));
      await this.update(assetId, { upload_id: uploadId });
      const parts: { partNumber: number; etag: string }[] = [];
      let buffer: Buffer[] = [];
      let buffered = 0;
      let total = 0;
      const flush = async () => {
        if (!buffered) return;
        const partNumber = parts.length + 1;
        const etag = await this.storage.uploadPart(
          asset.master_key,
          uploadId!,
          partNumber,
          Buffer.concat(buffer),
        );
        parts.push({ partNumber, etag });
        buffer = [];
        buffered = 0;
        await this.jobs.extendLease(job.id, LEASE_SECONDS);
        const expected = Number(file.size);
        if (expected > 0) {
          await this.update(assetId, {
            progress: Math.min(99, Math.floor((total / expected) * 100)),
          });
        }
      };
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > this.config.MEDIA_MAX_BYTES) {
          throw new PermanentJobError('O vídeo passa do tamanho máximo configurado.');
        }
        buffer.push(Buffer.from(chunk));
        buffered += chunk.length;
        if (buffered >= PART_SIZE) await flush();
      }
      await flush();
      if (!total) throw new Error('O download veio vazio.');
      await this.storage.completeMultipart(asset.master_key, uploadId, parts);

      await this.db.transaction().execute(async (trx) => {
        // Só a importação em curso conclui: uma execução repetida da mesma tarefa (aluguel vencido
        // com a anterior ainda rodando) não devolve para a fila um vídeo já convertido.
        const updated = await trx
          .updateTable('media_assets')
          .set({
            status: 'queued',
            upload_id: null,
            progress: 0,
            original_filename: file.name.slice(0, 255),
            size_bytes: total,
            source_ref: `${identifier}/${file.name}`.slice(0, 500),
          })
          .where('id', '=', assetId)
          .where('status', '=', 'uploading')
          .where('upload_id', '=', uploadId!)
          .executeTakeFirst();
        if (!updated.numUpdatedRows) return;
        await this.jobs.enqueue(
          MEDIA_JOBS.process,
          { assetId },
          { dedupeKey: `${MEDIA_JOBS.process}:${assetId}`, maxAttempts: 3 },
          trx,
        );
      });
    } catch (error) {
      if (uploadId)
        await this.storage.abortMultipart(asset.master_key, uploadId).catch(() => undefined);
      await this.fail(assetId, job, error);
      throw error;
    }
  }

  private async fail(assetId: string, job: Job, error: unknown) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
    const final = error instanceof PermanentJobError || job.attempts >= job.max_attempts;
    await this.db
      .updateTable('media_assets')
      .set(
        final
          ? { status: 'failed', error: message }
          : { error: `${message} (nova tentativa em breve)` },
      )
      .where('id', '=', assetId)
      .where('status', 'in', ['uploading', 'queued', 'processing'])
      .execute()
      .catch(() => undefined);
  }

  private async downloadWithHash(key: string, path: string): Promise<Buffer> {
    const hash = createHash('sha256');
    const { body } = await this.storage.get(key);
    await pipeline(
      body,
      new Transform({
        transform(chunk: Buffer, _enc, done) {
          hash.update(chunk);
          done(null, chunk);
        },
      }),
      createWriteStream(path),
    );
    return hash.digest();
  }

  private async update(assetId: string, values: Updateable<MediaAssetsTable>): Promise<void> {
    await this.db.updateTable('media_assets').set(values).where('id', '=', assetId).execute();
  }
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<unknown>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
    }),
  );
}
