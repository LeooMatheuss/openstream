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
import { SearchIndexer, SearchIndexOutboxHandler } from './application/search-indexer.service.js';

/**
 * Fase 11: catálogo ampliado. Usa os títulos fictícios das fixtures: "Aventura no Jardim" (L) e a
 * continuação "Aventura no Jardim 2: O Lago" (L), na coleção fictícia 1999990101; "Noite Sem Fim" (18)
 * e a série "Crônicas do Vale" (12).
 */
let ctx: TestContext;
let sync: CatalogSyncService;
beforeAll(async () => {
  ctx = await createTestContext();
  sync = ctx.app.get(CatalogSyncService);
});
beforeEach(() => resetState(ctx));
afterAll(() => ctx.close());

async function seed() {
  for (const id of ['movie/1999990001', 'movie/1999990002', 'tv/1999990003']) {
    await sync.importFromTmdb(id);
  }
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
  return auth;
}

async function admin(email = 'curadoria@exemplo.org', role = 'admin') {
  await registerVerified(ctx, email);
  await grantRole(ctx, email, role);
  return bearer((await loginBearer(ctx, email)).accessToken);
}

async function flushSearchEvents() {
  const processor = new OutboxProcessor(ctx.db, [ctx.app.get(SearchIndexOutboxHandler)]);
  while ((await processor.processBatch(100)) > 0);
}

describe('importação do catálogo ampliado', () => {
  it('grava coleção, produtoras, países, idiomas, palavras-chave e trailers', async () => {
    const { titleId: id } = (await sync.importFromTmdb('movie/1999990001'))!;
    const title = await ctx.db
      .selectFrom('titles')
      .select(['is_anime', 'format', 'collection_id', 'keywords'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(title).toMatchObject({
      is_anime: false,
      format: 'movie',
      keywords: ['formiga', 'jardim', 'amizade'],
    });
    const names = await ctx.db
      .selectFrom('collection_localizations')
      .select(['locale', 'name', 'overview'])
      .where('collection_id', '=', title.collection_id!)
      .orderBy('locale', 'desc')
      .execute();
    expect(names).toEqual([
      {
        locale: 'pt-BR',
        name: 'Aventura no Jardim: a coleção',
        overview: 'Coleção fictícia de teste com os filmes das formigas Lia e Bento.',
      },
      {
        locale: 'en-US',
        name: 'Garden Adventure Collection',
        overview: 'Fictional test collection with the ant films.',
      },
    ]);
    const companies = await ctx.db
      .selectFrom('title_companies as tc')
      .innerJoin('companies as c', 'c.id', 'tc.company_id')
      .select(['c.name', 'tc.role'])
      .where('tc.title_id', '=', id)
      .orderBy('tc.sort_order')
      .execute();
    expect(companies.map((c) => c.name)).toEqual([
      'Estúdio Formiga (fictício)',
      'Jardim Filmes (fictício)',
    ]);
    const videos = await ctx.db
      .selectFrom('title_videos')
      .select(['video_key', 'type'])
      .where('title_id', '=', id)
      .orderBy('sort_order')
      .execute();
    expect(videos).toEqual([
      { video_key: 'fictPT00001', type: 'trailer' },
      { video_key: 'fictEN00001', type: 'teaser' },
    ]);

    // A continuação entra na mesma coleção e reaproveita a produtora; reimportar não duplica.
    await sync.importFromTmdb('movie/1999990005');
    await sync.importFromTmdb('movie/1999990001');
    const collections = await ctx.db.selectFrom('collections').select('id').execute();
    expect(collections).toHaveLength(1);
    expect(
      await ctx.db.selectFrom('companies').select('id').where('tmdb_id', '=', 1999990201).execute(),
    ).toHaveLength(1);
    expect(
      await ctx.db.selectFrom('title_videos').select('id').where('title_id', '=', id).execute(),
    ).toHaveLength(2);
  });

  it('anime e formato escolhidos no painel sobrevivem à sincronização', async () => {
    await seed();
    const auth = await admin();
    const series = await titleId('tv/1999990003');
    const res = await ctx.http
      .patch(`/v1/admin/catalog/titles/${series}/attributes`)
      .set(auth)
      .send({ isAnime: true, format: 'ona' })
      .expect(200);
    expect(res.body).toMatchObject({ isAnime: true, format: 'ona', kind: 'series' });
    // Formato de filme numa série é recusado.
    await ctx.http
      .patch(`/v1/admin/catalog/titles/${series}/attributes`)
      .set(auth)
      .send({ isAnime: true, format: 'movie' })
      .expect(400);

    await sync.importFromTmdb('tv/1999990003');
    const row = await ctx.db
      .selectFrom('titles')
      .select(['is_anime', 'format'])
      .where('id', '=', series)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ is_anime: true, format: 'ona' });

    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select(['action', 'metadata'])
      .where('entity_id', '=', series)
      .execute();
    expect(audit).toEqual([
      {
        action: 'catalog.title_attributes_changed',
        metadata: {
          before: { isAnime: false, format: 'tv' },
          after: { isAnime: true, format: 'ona' },
        },
      },
    ]);
  });
});

