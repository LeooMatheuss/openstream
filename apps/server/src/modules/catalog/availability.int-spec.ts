import { sql } from 'kysely';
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
import { CatalogSyncService } from './application/catalog-sync.service.js';
import { OfferCheckService } from './application/offer-check.service.js';
import { SearchIndexer, SearchIndexOutboxHandler } from './application/search-indexer.service.js';
import { currentAnimeSeason } from './domain/anime.js';

/**
 * Fase 13: disponibilidade e navegação (ADR 0038). "Aventura no Jardim" (movie/1999990001) entra
 * com Netflix (assinatura) e Apple TV (aluguel); na reverificação, a fixture `-watch-providers` diz
 * que saiu da Netflix e entrou na Max. Reimportar a ficha completa volta ao estado inicial.
 */
let ctx: TestContext;
let sync: CatalogSyncService;
let checks: OfferCheckService;
beforeAll(async () => {
  ctx = await createTestContext();
  sync = ctx.app.get(CatalogSyncService);
  checks = ctx.app.get(OfferCheckService);
});
beforeEach(() => resetState(ctx));
afterAll(() => ctx.close());

const GARDEN = 'movie/1999990001';

async function importTitle(tmdbId: string) {
  return (await sync.importFromTmdb(tmdbId))!.titleId;
}

async function admin(email = 'disponibilidade@exemplo.org') {
  await registerVerified(ctx, email);
  await grantRole(ctx, email, 'admin');
  return bearer((await loginBearer(ctx, email)).accessToken);
}

