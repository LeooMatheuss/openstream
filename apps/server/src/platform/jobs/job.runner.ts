import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { KYSELY, type Db } from '../database/database.js';
import type { Job } from '../database/schema.js';

export interface JobHandler {
  readonly type: string;
  /** Tempo máximo esperado de execução; depois disso outra instância pode retomar a tarefa. */
  readonly leaseSeconds?: number;
  handle(payload: Record<string, unknown>, job: Job): Promise<void>;
}

/** Erro que não adianta repetir (ex.: configuração ausente, dado inválido). */
export class PermanentJobError extends Error {}

export const JOB_HANDLERS = Symbol('JOB_HANDLERS');
const DEFAULT_LEASE_SECONDS = 300;

/** Atraso exponencial com teto de 1 hora: 30 s, 1 min, 2 min, 4 min... */
export function retryDelayMs(attempts: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 3_600_000);
}

@Injectable()
export class JobRunner {
  private readonly logger = new Logger(JobRunner.name);
  private readonly handlers: Map<string, JobHandler>;

  constructor(
    @Inject(KYSELY) private readonly db: Db,
    @Inject(JOB_HANDLERS) handlers: JobHandler[],
  ) {
    this.handlers = new Map(handlers.map((h) => [h.type, h]));
  }

  /**
   * Reserva até `limit` tarefas prontas (ou com aluguel vencido) e as executa em paralelo.
   * Seguro para várias instâncias do worker. Retorna quantas foram executadas.
   */
  async runBatch(limit = 4): Promise<number> {
    const jobs = await this.claim(limit);
    await Promise.all(jobs.map((job) => this.execute(job)));
    return jobs.length;
  }

  private readonly running = new Set<Promise<void>>();

  /**
   * Inicia tarefas até haver `capacity` em execução e retorna sem esperar por elas: uma tarefa longa
   * (download de um vídeo do acervo, conversão) não segura a outbox (e-mails, índice de busca) nem as
   * outras tarefas. Retorna quantas foram iniciadas.
   */
  async startAvailable(capacity = 4): Promise<number> {
    const free = capacity - this.running.size;
    if (free <= 0) return 0;
    const jobs = await this.claim(free);
    for (const job of jobs) {
      const run = this.execute(job).finally(() => this.running.delete(run));
      this.running.add(run);
    }
    return jobs.length;
  }

  /** Espera as tarefas em execução terminarem (desligamento do worker). */
  async drain(): Promise<void> {
    while (this.running.size) await Promise.all([...this.running]);
  }

  private async claim(limit: number): Promise<Job[]> {
    const types = [...this.handlers.keys()];
    if (!types.length) return [];
    const result = await sql<Job>`
      UPDATE jobs SET
        status = 'running',
        attempts = attempts + 1,
        locked_until = now() + make_interval(secs => CASE type
          ${sql.join(
            [...this.handlers.values()].map(
              (h) => sql`WHEN ${h.type} THEN ${h.leaseSeconds ?? DEFAULT_LEASE_SECONDS}::int`,
            ),
            sql` `,
          )}
          ELSE ${DEFAULT_LEASE_SECONDS}::int END)
      WHERE id IN (
        SELECT id FROM jobs
        WHERE type IN (${sql.join(types)})
          AND ((status = 'queued' AND run_at <= now())
            OR (status = 'running' AND locked_until < now()))
        ORDER BY run_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *
    `.execute(this.db);
    return result.rows;
  }

  private async execute(job: Job): Promise<void> {
    const handler = this.handlers.get(job.type);
    try {
      if (!handler) throw new PermanentJobError(`Sem handler para a tarefa "${job.type}"`);
      await handler.handle(job.payload, job);
      await this.db
        .updateTable('jobs')
        .set({ status: 'succeeded', finished_at: new Date(), locked_until: null, last_error: null })
        .where('id', '=', job.id)
        .execute();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const giveUp = error instanceof PermanentJobError || job.attempts >= job.max_attempts;
      this.logger.warn(`Tarefa ${job.id} (${job.type}) falhou [${job.attempts}]: ${message}`);
      await this.db
        .updateTable('jobs')
        .set({
          status: giveUp ? 'failed' : 'queued',
          last_error: message.slice(0, 2000),
          locked_until: null,
          ...(giveUp
            ? { finished_at: new Date() }
            : { run_at: new Date(Date.now() + retryDelayMs(job.attempts)) }),
        })
        .where('id', '=', job.id)
        .execute();
    }
  }
}
