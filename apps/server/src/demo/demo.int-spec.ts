import { readFileSync, statSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  createTestContext,
  mediaFetchStub,
  PASSWORD,
  registerVerified,
  resetState,
  type TestContext,
} from '../test/helpers.js';
import { CatalogSyncService } from '../modules/catalog/application/catalog-sync.service.js';
import { MediaProcessor } from '../modules/media/application/media-processor.js';
import { ObjectStorage } from '../platform/storage/object-storage.js';
import { FIXTURE_IDS, removeTestData } from '../maintenance/test-data.js';
import { DEMO_FILMS } from './demo-catalog.js';
import { demoServiceFrom } from './demo.factory.js';
import { DEMO_ACCOUNTS, DemoAlreadySeededError, type DemoService } from './demo.service.js';

/*
 * Demonstração (ADR 0033) contra PostgreSQL, S3 e FFmpeg reais. O Internet Archive
 * responde com respostas no formato da API de metadados, sem rede: cada item tem um único arquivo
 * h.264, que é o clipe sintético dos testes.
 */
let ctx: TestContext;
let demo: DemoService;
let processor: MediaProcessor;
let storage: ObjectStorage;
const clipPath = inject('clipPath');
const clip = readFileSync(clipPath);
const job = { id: '00000000-0000-7000-8000-000000000000', attempts: 1, max_attempts: 3 } as never;

beforeAll(async () => {
  ctx = await createTestContext();
  demo = demoServiceFrom(ctx.app);
  processor = ctx.app.get(MediaProcessor);
  storage = ctx.app.get(ObjectStorage);
}, 60_000);
beforeEach(async () => {
  await resetState(ctx);
  const requested: string[] = [];
  mediaFetchStub.handler = async (input) => {
    const url = String(input);
    requested.push(url);
    const film = DEMO_FILMS.find((f) => url.includes(`/${f.identifier}`));
    if (film && url.endsWith(`/metadata/${film.identifier}`)) {
      return Response.json({
        files: [
          { name: `${film.identifier}.ogv`, format: 'Ogg Video', size: '999' },
          {
            name: `${film.identifier}.mp4`,
            format: 'h.264',
            size: String(statSync(clipPath).size),
          },
        ],
      });
    }
    if (film && url.endsWith(`/download/${film.identifier}/${film.identifier}.mp4`)) {
      return new Response(clip);
    }
    return new Response(null, { status: 404 });
  };
});
afterAll(() => ctx.close());

const seed = (video: Parameters<DemoService['seed']>[0]['video'] = { kind: 'archive' }) =>
  demo.seed({ password: PASSWORD, video });

async function login(email: string) {
  return ctx.http.post('/v1/auth/login').send({ email, password: PASSWORD, delivery: 'body' });
}

describe('demo:seed', () => {
  it('cria contas, títulos licenciados em quatro olhos e vídeos', async () => {
    const { accounts, titleIds } = await seed();

    // Contas prontas para entrar, com as funções certas e o perfil infantil.
    for (const account of Object.values(DEMO_ACCOUNTS)) {
      expect((await login(account.email)).status).toBe(200);
    }
    const roles = await ctx.db
      .selectFrom('user_roles as ur')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .select(['ur.user_id', 'r.key'])
      .execute();
    const rolesOf = (id: string) =>
      roles
        .filter((r) => r.user_id === id)
        .map((r) => r.key)
        .sort();
    expect(rolesOf(accounts.viewer)).toEqual(['viewer']);
    expect(rolesOf(accounts.curator)).toEqual(['admin', 'viewer']);
    const profiles = await ctx.db
      .selectFrom('profiles')
      .select(['name', 'is_kids', 'max_maturity_rating_id'])
      .where('user_id', '=', accounts.viewer)
      .orderBy('created_at')
      .execute();
    expect(profiles).toEqual([
      { name: 'Espectador', is_kids: false, max_maturity_rating_id: null },
      { name: 'Crianças', is_kids: true, max_maturity_rating_id: 'BR-L' },
    ]);

    // Títulos com sinopse em português e licença aprovada por outra pessoa.
    expect(titleIds).toHaveLength(DEMO_FILMS.length);
    const pt = await ctx.db
      .selectFrom('title_localizations')
      .select('title')
      .where('locale', '=', 'pt-BR')
      .orderBy('title')
      .execute();
    expect(pt.map((l) => l.title)).toEqual(DEMO_FILMS.map((f) => f.pt.title).sort());
    const licenses = await ctx.db.selectFrom('licenses').selectAll().execute();
    expect(licenses).toHaveLength(DEMO_FILMS.length);
    for (const license of licenses) {
      expect(license).toMatchObject({
        status: 'approved',
        created_by: accounts.curator,
        reviewed_by: accounts.reviewer,
        allows_streaming: true,
      });
    }
    const voyage = licenses.find((l) =>
      l.source_url?.endsWith('le-voyage-dans-la-lune-1902-georges-melies'),
    );
    expect(voyage).toMatchObject({ kind: 'public_domain', valid_from: '1973-01-01' });
    const actions = await ctx.db.selectFrom('audit_logs').select('action').execute();
    expect(actions.filter((a) => a.action === 'license.approved')).toHaveLength(licenses.length);

    // Um pedido de importação por título; o primeiro passa pelo worker até ficar pronto.
    const assets = await ctx.db.selectFrom('media_assets').selectAll().execute();
    expect(assets).toHaveLength(DEMO_FILMS.length);
    expect(assets.every((a) => a.source === 'internet_archive')).toBe(true);
    const first = assets.find((a) => a.title_id === titleIds[0])!;
    await processor.importArchive(first.id, job);
    await processor.process(first.id, job);
    expect((await demo.mediaStatus()).find((s) => s.titleId === titleIds[0])?.status).toBe('ready');

    await expect(seed()).rejects.toBeInstanceOf(DemoAlreadySeededError);
  }, 120_000);

  it('sem internet, envia um arquivo local pelo mesmo caminho do painel', async () => {
    await seed({ kind: 'file', path: clipPath });
    const assets = await ctx.db.selectFrom('media_assets').selectAll().execute();
    expect(assets).toHaveLength(DEMO_FILMS.length);
    expect(assets.every((a) => a.source === 'upload' && a.status === 'queued')).toBe(true);
  }, 60_000);
});

