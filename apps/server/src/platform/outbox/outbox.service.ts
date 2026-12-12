import { Injectable } from '@nestjs/common';
import type { DbExecutor } from '../database/database.js';

/**
 * Outbox transacional: o evento é gravado na mesma transação da mudança de estado
 * e processado depois pelo worker. Evita "gravei no banco mas o e-mail não saiu" (e o inverso).
 */
@Injectable()
export class OutboxService {
  async publish(db: DbExecutor, type: string, payload: Record<string, unknown>): Promise<void> {
    await db
      .insertInto('outbox_events')
      .values({ type, payload: JSON.stringify(payload) })
      .execute();
  }
}
