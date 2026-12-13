import { gunzipSync } from 'node:zlib';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import { KYSELY, type Db } from '../../../platform/database/database.js';
import { Errors } from '../../../platform/http/problem.js';
import { OutboundBlockedError, safeFetch } from '../../../platform/net/safe-fetch.js';
import { parseXmltv, XmltvError, type GuideProgram } from '../domain/xmltv.js';

export const MAX_GUIDE_BYTES = 20 * 1024 * 1024;
/** Janela guardada: do dia anterior até 14 dias à frente. */
const PAST_HOURS = 24;
const AHEAD_DAYS = 14;

export interface GuideImport {
  imported: number;
  from: Date | null;
  to: Date | null;
}

/**
 * Guia de programação (ADR 0021): importa XMLTV de um endereço do detentor dos direitos (com
 * proteção contra SSRF) ou de um arquivo enviado no painel. Cada importação substitui a
 * programação atual e futura do canal.
 */
@Injectable()
export class EpgService {
  private readonly logger = new Logger(EpgService.name);
  private readonly allowPrivate: boolean;
  private readonly userAgent: string;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.allowPrivate = config.OUTBOUND_ALLOW_PRIVATE;
    this.userAgent = config.CATALOG_USER_AGENT;
  }

  /** Importa de um arquivo; erros de formato voltam como 400 `GUIDE_INVALID`. */
  async importFile(channelId: string, data: Buffer): Promise<GuideImport> {
    const channel = await this.channel(channelId);
    try {
      // Aceita o arquivo compactado (.xml.gz), com o mesmo limite depois de descompactar.
      const xml =
        data[0] === 0x1f && data[1] === 0x8b
          ? gunzipSync(data, { maxOutputLength: MAX_GUIDE_BYTES })
          : data;
      return await this.store(channelId, channel.epg_channel_id, xml.toString('utf8'));
    } catch (error) {
      if (error instanceof XmltvError) throw Errors.badRequest('GUIDE_INVALID', error.message);
      if (error instanceof Error && 'code' in error && String(error.code).startsWith('Z_')) {
        throw Errors.badRequest('GUIDE_INVALID', 'Arquivo compactado inválido ou grande demais.');
      }
      if (error instanceof RangeError) {
        throw Errors.badRequest('GUIDE_INVALID', 'Arquivo compactado inválido ou grande demais.');
      }
      throw error;
    }
  }

  /** Importa do endereço configurado. Guarda o erro no canal em vez de lançar (uso no worker). */
  async syncFromUrl(channelId: string): Promise<GuideImport | { error: string }> {
    const channel = await this.channel(channelId);
    if (!channel.epg_url) return { error: 'Canal sem endereço de guia.' };
    try {
      const res = await safeFetch(channel.epg_url, {
        allowPrivate: this.allowPrivate,
        maxBytes: MAX_GUIDE_BYTES,
        userAgent: this.userAgent,
      });
      if (res.status !== 200) throw new XmltvError(`O endereço do guia respondeu ${res.status}.`);
      return await this.store(channelId, channel.epg_channel_id, res.body.toString('utf8'));
    } catch (error) {
      const message =
        error instanceof XmltvError || error instanceof OutboundBlockedError
          ? error.message
          : 'Falha ao buscar o guia.';
      if (!(error instanceof XmltvError || error instanceof OutboundBlockedError)) {
        this.logger.warn(`Guia do canal ${channelId}: ${(error as Error).message}`);
      }
      await this.db
        .updateTable('live_channels')
        .set({ epg_error: message.slice(0, 1000) })
        .where('id', '=', channelId)
        .execute();
      return { error: message };
    }
  }

  /** Canais com guia por endereço (para a atualização periódica). */
  async channelsWithGuideUrl(): Promise<string[]> {
    const rows = await this.db
      .selectFrom('live_channels')
      .select('id')
      .where('epg_url', 'is not', null)
      .where('status', '!=', 'suspended')
      .execute();
    return rows.map((r) => r.id);
  }

  private async channel(channelId: string) {
    const channel = await this.db
      .selectFrom('live_channels')
      .select(['id', 'epg_url', 'epg_channel_id'])
      .where('id', '=', channelId)
      .executeTakeFirst();
    if (!channel) throw Errors.notFound('Canal não encontrado.');
    return channel;
  }

  private async store(
    channelId: string,
    xmltvId: string | null,
    xml: string,
  ): Promise<GuideImport> {
    const { channels, programs } = parseXmltv(xml);
    let list: GuideProgram[] | undefined;
    if (xmltvId) list = programs.get(xmltvId);
    else if (programs.size === 1) list = [...programs.values()][0];
    else if (channels.length === 1) list = programs.get(channels[0]!.id);
    if (!list) {
      throw new XmltvError(
        xmltvId
          ? `O guia não tem programas para o canal "${xmltvId}".`
          : 'O guia tem vários canais: informe o identificador do canal no XMLTV.',
      );
    }
    const now = Date.now();
    const min = now - PAST_HOURS * 3_600_000;
    const max = now + AHEAD_DAYS * 86_400_000;
    // Sem sobreposição: um programa que começa antes do fim do anterior é descartado.
    const kept: GuideProgram[] = [];
    for (const p of list) {
      if (p.endsAt.getTime() < min || p.startsAt.getTime() > max) continue;
      const last = kept.at(-1);
      if (last && p.startsAt < last.endsAt) continue;
      kept.push(p);
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom('channel_programs')
        .where('channel_id', '=', channelId)
        .where('ends_at', '>', sql<Date>`now() - make_interval(hours => ${PAST_HOURS})`)
        .execute();
      for (let i = 0; i < kept.length; i += 500) {
        await trx
          .insertInto('channel_programs')
          .values(
            kept.slice(i, i + 500).map((p) => ({
              channel_id: channelId,
              starts_at: p.startsAt,
              ends_at: p.endsAt,
              title: p.title,
              subtitle: p.subtitle,
              description: p.description,
              category: p.category,
              rating: p.rating,
            })),
          )
          .onConflict((oc) => oc.columns(['channel_id', 'starts_at']).doNothing())
          .execute();
      }
      await trx
        .updateTable('live_channels')
        .set({ epg_synced_at: new Date(), epg_error: null })
        .where('id', '=', channelId)
        .execute();
    });
    return {
      imported: kept.length,
      from: kept[0]?.startsAt ?? null,
      to: kept.at(-1)?.endsAt ?? null,
    };
  }
}
