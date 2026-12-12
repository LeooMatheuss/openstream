import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OutboxProcessor } from '../../platform/outbox/outbox.processor.js';
import {
  bearer,
  createTestContext,
  grantRole,
  loginBearer,
  registerVerified,
  resetState,
  type TestContext,
} from '../../test/helpers.js';
import { CATALOG_JOBS, CatalogSyncService } from './application/catalog-sync.service.js';
import { SearchIndexer, SearchIndexOutboxHandler } from './application/search-indexer.service.js';

let ctx: TestContext;
let sync: CatalogSyncService;
beforeAll(async () => {
  ctx = await createTestContext();
  sync = ctx.app.get(CatalogSyncService);
});
beforeEach(() => resetState(ctx));
afterAll(() => ctx.close());

const FIXTURE_TITLES = [
  'movie/10331',
  'movie/653',
  'movie/1999990001',
  'movie/1999990002',
  'tv/1999990003',
];

async function seedCatalog() {
  for (const id of FIXTURE_TITLES) await sync.importFromTmdb(id);
}

async function titleId(tmdbId: string) {
  const row = await ctx.db
    .selectFrom('title_external_ids')
    .select('title_id')
    .where('source', '=', 'tmdb')
    .where('external_id', '=', tmdbId)
    .executeTakeFirstOrThrow();
  return row.title_id;
}

