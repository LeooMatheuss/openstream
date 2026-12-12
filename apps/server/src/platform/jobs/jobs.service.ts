import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db, type DbExecutor } from '../database/database.js';

export interface EnqueueOptions {
  /** Evita duplicatas: só uma tarefa com a mesma chave existe enquanto não for removida pela limpeza. */
  dedupeKey?: string;
  runAt?: Date;
  maxAttempts?: number;
}

/**
 * Fila de tarefas no PostgreSQL (ADR 0010). Diferente da outbox, as tarefas podem ser longas
 * (chamadas a APIs externas) e por isso usam um "aluguel" (`locked_until`) em vez de manter
 * uma transação aberta durante a execução.
 */
@Injectable()
export class JobsService {
  constructor(@Inject(KYSELY) private readonly db: Db) {}

  /** Retorna o id da tarefa criada, ou `null` se já havia uma com a mesma `dedupeKey`. */
  async enqueue(
    type: string,
    payload: Record<string, unknown> = {},
    options: EnqueueOptions = {},
    db: DbExecutor = this.db,
  ): Promise<string | null> {
    const row = await db
      .insertInto('jobs')
      .values({
        type,
        payload: JSON.stringify(payload),
        dedupe_key: options.dedupeKey ?? null,
        ...(options.runAt ? { run_at: options.runAt } : {}),
        ...(options.maxAttempts ? { max_attempts: options.maxAttempts } : {}),
      })
      .onConflict((oc) => oc.column('dedupe_key').doNothing())
      .returning('id')
      .executeTakeFirst();
    return row?.id ?? null;
  }

  /** Contagem por tipo e situação, para o painel. */
  async stats() {
    return this.db
      .selectFrom('jobs')
      .select(['type', 'status', (eb) => eb.fn.countAll<string>().as('count')])
      .groupBy(['type', 'status'])
      .orderBy('type')
      .execute()
      .then((rows) =>
        rows.map((r) => ({ type: r.type, status: r.status, count: Number(r.count) })),
      );
  }

  async recentFailures(limit = 20) {
    return this.db
      .selectFrom('jobs')
      .select(['id', 'type', 'payload', 'attempts', 'last_error', 'finished_at'])
      .where('status', '=', 'failed')
      .orderBy('finished_at', 'desc')
      .limit(limit)
      .execute();
  }

  /** Remove tarefas concluídas há mais de `days` dias (chamado pela manutenção do worker). */
  async purgeFinished(days: number): Promise<void> {
    await this.db
      .deleteFrom('jobs')
      .where('finished_at', '<', sql<Date>`now() - make_interval(days => ${days})`)
      .execute();
  }

  /**
   * Renova a concessão de uma tarefa em execução (tarefas longas, como a conversão de vídeo).
   * Retorna `false` se a tarefa não está mais com este worker (ex.: foi retomada por outro).
   */
  async extendLease(jobId: string, seconds: number): Promise<boolean> {
    const result = await this.db
      .updateTable('jobs')
      .set({ locked_until: sql<Date>`now() + make_interval(secs => ${seconds}::int)` })
      .where('id', '=', jobId)
      .where('status', '=', 'running')
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }
}
