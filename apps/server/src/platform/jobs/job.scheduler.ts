import { Inject, Injectable } from '@nestjs/common';
import { JobsService } from './jobs.service.js';

export interface RecurringJob {
  type: string;
  intervalMinutes: number;
  payload?: Record<string, unknown>;
  /** Permite desligar a recorrência (ex.: fonte externa sem credenciais configuradas). */
  enabled?: () => boolean;
}

export const RECURRING_JOBS = Symbol('RECURRING_JOBS');

/**
 * Agenda tarefas recorrentes. Cada período gera uma única tarefa (chave de deduplicação
 * `tipo@período`), mesmo com várias instâncias do worker.
 */
@Injectable()
export class JobScheduler {
  constructor(
    private readonly jobs: JobsService,
    @Inject(RECURRING_JOBS) private readonly recurring: RecurringJob[],
  ) {}

  async tick(now = Date.now()): Promise<void> {
    for (const job of this.recurring) {
      if (job.enabled && !job.enabled()) continue;
      const period = Math.floor(now / (job.intervalMinutes * 60_000));
      await this.jobs.enqueue(job.type, job.payload ?? {}, {
        dedupeKey: `${job.type}@${period}`,
      });
    }
  }
}