/** Cria uma conta, entra e seleciona um perfil (infantil com limite BR-10, se pedido). */
async function viewer(email: string, kids = false) {
  await registerVerified(ctx, email);
  const { accessToken } = await loginBearer(ctx, email);
  const auth = bearer(accessToken);
  let profileId: string;
  if (kids) {
    const res = await ctx.http
      .post('/v1/me/profiles')
      .set(auth)
      .send({ name: 'Criança', isKids: true, maxMaturityRatingId: 'BR-10' })
      .expect(201);
    profileId = res.body.id;
  } else {
    profileId = (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body[0].id;
  }
  await ctx.http.post(`/v1/me/profiles/${profileId}/select`).set(auth).send({}).expect(200);
  return auth;
}

async function admin(email = 'admin@exemplo.org') {
  await registerVerified(ctx, email);
  await grantRole(ctx, email, 'admin');
  return bearer((await loginBearer(ctx, email)).accessToken);
}

const handler = (type: string) => sync.handlers(1, 50).find((h) => h.type === type)!;
const runJob = (type: string, payload: Record<string, unknown> = {}) =>
  handler(type).handle(payload, {} as never);

async function flushSearchEvents() {
  const processor = new OutboxProcessor(ctx.db, [ctx.app.get(SearchIndexOutboxHandler)]);
  while ((await processor.processBatch(100)) > 0);
}

describe('importação do TMDB', () => {
  it('grava o filme completo e reimportar não duplica', async () => {
    const first = await sync.importFromTmdb('movie/10331');
    expect(first).toMatchObject({ created: true });
    const second = await sync.importFromTmdb('movie/10331');
    expect(second).toEqual({ titleId: first!.titleId, created: false });

    const title = await ctx.db
      .selectFrom('titles')
      .selectAll()
      .where('id', '=', first!.titleId)
      .executeTakeFirstOrThrow();
    expect(title).toMatchObject({
      kind: 'movie',
      original_title: 'Night of the Living Dead',
      release_date: '1968-10-01',
      release_year: 1968,
      maturity_rating_id: 'BR-16',
      status: 'published',
    });
    const count = async (
      table: 'title_credits' | 'title_localizations' | 'title_offers' | 'title_genres',
    ) =>
      (
        await ctx.db
          .selectFrom(table)
          .select('title_id')
          .where('title_id', '=', first!.titleId)
          .execute()
      ).length;
    expect(await count('title_credits')).toBe(3);
    expect(await count('title_localizations')).toBe(2);
    expect(await count('title_offers')).toBe(1);
    expect(await count('title_genres')).toBe(2);
    const ids = await ctx.db
      .selectFrom('title_external_ids')
      .select(['source', 'external_id'])
      .where('title_id', '=', first!.titleId)
      .orderBy('source')
      .execute();
    expect(ids).toEqual([
      { source: 'imdb', external_id: 'tt0063350' },
      { source: 'tmdb', external_id: 'movie/10331' },
    ]);
    // Cada importação agenda a atualização do índice de busca.
    const events = await ctx.db.selectFrom('outbox_events').select('type').execute();
    expect(events.filter((e) => e.type === 'search.index_title')).toHaveLength(2);
  });

  it('grava séries com temporadas e episódios', async () => {
    const { titleId: id } = (await sync.importFromTmdb('tv/1999990003'))!;
    const seasons = await ctx.db
      .selectFrom('seasons')
      .innerJoin('episodes', 'episodes.season_id', 'seasons.id')
      .select(['seasons.season_number', 'episodes.episode_number'])
      .where('seasons.title_id', '=', id)
      .execute();
    expect(seasons).toHaveLength(4);
    await sync.importFromTmdb('tv/1999990003');
    expect(
      await ctx.db.selectFrom('seasons').select('id').where('title_id', '=', id).execute(),
    ).toHaveLength(2);
  });

  it('preserva a decisão editorial ao reimportar', async () => {
    const { titleId: id } = (await sync.importFromTmdb('movie/653'))!;
    await ctx.db
      .updateTable('titles')
      .set({ status: 'hidden', hidden_reason: 'teste' })
      .where('id', '=', id)
      .execute();
    await sync.importFromTmdb('movie/653');
    expect(
      (
        await ctx.db
          .selectFrom('titles')
          .select('status')
          .where('id', '=', id)
          .executeTakeFirstOrThrow()
      ).status,
    ).toBe('hidden');
  });

  it('enfileira listas sem duplicar e ignora conteúdo adulto', async () => {
    await runJob(CATALOG_JOBS.tmdbLists);
    const queued = await ctx.db
      .selectFrom('jobs')
      .select('payload')
      .where('type', '=', CATALOG_JOBS.tmdbImport)
      .execute();
    expect(queued.map((j) => j.payload.externalId).sort()).toEqual([
      'movie/10331',
      'movie/1999990001',
      'movie/1999990002',
      'movie/653',
      'tv/1999990003',
    ]);
    await runJob(CATALOG_JOBS.tmdbLists);
    expect(
      await ctx.db
        .selectFrom('jobs')
        .select('id')
        .where('type', '=', CATALOG_JOBS.tmdbImport)
        .execute(),
    ).toHaveLength(5);
    const run = await ctx.db
      .selectFrom('sync_runs')
      .selectAll()
      .orderBy('started_at')
      .executeTakeFirstOrThrow();
    expect(run).toMatchObject({ kind: 'tmdb-lists', status: 'succeeded', stats: { queued: 5 } });
  });

  it('atualiza pelas alterações do TMDB só o que já está no catálogo', async () => {
    await sync.importFromTmdb('movie/10331');
    await runJob(CATALOG_JOBS.tmdbChanges);
    const queued = await ctx.db
      .selectFrom('jobs')
      .select('payload')
      .where('type', '=', CATALOG_JOBS.tmdbImport)
      .execute();
    expect(queued.map((j) => j.payload.externalId)).toEqual(['movie/10331']);
  });

  it('atualiza gêneros e serviços', async () => {
    await runJob(CATALOG_JOBS.tmdbReference);
    expect(await ctx.db.selectFrom('genres').select('id').execute()).toHaveLength(6);
    const providers = await ctx.db
      .selectFrom('watch_providers')
      .select(['id', 'display_priority'])
      .orderBy('id')
      .execute();
    expect(providers).toContainEqual({ id: 'tmdb-8', display_priority: 1 });
  });
});

describe('Internet Archive (resposta real gravada)', () => {
  it('liga automaticamente as correspondências seguras e manda o resto para revisão', async () => {
    await sync.importFromTmdb('movie/10331');
    await sync.importFromTmdb('movie/653');
    await runJob(CATALOG_JOBS.archiveSync);

    const run = await ctx.db.selectFrom('sync_runs').selectAll().executeTakeFirstOrThrow();
    expect(run.stats).toEqual({ seen: 6, linked: 5, review: 1 });
    const archiveIds = async (tmdb: string) =>
      (
        await ctx.db
          .selectFrom('title_external_ids')
          .select('external_id')
          .where('source', '=', 'internet_archive')
          .where('title_id', '=', await titleId(tmdb))
          .execute()
      ).map((r) => r.external_id);
    expect(await archiveIds('movie/10331')).toHaveLength(4);
    expect(await archiveIds('movie/653')).toEqual(['Nosferatu_DVD_quality']);
    const pending = await ctx.db
      .selectFrom('match_candidates')
      .select(['external_id', 'status'])
      .execute();
    expect(pending).toEqual([{ external_id: 'HisNewJobCharlesChaplin-1915', status: 'pending' }]);

    // Segunda execução: atualiza os vínculos, sem duplicar ofertas.
    await runJob(CATALOG_JOBS.archiveSync);
    const offers = await ctx.db
      .selectFrom('title_offers')
      .select('external_ref')
      .where('provider_id', '=', 'internet-archive')
      .execute();
    expect(offers).toHaveLength(5);
  });

  it('com catálogo vazio, importa do TMDB o título correspondente', async () => {
    await runJob(CATALOG_JOBS.archiveSync);
    const titles = await ctx.db
      .selectFrom('titles')
      .select('original_title')
      .orderBy('original_title')
      .execute();
    expect(titles.map((t) => t.original_title)).toEqual([
      'Night of the Living Dead',
      'Nosferatu, eine Symphonie des Grauens',
    ]);
  });
});

describe('Wikidata (resposta real gravada)', () => {
  it('liga títulos ao Wikidata e guarda a situação de direitos como indício', async () => {
    await sync.importFromTmdb('movie/10331');
    await sync.importFromTmdb('movie/653');
    await runJob(CATALOG_JOBS.wikidataEnrich);
    const rows = await ctx.db
      .selectFrom('title_external_ids')
      .select(['external_id', 'metadata'])
      .where('source', '=', 'wikidata')
      .orderBy('external_id')
      .execute();
    expect(rows).toEqual([
      {
        external_id: 'Q151895',
        metadata: {
          copyrightStatus: [{ id: 'Q50423863', label: 'protegido por direitos autorais' }],
        },
      },
      {
        external_id: 'Q623051',
        metadata: { copyrightStatus: [{ id: 'Q19652', label: 'domínio público' }] },
      },
    ]);
    const checked = await ctx.db.selectFrom('titles').select('wikidata_checked_at').execute();
    expect(checked.every((t) => t.wikidata_checked_at !== null)).toBe(true);
  });
});

describe('API do catálogo', () => {
  it('exige um perfil ativo', async () => {
    await registerVerified(ctx, 'sem-perfil@exemplo.org');
    const { accessToken } = await loginBearer(ctx, 'sem-perfil@exemplo.org');
    const res = await ctx.http.get('/v1/catalog/home').set(bearer(accessToken)).expect(409);
    expect(res.body.code).toBe('PROFILE_NOT_SELECTED');
  });

  it('monta a página inicial conforme o perfil', async () => {
    await seedCatalog();
    const adult = await viewer('adulto@exemplo.org');
    const kids = await viewer('familia@exemplo.org', true);

    const home = (await ctx.http.get('/v1/catalog/home').set(adult).expect(200)).body.rows as {
      key: string;
      items: { title: string; free: boolean }[];
    }[];
    const row = (key: string) => home.find((r) => r.key === key)?.items.map((i) => i.title);
    expect(row('trending')).toEqual([
      'Aventura no Jardim',
      'Noite Sem Fim',
      'Crônicas do Vale',
      'A Noite dos Mortos-Vivos',
      'Nosferatu',
    ]);
    expect(row('free')).toEqual(['A Noite dos Mortos-Vivos']);
    expect(row('series')).toEqual(['Crônicas do Vale']);
    expect(home.some((r) => r.key === 'genre-27')).toBe(true);

    const kidsHome = (await ctx.http.get('/v1/catalog/home').set(kids).expect(200)).body.rows as {
      items: { title: string }[];
    }[];
    const kidsTitles = new Set(kidsHome.flatMap((r) => r.items.map((i) => i.title)));
    expect([...kidsTitles]).toEqual(['Aventura no Jardim']);

    const genres = (await ctx.http.get('/v1/genres').set(kids).expect(200)).body;
    expect(genres.map((g: { name: string }) => g.name)).toEqual(['Animação', 'Família']);
  });

  it('mostra detalhes, temporadas e pessoas, sem revelar títulos acima da classificação', async () => {
    await seedCatalog();
    const adult = await viewer('adulto@exemplo.org');
    const kids = await viewer('familia@exemplo.org', true);

    const notld = await titleId('movie/10331');
    const detail = (await ctx.http.get(`/v1/titles/${notld}`).set(adult).expect(200)).body;
    expect(detail).toMatchObject({
      title: 'A Noite dos Mortos-Vivos',
      originalTitle: 'Night of the Living Dead',
      year: 1968,
      runtimeMinutes: 96,
      maturityRating: { id: 'BR-16', code: '16' },
      posterUrl: 'https://image.tmdb.org/t/p/w500/notld-poster.jpg',
      watch: {
        region: 'BR',
        link: expect.stringContaining('themoviedb.org/movie/10331'),
        providers: [{ id: 'tmdb-300', name: 'Pluto TV', types: ['ads'] }],
      },
    });
    expect(detail.crew).toEqual([
      expect.objectContaining({ name: 'George A. Romero', job: 'Director' }),
    ]);
    expect(detail.externalLinks.map((l: { url: string }) => l.url)).toEqual(
      expect.arrayContaining([
        'https://www.themoviedb.org/movie/10331',
        'https://www.imdb.com/title/tt0063350/',
      ]),
    );
    await ctx.http.get(`/v1/titles/${notld}`).set(kids).expect(404);
    await ctx.http
      .get(`/v1/titles/${await titleId('movie/1999990002')}`)
      .set(kids)
      .expect(404);

    const series = await titleId('tv/1999990003');
    const season = (await ctx.http.get(`/v1/titles/${series}/seasons/1`).set(adult).expect(200))
      .body;
    expect(season.episodes.map((e: { name: string }) => e.name)).toEqual([
      'Episódio 1',
      'Episódio 2',
    ]);
    await ctx.http.get(`/v1/titles/${series}/seasons/9`).set(adult).expect(404);
    await ctx.http.get(`/v1/titles/${series}/seasons/1`).set(kids).expect(404);

    const person = await ctx.db
      .selectFrom('people')
      .select('id')
      .where('name', '=', 'Atriz Fictícia')
      .executeTakeFirstOrThrow();
    const credits = async (auth: Record<string, string>) =>
      (await ctx.http.get(`/v1/people/${person.id}`).set(auth).expect(200)).body.credits.map(
        (c: { title: string }) => c.title,
      );
    expect(await credits(adult)).toEqual(['Aventura no Jardim', 'Noite Sem Fim']);
    expect(await credits(kids)).toEqual(['Aventura no Jardim']);

    const providers = (await ctx.http.get('/v1/watch-providers').set(adult).expect(200)).body;
    expect(providers.map((p: { id: string }) => p.id)).toEqual([
      'tmdb-8',
      'tmdb-119',
      'tmdb-2',
      'tmdb-300',
    ]);
  });

  it('busca com tolerância a erros, elenco e filtros, respeitando o perfil', async () => {
    await seedCatalog();
    await ctx.app.get(SearchIndexer).reindexAll();
    const adult = await viewer('adulto@exemplo.org');
    const kids = await viewer('familia@exemplo.org', true);
    const search = async (auth: Record<string, string>, query: Record<string, string>) =>
      (
        (await ctx.http.get('/v1/search').query(query).set(auth).expect(200)).body.items as {
          title: string;
        }[]
      ).map((i) => i.title);

    expect(await search(adult, { q: 'noite' })).toEqual(
      expect.arrayContaining(['Noite Sem Fim', 'A Noite dos Mortos-Vivos']),
    );
    expect(await search(kids, { q: 'noite' })).toEqual([]);
    expect(await search(adult, { q: 'nosferato' })).toEqual(['Nosferatu']);
    expect(await search(adult, { q: 'Max Schreck' })).toEqual(['Nosferatu']);
    expect(await search(adult, { kind: 'series' })).toEqual(['Crônicas do Vale']);
    expect(await search(adult, { free: 'true' })).toEqual(['A Noite dos Mortos-Vivos']);
    expect(await search(adult, { providerId: 'tmdb-8' })).toEqual(['Aventura no Jardim']);
    expect(await search(kids, {})).toEqual(['Aventura no Jardim']);
    await ctx.http.get('/v1/search').query({ providerId: 'x" OR 1=1' }).set(adult).expect(400);
  });
});

describe('administração do catálogo', () => {
  it('exige permissão', async () => {
    const auth = await viewer('espectador@exemplo.org');
    await ctx.http.get('/v1/admin/catalog/titles').set(auth).expect(403);
  });

  it('oculta e republica títulos com auditoria, refletindo na busca', async () => {
    await seedCatalog();
    await ctx.app.get(SearchIndexer).reindexAll();
    const auth = await admin();
    const kids = await viewer('familia@exemplo.org', true);
    const id = await titleId('movie/1999990001');

    const list = (
      await ctx.http.get('/v1/admin/catalog/titles').query({ q: 'noite' }).set(auth).expect(200)
    ).body;
    expect(list.items.map((t: { title: string }) => t.title).sort()).toEqual([
      'A Noite dos Mortos-Vivos',
      'Noite Sem Fim',
    ]);

    await ctx.http
      .post(`/v1/admin/catalog/titles/${id}/status`)
      .set(auth)
      .send({ status: 'hidden' })
      .expect(400);
    const hidden = await ctx.http
      .post(`/v1/admin/catalog/titles/${id}/status`)
      .set(auth)
      .send({ status: 'hidden', reason: 'Pedido de retirada' })
      .expect(200);
    expect(hidden.body).toMatchObject({ status: 'hidden', hiddenReason: 'Pedido de retirada' });
    expect((await ctx.http.get('/v1/catalog/home').set(kids).expect(200)).body.rows).toEqual([]);
    await ctx.http.get(`/v1/titles/${id}`).set(kids).expect(404);

    await flushSearchEvents();
    expect(
      (await ctx.http.get('/v1/search').query({ q: 'aventura' }).set(kids).expect(200)).body.items,
    ).toEqual([]);

    await ctx.http
      .post(`/v1/admin/catalog/titles/${id}/status`)
      .set(auth)
      .send({ status: 'published' })
      .expect(200);
    await flushSearchEvents();
    expect(
      (await ctx.http.get('/v1/search').query({ q: 'aventura' }).set(kids).expect(200)).body.items,
    ).toHaveLength(1);

    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('entity_id', '=', id)
      .orderBy('occurred_at')
      .execute();
    expect(audit.map((a) => a.action)).toEqual(['catalog.title_hidden', 'catalog.title_published']);
  });

  it('busca e importa do TMDB', async () => {
    const auth = await admin();
    const found = (
      await ctx.http
        .get('/v1/admin/catalog/tmdb/search')
        .query({ kind: 'movie', q: 'Nosferatu' })
        .set(auth)
        .expect(200)
    ).body;
    expect(found[0]).toMatchObject({ tmdbId: 'movie/653', year: 1922, titleId: null });

    const imported = (
      await ctx.http
        .post('/v1/admin/catalog/import')
        .set(auth)
        .send({ tmdbId: 'movie/653' })
        .expect(200)
    ).body;
    expect(imported).toMatchObject({ created: true });
    const again = (
      await ctx.http
        .get('/v1/admin/catalog/tmdb/search')
        .query({ kind: 'movie', q: 'Nosferatu' })
        .set(auth)
        .expect(200)
    ).body;
    expect(again[0].titleId).toBe(imported.titleId);

    await ctx.http.post('/v1/admin/catalog/import').set(auth).send({ tmdbId: '653' }).expect(400);
    const missing = await ctx.http
      .post('/v1/admin/catalog/import')
      .set(auth)
      .send({ tmdbId: 'movie/1' })
      .expect(400);
    expect(missing.body.code).toBe('TMDB_IMPORT_FAILED');
  });

  it('revisa correspondências: criar título, ligar pela sugestão e descartar', async () => {
    const auth = await admin();
    // Os filmes com sugestão segura do TMDB são ligados sozinhos; o curta sem correspondência fica pendente.
    await runJob(CATALOG_JOBS.archiveSync);
    const page = (await ctx.http.get('/v1/admin/catalog/matches').set(auth).expect(200)).body;
    expect(page.total).toBe(1);
    const chaplin = page.items[0];
    expect(chaplin).toMatchObject({
      externalId: 'HisNewJobCharlesChaplin-1915',
      year: 1915,
      suggestion: null,
    });

    const created = (
      await ctx.http
        .post(`/v1/admin/catalog/matches/${chaplin.id}/resolve`)
        .set(auth)
        .send({ action: 'create' })
        .expect(200)
    ).body;
    const title = (
      await ctx.http.get(`/v1/admin/catalog/titles/${created.titleId}`).set(auth).expect(200)
    ).body;
    expect(title).toMatchObject({
      year: 1915,
      posterUrl: 'https://archive.org/services/img/HisNewJobCharlesChaplin-1915',
      externalIds: [
        expect.objectContaining({
          source: 'internet_archive',
          licenseUrl: 'http://creativecommons.org/publicdomain/mark/1.0/',
        }),
      ],
    });
    await ctx.http
      .post(`/v1/admin/catalog/matches/${chaplin.id}/resolve`)
      .set(auth)
      .send({ action: 'reject' })
      .expect(409);

    // Uma correspondência pendente pode ser ligada a um título do TMDB.
    await ctx.db
      .updateTable('match_candidates')
      .set({ status: 'pending', resolved_title_id: null })
      .where('id', '=', chaplin.id)
      .execute();
    await ctx.http
      .post(`/v1/admin/catalog/matches/${chaplin.id}/resolve`)
      .set(auth)
      .send({ action: 'link', tmdbId: 'movie/1999990001' })
      .expect(200);
    const resolved = (
      await ctx.http
        .get('/v1/admin/catalog/matches')
        .query({ status: 'accepted' })
        .set(auth)
        .expect(200)
    ).body;
    expect(resolved.items[0].resolvedTitleId).toBe(await titleId('movie/1999990001'));
  });

  it('dispara sincronizações sem duplicar e mostra a situação', async () => {
    const auth = await admin();
    expect(
      (
        await ctx.http
          .post('/v1/admin/catalog/sync')
          .set(auth)
          .send({ kind: 'internet-archive' })
          .expect(202)
      ).body,
    ).toEqual({ queued: true });
    expect(
      (
        await ctx.http
          .post('/v1/admin/catalog/sync')
          .set(auth)
          .send({ kind: 'internet-archive' })
          .expect(202)
      ).body,
    ).toEqual({ queued: false });
    await ctx.http.post('/v1/admin/catalog/sync').set(auth).send({ kind: 'tudo' }).expect(400);
    const overview = (await ctx.http.get('/v1/admin/catalog/sync').set(auth).expect(200)).body;
    expect(overview).toMatchObject({
      tmdbConfigured: true,
      queue: [{ type: CATALOG_JOBS.archiveSync, status: 'queued', count: 1 }],
    });
  });
});