describe('relações, tags e página do título', () => {
  it('mostra a relação nos dois títulos e esconde o que o perfil não pode ver', async () => {
    await seed();
    await sync.importFromTmdb('movie/1999990005');
    const auth = await admin();
    const first = await titleId('movie/1999990001');
    const sequel = await titleId('movie/1999990005');
    const adultOnly = await titleId('movie/1999990002');

    // "O Lago" é continuação de "Aventura no Jardim".
    await ctx.http
      .post(`/v1/admin/catalog/titles/${first}/relations`)
      .set(auth)
      .send({ otherTitleId: sequel, relation: 'sequel' })
      .expect(200);
    // Mesmo par, outra relação: conflito (um par tem uma relação só).
    const conflict = await ctx.http
      .post(`/v1/admin/catalog/titles/${sequel}/relations`)
      .set(auth)
      .send({ otherTitleId: first, relation: 'spin_off' })
      .expect(409);
    expect(conflict.body.code).toBe('RELATION_EXISTS');
    await ctx.http
      .post(`/v1/admin/catalog/titles/${first}/relations`)
      .set(auth)
      .send({ otherTitleId: first, relation: 'sequel' })
      .expect(400);
    // Título 18 anos como versão alternativa: o perfil infantil não deve vê-lo.
    await ctx.http
      .post(`/v1/admin/catalog/titles/${first}/relations`)
      .set(auth)
      .send({ otherTitleId: adultOnly, relation: 'alternative_version' })
      .expect(200);

    const curation = (
      await ctx.http.get(`/v1/admin/catalog/titles/${sequel}/curation`).set(auth).expect(200)
    ).body;
    expect(curation.relations).toEqual([
      expect.objectContaining({
        relation: 'prequel',
        title: expect.objectContaining({ id: first }),
      }),
    ]);

    const adult = await viewer('adulto@exemplo.org');
    const kids = await viewer('familia@exemplo.org', true);
    const related = async (auth: Record<string, string>, id: string) =>
      (await ctx.http.get(`/v1/titles/${id}`).set(auth).expect(200)).body.related.map(
        (r: { relation: string; title: { title: string } }) => [r.relation, r.title.title],
      );
    expect(await related(adult, first)).toEqual([
      ['sequel', 'Aventura no Jardim 2: O Lago'],
      ['alternative_version', 'Noite Sem Fim'],
    ]);
    expect(await related(kids, first)).toEqual([['sequel', 'Aventura no Jardim 2: O Lago']]);
    expect(await related(kids, sequel)).toEqual([['prequel', 'Aventura no Jardim']]);

    await ctx.http
      .delete(`/v1/admin/catalog/titles/${sequel}/relations/${first}`)
      .set(auth)
      .expect(200);
    expect(await related(kids, sequel)).toEqual([]);
  });

  it('traz coleção, produtoras, países, idiomas, tags e trailers na página do título', async () => {
    await seed();
    const auth = await admin();
    const id = await titleId('movie/1999990001');
    const tag = (
      await ctx.http
        .post('/v1/admin/catalog/tags')
        .set(auth)
        .send({ kind: 'theme', namePt: 'Insetos', nameEn: 'Insects' })
        .expect(201)
    ).body;
    expect(tag).toMatchObject({ slug: 'insetos', titleCount: 0 });
    await ctx.http
      .post('/v1/admin/catalog/tags')
      .set(auth)
      .send({ kind: 'theme', namePt: 'Insetos' })
      .expect(409);
    await ctx.http
      .put(`/v1/admin/catalog/titles/${id}/tags`)
      .set(auth)
      .send({ tagIds: [tag.id] })
      .expect(200);

    const viewerAuth = await viewer('adulto@exemplo.org');
    const detail = (await ctx.http.get(`/v1/titles/${id}`).set(viewerAuth).expect(200)).body;
    expect(detail).toMatchObject({
      isAnime: false,
      format: 'movie',
      collection: { name: 'Aventura no Jardim: a coleção' },
      productionCountries: ['BR', 'PT'],
      originCountries: ['BR'],
      spokenLanguages: ['en', 'pt'],
      tags: [{ slug: 'insetos', kind: 'theme', name: 'Insetos' }],
      videos: [
        { site: 'youtube', key: 'fictPT00001', type: 'trailer' },
        { site: 'youtube', key: 'fictEN00001', type: 'teaser' },
      ],
    });
    expect(detail.companies.map((c: { name: string }) => c.name)).toEqual([
      'Estúdio Formiga (fictício)',
      'Jardim Filmes (fictício)',
    ]);

    // Perfil em inglês: nome da coleção e da tag traduzidos.
    const profiles = (await ctx.http.get('/v1/me/profiles').set(viewerAuth).expect(200)).body;
    await ctx.http
      .patch(`/v1/me/profiles/${profiles[0].id}`)
      .set(viewerAuth)
      .send({ preferredLocale: 'en-US' })
      .expect(200);
    const english = (await ctx.http.get(`/v1/titles/${id}`).set(viewerAuth).expect(200)).body;
    expect(english.collection.name).toBe('Garden Adventure Collection');
    expect(english.tags[0].name).toBe('Insects');
  });

  it('encontra títulos pela tag e pelas palavras-chave do TMDB', async () => {
    await seed();
    const auth = await admin();
    const id = await titleId('tv/1999990003');
    const tag = (
      await ctx.http
        .post('/v1/admin/catalog/tags')
        .set(auth)
        .send({ kind: 'editorial', namePt: 'Clássicos do interior' })
        .expect(201)
    ).body;
    await ctx.http
      .put(`/v1/admin/catalog/titles/${id}/tags`)
      .set(auth)
      .send({ tagIds: [tag.id] })
      .expect(200);
    await ctx.app.get(SearchIndexer).reindexAll();
    await flushSearchEvents();

    const adult = await viewer('adulto@exemplo.org');
    const search = async (q: string) =>
      (await ctx.http.get('/v1/search').query({ q }).set(adult).expect(200)).body.items.map(
        (i: { title: string }) => i.title,
      );
    expect(await search('clássicos do interior')).toEqual(['Crônicas do Vale']);
    expect(await search('formiga')).toEqual(['Aventura no Jardim']);

    // Excluir a tag tira o título da busca por ela.
    await ctx.http.delete(`/v1/admin/catalog/tags/${tag.id}`).set(auth).expect(204);
    await flushSearchEvents();
    expect(await search('clássicos do interior')).toEqual([]);
  });
});

