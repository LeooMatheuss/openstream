import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext, resetState, type TestContext } from '../../test/helpers.js';
import { JobRunner, PermanentJobError, retryDelayMs, type JobHandler } from './job.runner.js';
import { JobScheduler } from './job.scheduler.js';
import { JobsService } from './jobs.service.js';

let ctx: TestContext;
let jobs: JobsService;
beforeAll(async () => {
  ctx = await createTestContext();
  jobs = new JobsService(ctx.db);
});
beforeEach(() => resetState(ctx));
afterAll(() => ctx.close());

const status = (id: string) =>
  ctx.db.selectFrom('jobs').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

describe('fila de tarefas', () => {
  it('executa e marca como concluída', async () => {
    const handle = vi.fn<JobHandler['handle']>().mockResolvedValue();
    const runner = new JobRunner(ctx.db, [{ type: 'teste.ok', handle }]);
    const id = (await jobs.enqueue('teste.ok', { valor: 1 }))!;

    expect(await runner.runBatch()).toBe(1);
    expect(handle).toHaveBeenCalledWith({ valor: 1 }, expect.objectContaining({ id }));
    expect(await status(id)).toMatchObject({ status: 'succeeded', attempts: 1 });
    expect(await runner.runBatch()).toBe(0);
  });

  it('deduplica pela chave', async () => {
    expect(await jobs.enqueue('teste.ok', {}, { dedupeKey: 'k' })).not.toBeNull();
    expect(await jobs.enqueue('teste.ok', {}, { dedupeKey: 'k' })).toBeNull();
  });

  it('reagenda com atraso exponencial e desiste após o limite', async () => {
    const runner = new JobRunner(ctx.db, [
      { type: 'teste.falha', handle: () => Promise.reject(new Error('fora do ar')) },
    ]);
    const id = (await jobs.enqueue('teste.falha', {}, { maxAttempts: 2 }))!;

    await runner.runBatch();
    const first = await status(id);
    expect(first).toMatchObject({ status: 'queued', attempts: 1, last_error: 'fora do ar' });
    expect(first.run_at.getTime()).toBeGreaterThan(Date.now() + retryDelayMs(1) - 5_000);

    await ctx.db.updateTable('jobs').set({ run_at: new Date() }).where('id', '=', id).execute();
    await runner.runBatch();
    expect(await status(id)).toMatchObject({ status: 'failed', attempts: 2 });
  });

  it('não repete erros permanentes', async () => {
    const runner = new JobRunner(ctx.db, [
      {
        type: 'teste.perm',
        handle: () => Promise.reject(new PermanentJobError('sem configuração')),
      },
    ]);
    const id = (await jobs.enqueue('teste.perm'))!;
    await runner.runBatch();
    expect(await status(id)).toMatchObject({ status: 'failed', attempts: 1 });
  });

  it('retoma tarefas com aluguel vencido (worker que caiu)', async () => {
    const id = (await jobs.enqueue('teste.ok'))!;
    await ctx.db
      .updateTable('jobs')
      .set({ status: 'running', attempts: 1, locked_until: sql<Date>`now() - interval '1 minute'` })
      .where('id', '=', id)
      .execute();
    const runner = new JobRunner(ctx.db, [{ type: 'teste.ok', handle: () => Promise.resolve() }]);
    expect(await runner.runBatch()).toBe(1);
    expect(await status(id)).toMatchObject({ status: 'succeeded', attempts: 2 });
  });

  it('duas instâncias não executam a mesma tarefa', async () => {
    let calls = 0;
    const handler: JobHandler = {
      type: 'teste.lento',
      handle: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 200));
      },
    };
    await jobs.enqueue('teste.lento');
    const [a, b] = await Promise.all([
      new JobRunner(ctx.db, [handler]).runBatch(),
      new JobRunner(ctx.db, [handler]).runBatch(),
    ]);
    expect(a + b).toBe(1);
    expect(calls).toBe(1);
  });

  it('tarefa longa não segura o worker: novas tarefas entram até a capacidade', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const quick = vi.fn<JobHandler['handle']>().mockResolvedValue();
    const runner = new JobRunner(ctx.db, [
      { type: 'teste.longo', handle: () => gate },
      { type: 'teste.ok', handle: quick },
    ]);
    const slow = (await jobs.enqueue('teste.longo'))!;
    expect(await runner.startAvailable(2)).toBe(1);

    // Com a longa em execução, a próxima começa e termina sem esperar por ela.
    const fast = (await jobs.enqueue('teste.ok'))!;
    expect(await runner.startAvailable(2)).toBe(1);
    await vi.waitFor(async () => expect((await status(fast)).status).toBe('succeeded'));
    expect((await status(slow)).status).toBe('running');

    // Sem vaga: com a capacidade ocupada, nada é reservado.
    await jobs.enqueue('teste.longo');
    await jobs.enqueue('teste.longo');
    expect(await runner.startAvailable(2)).toBe(1);
    expect(await runner.startAvailable(2)).toBe(0);

    release();
    await runner.drain();
    expect((await status(slow)).status).toBe('succeeded');
  });

  it('agenda recorrências uma vez por período e respeita o desligamento', async () => {
    const scheduler = new JobScheduler(jobs, [
      { type: 'teste.diaria', intervalMinutes: 24 * 60 },
      { type: 'teste.desligada', intervalMinutes: 60, enabled: () => false },
    ]);
    await scheduler.tick(Date.UTC(2026, 0, 1, 10));
    await scheduler.tick(Date.UTC(2026, 0, 1, 20));
    await scheduler.tick(Date.UTC(2026, 0, 2, 1));
    const rows = await ctx.db.selectFrom('jobs').select('type').execute();
    expect(rows.map((r) => r.type)).toEqual(['teste.diaria', 'teste.diaria']);
  });
});