async function viewer(email: string, kids = false) {
  await registerVerified(ctx, email);
  const auth = bearer((await loginBearer(ctx, email)).accessToken);
  const profileId = kids
    ? (
        await ctx.http
          .post('/v1/me/profiles')
          .set(auth)
          .send({ name: 'Criança', isKids: true, maxMaturityRatingId: 'BR-10' })
          .expect(201)
      ).body.id
    : (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body[0].id;
  await ctx.http.post(`/v1/me/profiles/${profileId}/select`).set(auth).send({}).expect(200);
  return { auth, profileId };
}

async function flushSearch() {
  const processor = new OutboxProcessor(ctx.db, [ctx.app.get(SearchIndexOutboxHandler)]);
  while ((await processor.processBatch(100)) > 0);
}

async function offers(titleId: string) {
  return ctx.db
    .selectFrom('title_offers')
    .select(['provider_id', 'type', 'status'])
    .where('title_id', '=', titleId)
    .orderBy('provider_id')
    .orderBy('type')
    .execute();
}

async function history(titleId: string) {
  return (
    await ctx.db
      .selectFrom('title_offer_history')
      .select(['provider_id', 'type', 'change'])
      .where('title_id', '=', titleId)
      .orderBy('id')
      .execute()
  ).map((h) => `${h.change}:${h.provider_id}:${h.type}`);
}

describe('estados e histórico de "onde assistir"', () => {
  it('importação marca as ofertas e a verificação; a reverificação registra saídas e entradas', async () => {
    const id = await importTitle(GARDEN);
    expect(await offers(id)).toEqual([
      { provider_id: 'tmdb-2', type: 'rent', status: 'available' },
      { provider_id: 'tmdb-8', type: 'flatrate', status: 'available' },
    ]);
    expect(await history(id)).toEqual(['added:tmdb-8:flatrate', 'added:tmdb-2:rent']);
    const checked = await ctx.db
      .selectFrom('titles')
      .select('offers_checked_at')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(checked.offers_checked_at).toBeInstanceOf(Date);

    // Reverificação: saiu da Netflix, entrou na Max; o aluguel continua.
    expect(await checks.checkTitle(id, GARDEN)).toBe(true);
    expect(await offers(id)).toEqual([
      { provider_id: 'tmdb-1899', type: 'flatrate', status: 'available' },
      { provider_id: 'tmdb-2', type: 'rent', status: 'available' },
      { provider_id: 'tmdb-8', type: 'flatrate', status: 'unavailable' },
    ]);
    expect((await history(id)).slice(2)).toEqual([
      'added:tmdb-1899:flatrate',
      'removed:tmdb-8:flatrate',
    ]);
    // Nada mudou: verificar de novo não gera histórico.
    expect(await checks.checkTitle(id, GARDEN)).toBe(false);
    expect(await history(id)).toHaveLength(4);

    // A ficha completa volta a listar a Netflix (e não a Max).
    await importTitle(GARDEN);
    expect(await offers(id)).toEqual([
      { provider_id: 'tmdb-1899', type: 'flatrate', status: 'unavailable' },
      { provider_id: 'tmdb-2', type: 'rent', status: 'available' },
      { provider_id: 'tmdb-8', type: 'flatrate', status: 'available' },
    ]);
    expect((await history(id)).slice(4)).toEqual([
      'added:tmdb-8:flatrate',
      'removed:tmdb-1899:flatrate',
    ]);
  });

  it('página do título: verificação, não confirmada e saída recente; busca só com o disponível', async () => {
    const id = await importTitle(GARDEN);
    await checks.checkTitle(id, GARDEN);
    await ctx.app.get(SearchIndexer).reindexAll();
    await flushSearch();
    const { auth } = await viewer('ana@exemplo.org');

    let page = (await ctx.http.get(`/v1/titles/${id}`).set(auth).expect(200)).body;
    expect(page.watch.checkedAt).toEqual(expect.any(String));
    expect(page.watch.providers.map((p: { id: string; state: string }) => [p.id, p.state])).toEqual(
      [
        ['tmdb-2', 'available'],
        ['tmdb-1899', 'available'],
      ],
    );
    expect(page.watch.recentlyRemoved).toEqual([
      expect.objectContaining({ id: 'tmdb-8', name: 'Netflix', removedAt: expect.any(String) }),
    ]);

    const search = async (query: Record<string, string>) =>
      (await ctx.http.get('/v1/search').query(query).set(auth).expect(200)).body.items.map(
        (i: { id: string }) => i.id,
      );
    expect(await search({ providerId: 'tmdb-8' })).toEqual([]);
    expect(await search({ providerId: 'tmdb-1899' })).toEqual([id]);
    const providers = (await ctx.http.get('/v1/watch-providers').set(auth).expect(200)).body;
    expect(providers.map((p: { id: string }) => p.id)).not.toContain('tmdb-8');

    // Sem verificação há 20 dias: a oferta aparece como não confirmada.
    await ctx.db
      .updateTable('title_offers')
      .set({ checked_at: sql<Date>`now() - interval '20 days'` })
      .where('title_id', '=', id)
      .where('provider_id', '=', 'tmdb-2')
      .execute();
    page = (await ctx.http.get(`/v1/titles/${id}`).set(auth).expect(200)).body;
    expect(page.watch.providers.find((p: { id: string }) => p.id === 'tmdb-2').state).toBe(
      'unconfirmed',
    );

    // Saída com mais de 30 dias não aparece mais como recente.
    await ctx.db
      .updateTable('title_offers')
      .set({ status_changed_at: sql<Date>`now() - interval '31 days'` })
      .where('title_id', '=', id)
      .where('status', '=', 'unavailable')
      .execute();
    page = (await ctx.http.get(`/v1/titles/${id}`).set(auth).expect(200)).body;
    expect(page.watch.recentlyRemoved).toEqual([]);
  });

  it('reverificação prioriza títulos procurados e respeita os intervalos', async () => {
    const garden = await importTitle(GARDEN);
    const night = await importTitle('movie/1999990002');
    const valley = await importTitle('tv/1999990003');
    const { auth, profileId } = await viewer('lista@exemplo.org');
    await ctx.http
      .put(`/v1/me/list/${valley}`)
      .set(auth)
      .expect((r) => {
        if (r.status >= 300) throw new Error(`lista: ${r.status}`);
      });
    expect(profileId).toEqual(expect.any(String));

    const ago = (days: number) => sql<Date>`now() - make_interval(days => ${days}::int)`;
    // Só "Noite Sem Fim" está entre os mais populares (aqui, o 1º lugar).
    await ctx.db.updateTable('titles').set({ popularity: 0 }).execute();
    await ctx.db.updateTable('titles').set({ popularity: 50 }).where('id', '=', night).execute();
    await ctx.db
      .updateTable('titles')
      .set({ offers_checked_at: ago(2) })
      .execute();
    // Procurados (na lista ou populares) e verificados há 2 dias entram; os outros, só após 7 dias.
    const due = async (limit: number) => (await checks.due(limit, 1)).map((t) => t.id);
    expect((await due(10)).sort()).toEqual([night, valley].sort());

    await ctx.db
      .updateTable('titles')
      .set({ offers_checked_at: ago(1) })
      .where('id', '=', night)
      .execute();
    await ctx.db
      .updateTable('titles')
      .set({ offers_checked_at: null })
      .where('id', '=', garden)
      .execute();
    // Procurados primeiro; nunca verificado antes dos demais.
    expect(await due(10)).toEqual([valley, night, garden]);
    expect(await due(1)).toEqual([valley]);

    const stats: Record<string, number> = {};
    await checks.checkBatch(10, stats);
    // Com o ranking padrão (500), os três contam como populares e são verificados.
    expect(stats).toMatchObject({ checked: 3, changed: 1 });
    expect(await checks.due(10)).toEqual([]);
  });

  it('histórico com mais de 2 anos é apagado', async () => {
    const id = await importTitle(GARDEN);
    await checks.checkTitle(id, GARDEN);
    await ctx.db
      .updateTable('title_offer_history')
      .set({ at: sql<Date>`now() - interval '731 days'` })
      .where('change', '=', 'added')
      .execute();
    await ctx.db
      .updateTable('title_offers')
      .set({ status_changed_at: sql<Date>`now() - interval '731 days'` })
      .where('status', '=', 'unavailable')
      .execute();
    expect(await checks.purgeHistory()).toBe(3);
    expect(await history(id)).toEqual(['removed:tmdb-8:flatrate']);
    expect((await offers(id)).map((o) => o.provider_id)).toEqual(['tmdb-1899', 'tmdb-2']);
  });
});

describe('painel', () => {
  it('provedores: contagem, ocultar e ordem fixada que a sincronização respeita', async () => {
    const auth = await admin();
    const id = await importTitle(GARDEN);
    await importTitle('tv/1999990003');

    const list = (await ctx.http.get('/v1/admin/catalog/providers').set(auth).expect(200)).body;
    expect(list.region).toBe('BR');
    expect(list.items.find((p: { id: string }) => p.id === 'tmdb-8')).toMatchObject({
      name: 'Netflix',
      enabled: true,
      titles: 1,
    });

    await ctx.http
      .patch('/v1/admin/catalog/providers/tmdb-8')
      .set(auth)
      .send({ enabled: false, displayPriority: 900 })
      .expect(200);
    const { auth: ana } = await viewer('ana@exemplo.org');
    const page = (await ctx.http.get(`/v1/titles/${id}`).set(ana).expect(200)).body;
    expect(page.watch.providers.map((p: { id: string }) => p.id)).toEqual(['tmdb-2']);
    const providers = (await ctx.http.get('/v1/watch-providers').set(ana).expect(200)).body;
    expect(providers.map((p: { id: string }) => p.id)).not.toContain('tmdb-8');
    // Ligar ou desligar reindexa a busca.
    const reindex = await ctx.db
      .selectFrom('jobs')
      .select('type')
      .where('type', '=', 'search.reindex')
      .execute();
    expect(reindex).toHaveLength(1);

    // A sincronização de referência do TMDB não desfaz a ordem fixada no painel.
    const reference = sync.handlers(1, 1).find((h) => h.type === 'catalog.tmdb.reference')!;
    await reference.handle({}, {} as Parameters<typeof reference.handle>[1]);
    const netflix = await ctx.db
      .selectFrom('watch_providers')
      .select(['display_priority', 'priority_curated', 'enabled'])
      .where('id', '=', 'tmdb-8')
      .executeTakeFirstOrThrow();
    expect(netflix).toEqual({ display_priority: 900, priority_curated: true, enabled: false });

    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select(['action', 'entity_id'])
      .where('action', '=', 'catalog.provider_updated')
      .execute();
    expect(audit).toEqual([{ action: 'catalog.provider_updated', entity_id: 'tmdb-8' }]);
    await ctx.http.patch('/v1/admin/catalog/providers/nao-existe').set(auth).send({}).expect(404);
    await ctx.http
      .patch('/v1/admin/catalog/providers/tmdb-8')
      .set(auth)
      .send({ displayPriority: -1 })
      .expect(400);
  });

  it('disponibilidade do título: estados, histórico e "verificar agora"', async () => {
    const auth = await admin();
    const id = await importTitle(GARDEN);
    const result = (
      await ctx.http.post(`/v1/admin/catalog/titles/${id}/availability/check`).set(auth).expect(200)
    ).body;
    expect(result.changed).toBe(true);
    expect(
      result.availability.offers.map((o: { providerId: string; state: string }) => [
        o.providerId,
        o.state,
      ]),
    ).toEqual([
      ['tmdb-2', 'available'],
      ['tmdb-1899', 'available'],
      ['tmdb-8', 'unavailable'],
    ]);
    expect(result.availability.history[0]).toMatchObject({
      provider: 'Netflix',
      change: 'removed',
    });

    const { auth: ana } = await viewer('ana@exemplo.org');
    await ctx.http.get(`/v1/admin/catalog/titles/${id}/availability`).set(ana).expect(403);
    await ctx.http.get('/v1/admin/catalog/providers').set(ana).expect(403);
  });
});

describe('navegação', () => {
  it('filtros por anime, país, idioma, formato, temporada, ordem e contagens', async () => {
    const ids = {
      garden: await importTitle(GARDEN),
      night: await importTitle('movie/1999990002'),
      lake: await importTitle('movie/1999990005'),
      valley: await importTitle('tv/1999990003'),
      bamboo: await importTitle('tv/1999990006'),
      film: await importTitle('movie/1999990007'),
    };
    await ctx.db
      .updateTable('titles')
      .set({ anime_season: 'spring', anime_season_year: 2023, format: 'tv' })
      .where('id', '=', ids.bamboo)
      .execute();
    await ctx.app.get(SearchIndexer).reindexAll();
    await flushSearch();
    const { auth } = await viewer('adulto@exemplo.org');
    const search = async (query: Record<string, string>) =>
      (await ctx.http.get('/v1/search').query(query).set(auth).expect(200)).body;
    const found = async (query: Record<string, string>) =>
      (await search(query)).items.map((i: { id: string }) => i.id);

    // Filmes sem animes; animes à parte.
    expect(await found({ kind: 'movie', isAnime: 'false', sort: 'oldest' })).toEqual([
      ids.night,
      ids.garden,
      ids.lake,
    ]);
    expect((await found({ isAnime: 'true' })).sort()).toEqual([ids.bamboo, ids.film].sort());
    expect(await found({ isAnime: 'true', format: 'tv' })).toEqual([ids.bamboo]);
    expect(await found({ animeSeason: '2023-spring' })).toEqual([ids.bamboo]);
    expect((await found({ originCountry: 'JP' })).sort()).toEqual([ids.bamboo, ids.film].sort());
    expect(await found({ originalLanguage: 'pt', kind: 'series' })).toEqual([ids.valley]);
    // Mais recentes: só o que já foi lançado, do mais novo para o mais antigo.
    const newest = await found({ sort: 'newest', kind: 'movie' });
    expect(newest.indexOf(ids.lake)).toBeLessThan(newest.indexOf(ids.garden));

    const withFacets = await search({ facets: 'true' });
    expect(withFacets.facets.originCountries).toEqual(
      expect.arrayContaining([
        { value: 'BR', count: 2 },
        { value: 'JP', count: 2 },
      ]),
    );
    expect(withFacets.facets.originalLanguages).toEqual(
      expect.arrayContaining([{ value: 'ja', count: 2 }]),
    );
    expect(withFacets.facets.animeSeasons).toEqual([{ value: '2023-spring', count: 1 }]);
    expect((await search({})).facets).toBeUndefined();

    // Valores fora do formato são recusados (nada chega ao filtro do Meilisearch).
    await ctx.http.get('/v1/search').query({ originCountry: 'br' }).set(auth).expect(400);
    await ctx.http.get('/v1/search').query({ animeSeason: '2023-monsoon' }).set(auth).expect(400);
    await ctx.http.get('/v1/search').query({ sort: 'random' }).set(auth).expect(400);
  });

  it('home: temporada de anime, serviços, país e "ver tudo" com os filtros', async () => {
    const garden = await importTitle(GARDEN);
    await importTitle('movie/1999990005');
    const bamboo = await importTitle('tv/1999990006');
    const season = currentAnimeSeason();
    await ctx.db
      .updateTable('titles')
      .set({ anime_season: season.season, anime_season_year: season.year })
      .where('id', '=', bamboo)
      .execute();
    const { auth } = await viewer('home@exemplo.org');
    const home = (await ctx.http.get('/v1/catalog/home').set(auth).expect(200)).body;
    const row = (key: string) => home.rows.find((r: { key: string }) => r.key === key);

    expect(row('anime_season')).toMatchObject({
      sourceTitle: `${season.year}-${season.season}`,
      filter: { isAnime: true, animeSeason: `${season.year}-${season.season}` },
    });
    expect(row('anime_season').items.map((i: { id: string }) => i.id)).toEqual([bamboo]);
    expect(row('provider-tmdb-8')).toMatchObject({
      sourceTitle: 'Netflix',
      filter: { providerId: 'tmdb-8' },
    });
    expect(row('provider-tmdb-8').items.map((i: { id: string }) => i.id)).toEqual([garden]);
    expect(row('country-BR')).toMatchObject({ filter: { originCountry: 'BR' } });
    expect(row('trending').filter).toEqual({ sort: 'popularity' });
    // Ninguém assistiu: a fileira "mais assistidos" não aparece.
    expect(row('most_watched')).toBeUndefined();

    // Perfil infantil (até 10 anos) não vê a série de 12 anos na fileira da temporada.
    const { auth: kids } = await viewer('familia@exemplo.org', true);
    const kidsHome = (await ctx.http.get('/v1/catalog/home').set(kids).expect(200)).body;
    expect(kidsHome.rows.find((r: { key: string }) => r.key === 'anime_season')).toBeUndefined();
  });
});