describe('demo:clean', () => {
  it('remove exatamente o que a demonstração criou, com a mídia no S3', async () => {
    await registerVerified(ctx, 'pessoa@exemplo.org');
    const sync = ctx.app.get(CatalogSyncService);
    await sync.importFromTmdb(FIXTURE_IDS[0]!);
    const { titleIds } = await seed();
    const asset = await ctx.db
      .selectFrom('media_assets')
      .selectAll()
      .where('title_id', '=', titleIds[0]!)
      .executeTakeFirstOrThrow();
    await processor.importArchive(asset.id, job);
    await processor.process(asset.id, job);
    expect(await storage.list(`packages/${asset.id}/`)).not.toHaveLength(0);

    expect(await demo.clean()).toEqual({
      titles: DEMO_FILMS.length,
      users: Object.keys(DEMO_ACCOUNTS).length,
    });
    expect(await storage.list(`packages/${asset.id}/`)).toHaveLength(0);
    expect(await storage.list(asset.master_key)).toHaveLength(0);
    const count = async (table: 'users' | 'titles' | 'licenses' | 'demo_records') =>
      Number(
        (
          await ctx.db
            .selectFrom(table)
            .select((eb) => eb.fn.countAll<string>().as('n'))
            .executeTakeFirstOrThrow()
        ).n,
      );
    // Fica o que não é da demonstração: a outra conta e o título importado à parte.
    expect(await count('users')).toBe(1);
    expect(await count('titles')).toBe(1);
    expect(await count('licenses')).toBe(0);
    expect(await count('demo_records')).toBe(0);
    expect(await demo.isSeeded()).toBe(false);
    // Pode carregar de novo depois de limpar.
    await seed({ kind: 'file', path: clipPath });
  }, 120_000);
});

describe('test:cleanup', () => {
  it('remove contas, denúncias e títulos dos testes; preserva o resto', async () => {
    const { titleIds } = await seed({ kind: 'file', path: clipPath });
    await registerVerified(ctx, 'e2e-ana-1@exemplo.org');
    await registerVerified(ctx, 'carga-7@exemplo.org');
    await registerVerified(ctx, 'pessoa@exemplo.org');
    await ctx.app.get(CatalogSyncService).importFromTmdb(FIXTURE_IDS[0]!);
    await ctx.db
      .insertInto('moderation_reports')
      .values({
        kind: 'takedown',
        reason: 'copyright',
        status: 'unconfirmed',
        // Denúncia de teste sobre um título da demonstração: sai, e o título fica.
        title_id: titleIds[0]!,
        claimant_name: 'Estúdio E2E',
        work_description: 'Teste.',
        claimant_email: 'e2e-estudio-1@exemplo.org',
      })
      .execute();

    const removed = await removeTestData(ctx.db);
    expect(removed).toMatchObject({ users: 2, titles: 1, reports: 1 });

    const emails = await ctx.db.selectFrom('users').select('email').orderBy('email').execute();
    expect(emails.map((e) => e.email)).toEqual(
      [...Object.values(DEMO_ACCOUNTS).map((a) => a.email), 'pessoa@exemplo.org'].sort(),
    );
    expect(await demo.isSeeded()).toBe(true);
  }, 60_000);
});