describe('coleções e franquias', () => {
  it('página da coleção em ordem de lançamento, respeitando o perfil', async () => {
    await seed();
    await sync.importFromTmdb('movie/1999990005');
    const collection = await ctx.db
      .selectFrom('collections')
      .select('id')
      .executeTakeFirstOrThrow();
    const kids = await viewer('familia@exemplo.org', true);
    const body = (await ctx.http.get(`/v1/collections/${collection.id}`).set(kids).expect(200))
      .body;
    expect(body).toMatchObject({
      name: 'Aventura no Jardim: a coleção',
      items: [{ title: 'Aventura no Jardim' }, { title: 'Aventura no Jardim 2: O Lago' }],
    });

    // Sem nenhum título visível, a coleção não existe para o perfil.
    await ctx.db.updateTable('titles').set({ maturity_rating_id: 'BR-18' }).execute();
    await ctx.http.get(`/v1/collections/${collection.id}`).set(kids).expect(404);
  });

  it('importa do TMDB os filmes que faltam na coleção', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const auth = await admin();
    const collection = await ctx.db
      .selectFrom('collections')
      .select('id')
      .executeTakeFirstOrThrow();
    const list = (await ctx.http.get('/v1/admin/catalog/collections').set(auth).expect(200)).body;
    expect(list).toEqual([
      expect.objectContaining({ name: 'Aventura no Jardim: a coleção', titleCount: 1 }),
    ]);
    const result = await ctx.http
      .post(`/v1/admin/catalog/collections/${collection.id}/import-missing`)
      .set(auth)
      .expect(200);
    expect(result.body).toEqual({ imported: 1, alreadyPresent: 1, failed: 0 });
    await titleId('movie/1999990005');
    const again = await ctx.http
      .post(`/v1/admin/catalog/collections/${collection.id}/import-missing`)
      .set(auth)
      .expect(200);
    expect(again.body).toEqual({ imported: 0, alreadyPresent: 2, failed: 0 });
  });

  it('franquia com três ordens, validação e auditoria', async () => {
    await seed();
    await sync.importFromTmdb('movie/1999990005');
    const support = await admin('suporte@exemplo.org', 'support');
    await ctx.http
      .post('/v1/admin/catalog/franchises')
      .set(support)
      .send({ name: 'Sem permissão' })
      .expect(403);

    const auth = await admin();
    const created = (
      await ctx.http
        .post('/v1/admin/catalog/franchises')
        .set(auth)
        .send({ name: 'Universo das Formigas', overview: 'Franquia fictícia de teste.' })
        .expect(201)
    ).body;
    expect(created).toMatchObject({ slug: 'universo-das-formigas', entries: [] });

    const first = await titleId('movie/1999990001');
    const sequel = await titleId('movie/1999990005');
    const series = await titleId('tv/1999990003');
    const adultOnly = await titleId('movie/1999990002');
    const put = (entries: unknown[]) =>
      ctx.http.put(`/v1/admin/catalog/franchises/${created.id}/titles`).set(auth).send({ entries });

    const invalid = await put([
      { titleId: first, releaseOrder: 1, chronologicalOrder: 1 },
      { titleId: sequel, releaseOrder: 1, chronologicalOrder: 2 },
    ]).expect(400);
    expect(invalid.body.code).toBe('INVALID_FRANCHISE_ORDER');

    // A série (12) se passa antes do primeiro filme; o 18 anos é o último lançado.
    await put([
      { titleId: first, releaseOrder: 2, chronologicalOrder: 2, recommendedOrder: 1 },
      { titleId: sequel, releaseOrder: 4, chronologicalOrder: 3, recommendedOrder: 2 },
      { titleId: series, releaseOrder: 1, chronologicalOrder: 1, note: 'Prólogo' },
      { titleId: adultOnly, releaseOrder: 3, chronologicalOrder: 4 },
    ]).expect(200);

    const adult = await viewer('adulto@exemplo.org');
    const kids = await viewer('familia@exemplo.org', true);
    const order = async (auth: Record<string, string>, o: string) => {
      const body = (
        await ctx.http.get(`/v1/franchises/${created.id}`).query({ order: o }).set(auth).expect(200)
      ).body;
      return {
        recommended: body.hasRecommendedOrder,
        items: body.items.map((i: { title: string; position: number }) => [i.position, i.title]),
      };
    };
    expect(await order(adult, 'release')).toEqual({
      recommended: true,
      items: [
        [1, 'Crônicas do Vale'],
        [2, 'Aventura no Jardim'],
        [3, 'Noite Sem Fim'],
        [4, 'Aventura no Jardim 2: O Lago'],
      ],
    });
    expect((await order(adult, 'chronological')).items.map((i: unknown[]) => i[1])).toEqual([
      'Crônicas do Vale',
      'Aventura no Jardim',
      'Aventura no Jardim 2: O Lago',
      'Noite Sem Fim',
    ]);
    expect((await order(adult, 'recommended')).items).toEqual([
      [1, 'Aventura no Jardim'],
      [2, 'Aventura no Jardim 2: O Lago'],
    ]);
    // Perfil infantil: só os títulos livres, renumerados.
    expect((await order(kids, 'release')).items).toEqual([
      [1, 'Aventura no Jardim'],
      [2, 'Aventura no Jardim 2: O Lago'],
    ]);
    await ctx.http
      .get(`/v1/franchises/${created.id}`)
      .query({ order: 'alfabetica' })
      .set(adult)
      .expect(400);

    // A página do título mostra a posição na franquia.
    const detail = (await ctx.http.get(`/v1/titles/${sequel}`).set(adult).expect(200)).body;
    expect(detail.franchises).toEqual([
      {
        id: created.id,
        name: 'Universo das Formigas',
        releaseOrder: 4,
        chronologicalOrder: 3,
        total: 4,
      },
    ]);

    await ctx.http.delete(`/v1/admin/catalog/franchises/${created.id}`).set(auth).expect(204);
    await ctx.http.get(`/v1/franchises/${created.id}`).set(adult).expect(404);
    expect(
      await ctx.db.selectFrom('titles').select('id').where('id', '=', sequel).execute(),
    ).toHaveLength(1);

    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('entity_id', '=', created.id)
      .orderBy('occurred_at')
      .execute();
    expect(audit.map((a) => a.action)).toEqual([
      'catalog.franchise_created',
      'catalog.franchise_titles_changed',
      'catalog.franchise_deleted',
    ]);
  });
});

describe('regras do banco', () => {
  it('recusa formato incompatível e relação repetida em sentido inverso', async () => {
    await seed();
    const movie = await titleId('movie/1999990001');
    const series = await titleId('tv/1999990003');
    await expect(
      ctx.db.updateTable('titles').set({ format: 'tv' }).where('id', '=', movie).execute(),
    ).rejects.toThrow(/titles_format_check/);
    await sql`
      INSERT INTO title_relations (from_title_id, to_title_id, relation, source)
      VALUES (${movie}, ${series}, 'sequel', 'admin')
    `.execute(ctx.db);
    await expect(
      sql`
        INSERT INTO title_relations (from_title_id, to_title_id, relation, source)
        VALUES (${series}, ${movie}, 'spin_off', 'admin')
      `.execute(ctx.db),
    ).rejects.toThrow(/title_relations_pair_unique/);
  });
});
