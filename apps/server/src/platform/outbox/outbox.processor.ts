import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../database/database.js';

export interface OutboxHandler {
  readonly type: string;
  handle(payload: Record<string, unknown>): Promise<void>;
  /** Payload a manter após o processamento (ex.: remover links com tokens). Padrão: mantém. */
  redact?(payload: Record<string, unknown>): Record<string, unknown>;
}

export const OUTBOX_HANDLERS = Symbol('OUTBOX_HANDLERS');
const MAX_ATTEMPTS = 8;

@Injectable()
export class OutboxProcessor {
  private readonly logger = new Logger(OutboxProcessor.name);
  private readonly handlers: Map<string, OutboxHandler>;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(OUTBOX_HANDLERS) handlers: OutboxHandler[],
  ) {
    this.handlers = new Map(handlers.map((h) => [h.type, h]));
  }

  /** Processa um lote. Seguro para várias instâncias do worker (FOR UPDATE SKIP LOCKED). */
  async processBatch(limit = 20): Promise<number> {
    return this.db.transaction().execute(async (trx) => {
      const events = await trx
        .selectFrom('outbox_events')
        .selectAll()
        .where('processed_at', 'is', null)
        .where('failed_at', 'is', null)
        .where('available_at', '<=', sql<Date>`now()`)
        .orderBy('id')
        .limit(limit)
        .forUpdate()
        .skipLocked()
        .execute();

      for (const event of events) {
        const handler = this.handlers.get(event.type);
        try {
          if (!handler) throw new Error(`Sem handler para o evento "${event.type}"`);
          await handler.handle(event.payload);
          await trx
            .updateTable('outbox_events')
            .set({
              processed_at: new Date(),
              payload: JSON.stringify(handler.redact?.(event.payload) ?? event.payload),
            })
            .where('id', '=', event.id)
            .execute();
        } catch (error) {
          const attempts = event.attempts + 1;
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Evento ${event.id} (${event.type}) falhou: ${message}`);
          await trx
            .updateTable('outbox_events')
            .set({
              attempts,
              last_error: message.slice(0, 1000),
              available_at: new Date(Date.now() + 2 ** attempts * 1000),
              ...(attempts >= MAX_ATTEMPTS ? { failed_at: new Date() } : {}),
            })
            .where('id', '=', event.id)
            .execute();
        }
      }
      return events.length;
    });
  }
}
