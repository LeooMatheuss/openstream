import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import type { RecurringJob } from '../../../platform/jobs/job.scheduler.js';
import type { JobHandler } from '../../../platform/jobs/job.runner.js';
import { assertPublicUrl, OutboundBlockedError } from '../../../platform/net/safe-fetch.js';
import {
  channelIdFromPath,
  classifyHealth,
  mtxPath,
  type PathSample,
} from '../domain/channel-rules.js';
import { EpgService } from './epg.service.js';
import { MediaMtx, MediaMtxError, type PathConfig } from './mediamtx.client.js';

export const LIVE_JOBS = { refreshGuides: 'live.refresh-guides' } as const;
/** Intervalo entre leituras de saúde (e reconciliação dos caminhos). */
export const LIVE_TICK_MS = 30_000;

/**
 * Trabalho do worker para os canais ao vivo:
 * - reconcilia os caminhos do MediaMTX com o banco (rascunhos e publicados têm caminho; suspensos
 *   não), o que também cobre reinícios do MediaMTX;
 * - lê a situação de cada caminho e grava a saúde do canal e o histórico;
 * - atualiza os guias por endereço a cada 6 horas.
 */
@Injectable()
export class LiveSync {
  private readonly logger = new Logger(LiveSync.name);
  private readonly previous = new Map<string, { sample: PathSample; at: number }>();
  private readonly allowPrivate: boolean;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly mtx: MediaMtx,
    private readonly epg: EpgService,
  ) {
    this.allowPrivate = config.OUTBOUND_ALLOW_PRIVATE;
  }

  handlers(): JobHandler[] {
    return [
      { type: LIVE_JOBS.refreshGuides, leaseSeconds: 600, handle: () => this.refreshGuides() },
    ];
  }

  recurring(): RecurringJob[] {
    return [{ type: LIVE_JOBS.refreshGuides, intervalMinutes: 6 * 60 }];
  }

  async tick(): Promise<void> {
    const channels = await this.db
      .selectFrom('live_channels')
      .select(['id', 'status', 'source_kind', 'source_url', 'stream_key_hash', 'health'])
      .execute();
    try {
      await this.reconcile(channels);
      await this.checkHealth(channels);
    } catch (error) {
      if (!(error instanceof MediaMtxError)) throw error;
      // MediaMTX fora do ar: todos os canais ficam fora do ar até ele voltar.
      this.logger.warn(error.message);
      await this.markAll(channels, 'MediaMTX indisponível.');
    }
  }

  async refreshGuides(): Promise<void> {
    for (const id of await this.epg.channelsWithGuideUrl()) {
      const result = await this.epg.syncFromUrl(id);
      if ('error' in result) this.logger.warn(`Guia do canal ${id}: ${result.error}`);
    }
  }

  /** Limpeza conforme a retenção: programas encerrados há 7 dias, verificações há 30 dias. */
  async purge(): Promise<void> {
    await this.db
      .deleteFrom('channel_programs')
      .where('ends_at', '<', sql<Date>`now() - interval '7 days'`)
      .execute();
    await this.db
      .deleteFrom('live_health_checks')
      .where('checked_at', '<', sql<Date>`now() - interval '30 days'`)
      .execute();
  }

  private async reconcile(
    channels: {
      id: string;
      status: string;
      source_kind: string;
      source_url: string | null;
      stream_key_hash: Buffer | null;
    }[],
  ) {
    const desired = new Map<string, PathConfig>();
    for (const c of channels) {
      if (c.status === 'suspended') continue;
      if (c.source_kind === 'push') {
        if (c.stream_key_hash) desired.set(mtxPath(c.id), { source: 'publisher' });
      } else if (c.source_url && (await this.stillPublic(c.source_url))) {
        // A fonte é conferida de novo a cada ciclo: o nome pode passar a apontar para a rede interna.
        desired.set(mtxPath(c.id), { source: c.source_url, sourceOnDemand: false });
      }
    }
    const current = await this.mtx.listPathConfigs();
    for (const [name, config] of desired) {
      const existing = current.get(name);
      if (!existing) await this.mtx.addPath(name, config);
      else if (existing.source !== config.source) await this.mtx.replacePath(name, config);
    }
    for (const name of current.keys()) {
      if (channelIdFromPath(name) && !desired.has(name)) await this.mtx.deletePath(name);
    }
  }

  private async stillPublic(url: string): Promise<boolean> {
    try {
      await assertPublicUrl(url, this.allowPrivate);
      return true;
    } catch (error) {
      if (error instanceof OutboundBlockedError) return false;
      throw error;
    }
  }

  private async checkHealth(channels: { id: string; status: string; health: string }[]) {
    const states = await this.mtx.listPaths();
    const now = Date.now();
    for (const c of channels) {
      if (c.status === 'suspended') continue;
      const state = states.get(mtxPath(c.id));
      const sample = state
        ? {
            ready: state.ready,
            bytesReceived: state.bytesReceived,
            framesInError: state.framesInError,
          }
        : undefined;
      const before = this.previous.get(c.id);
      const { health, bitrateKbps } = classifyHealth(
        before?.sample,
        sample,
        before ? (now - before.at) / 1000 : 0,
      );
      if (sample) this.previous.set(c.id, { sample, at: now });
      else this.previous.delete(c.id);
      await this.save(c, health, bitrateKbps, state?.video ?? null, state ? null : 'Sem sinal.');
    }
  }

  private async markAll(
    channels: { id: string; status: string; health: string }[],
    detail: string,
  ) {
    for (const c of channels) {
      if (c.status !== 'suspended') await this.save(c, 'offline', null, null, detail);
    }
  }

  private async save(
    channel: { id: string; health: string },
    health: 'online' | 'unstable' | 'offline',
    bitrateKbps: number | null,
    video: { codec: string; width: number | null; height: number | null } | null,
    detail: string | null,
  ) {
    const now = new Date();
    await this.db
      .updateTable('live_channels')
      .set({
        health,
        health_checked_at: now,
        ...(channel.health !== health ? { health_changed_at: now } : {}),
        ...(bitrateKbps !== null ? { bitrate_kbps: bitrateKbps } : {}),
        ...(video ? { video_codec: video.codec, width: video.width, height: video.height } : {}),
      })
      .where('id', '=', channel.id)
      .execute();
    await this.db
      .insertInto('live_health_checks')
      .values({
        channel_id: channel.id,
        health,
        bitrate_kbps: bitrateKbps,
        width: video?.width ?? null,
        height: video?.height ?? null,
        detail,
      })
      .execute();
    channel.health = health;
  }
}
