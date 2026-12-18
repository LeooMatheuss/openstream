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
import { ANIME_JOBS } from './application/anime-jobs.js';
import { AnimeSyncService } from './application/anime-sync.service.js';
import { CatalogSyncService } from './application/catalog-sync.service.js';
import { SearchIndexer, SearchIndexOutboxHandler } from './application/search-indexer.service.js';

/**
 * Fase 12: animes com o AniList (ADR 0037). Usa as fixtures fictícias: a série "Guardiões do
 * Bambuzal" (tv/1999990006, 12 anos, duas temporadas; o Wikidata liga ao AniList 1999990601) e o
 * filme "Guardiões do Bambuzal: O Filme" (movie/1999990007, 10 anos; só a busca no AniList o
 * encontra, com nota de revisão). No AniList: 601 (1ª temporada) → 602 (2ª) → 701 (filme), e o
 * OVA 603, que não está no catálogo.
 */
let ctx: TestContext;
let sync: CatalogSyncService;
let anime: AnimeSyncService;
beforeAll(async () => {
  ctx = await createTestContext();
  sync = ctx.app.get(CatalogSyncService);
  anime = ctx.app.get(AnimeSyncService);
});
beforeEach(() => resetState(ctx));
afterAll(() => ctx.close());

const SERIES = 'tv/1999990006';
const MOVIE = 'movie/1999990007';

async function importTitle(tmdbId: string) {
  return (await sync.importFromTmdb(tmdbId))!.titleId;
}

async function admin(email = 'animes@exemplo.org') {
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
  return auth;
}

async function media(titleId: string) {
  return ctx.db
    .selectFrom('anime_media')
    .select(['anilist_id', 'season_number', 'is_main', 'link_method'])
    .where('title_id', '=', titleId)
    .orderBy('anilist_id')
    .execute();
}

async function relations() {
  return ctx.db
    .selectFrom('title_relations')
    .select(['from_title_id', 'to_title_id', 'relation', 'source'])
    .execute();
}

/** Série ligada pelo Wikidata e filme ligado pela revisão. */
async function linkBoth(auth: Record<string, string>) {
  const series = await importTitle(SERIES);
  const movie = await importTitle(MOVIE);
  expect(await anime.processTitle(series)).toBe('linked');
  expect(await anime.processTitle(movie)).toBe('review');
  const detail = (await ctx.http.get(`/v1/admin/catalog/anime/${movie}`).set(auth).expect(200))
    .body;
  await ctx.http
    .post(`/v1/admin/catalog/anime/candidates/${detail.candidates[0].id}/resolve`)
    .set(auth)
    .send({ action: 'accept' })
    .expect(200);
  return { series, movie };
}

describe('ligação ao AniList', () => {
  it('anime importado do TMDB entra na fila de ligação', async () => {
    const id = await importTitle(SERIES);
    const job = await ctx.db
      .selectFrom('jobs')
      .select(['type', 'payload'])
      .where('type', '=', ANIME_JOBS.title)
      .executeTakeFirstOrThrow();
    expect(job.payload).toEqual({ titleId: id });
    // Título que não é anime não entra.
    await importTitle('movie/1999990001');
    const jobs = await ctx.db
      .selectFrom('jobs')
      .select('id')
      .where('type', '=', ANIME_JOBS.title)
      .execute();
    expect(jobs).toHaveLength(1);
  });

  it('pelo Wikidata, com as temporadas seguindo as continuações', async () => {
    const id = await importTitle(SERIES);
    expect(await anime.processTitle(id)).toBe('linked');

    expect(await media(id)).toEqual([
      { anilist_id: 1999990601, season_number: 1, is_main: true, link_method: 'wikidata' },
      { anilist_id: 1999990602, season_number: 2, is_main: false, link_method: 'sequel' },
    ]);
    const title = await ctx.db
      .selectFrom('titles')
      .select([
        'format',
        'anime_season',
        'anime_season_year',
        'alternative_titles',
        'anilist_checked_at',
      ])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    expect(title).toMatchObject({ format: 'tv', anime_season: 'spring', anime_season_year: 2023 });
    expect(title.alternative_titles).toEqual(
      expect.arrayContaining([
        'Chikurin no Shugosha',
        'Bamboo Grove Guardians',
        'Chikurin no Shugosha 2nd Season',
      ]),
    );
    // O nome original e a tradução já conhecidos não se repetem.
    expect(title.alternative_titles).not.toContain('竹林の守護者');
    expect(title.alternative_titles).not.toContain('Guardiões do Bambuzal');

    const ids = await ctx.db
      .selectFrom('title_external_ids')
      .select(['source', 'external_id'])
      .where('title_id', '=', id)
      .where('source', 'in', ['anilist', 'mal', 'kitsu'])
      .orderBy('source')
      .execute();
    expect(ids).toEqual([
      { source: 'anilist', external_id: '1999990601' },
      { source: 'kitsu', external_id: '1999990621' },
      { source: 'mal', external_id: '1999990611' },
    ]);

    const studios = await ctx.db
      .selectFrom('title_companies as tc')
      .innerJoin('companies as c', 'c.id', 'tc.company_id')
      .select(['c.name', 'c.anilist_id', 'tc.role'])
      .where('tc.title_id', '=', id)
      .execute();
    expect(studios).toEqual([
      { name: 'Estúdio Bambu', anilist_id: 1999990801, role: 'animation_studio' },
    ]);

    // Demografia e temas relevantes; sem spoiler, tema pouco relevante ou característica de elenco.
    const tags = await ctx.db
      .selectFrom('title_tags as tt')
      .innerJoin('tags as g', 'g.id', 'tt.tag_id')
      .select(['g.slug', 'g.kind', 'tt.source'])
      .where('tt.title_id', '=', id)
      .orderBy('g.slug')
      .execute();
    expect(tags).toEqual([
      { slug: 'found-family', kind: 'theme', source: 'anilist' },
      { slug: 'shounen', kind: 'demographic', source: 'anilist' },
    ]);
  });

  it('vozes: a mesma pessoa do elenco do TMDB ganha o id do AniList; sem foto, nova pessoa', async () => {
    const id = await importTitle(SERIES);
    await anime.processTitle(id);
    const voices = await ctx.db
      .selectFrom('title_voice_credits as v')
      .innerJoin('people as p', 'p.id', 'v.person_id')
      .select([
        'v.character_name',
        'v.language',
        'v.character_role',
        'p.name',
        'p.tmdb_id',
        'p.anilist_id',
      ])
      .where('v.title_id', '=', id)
      .orderBy('v.sort_order')
      .execute();
    expect(voices).toEqual([
      {
        character_name: 'Rin',
        language: 'ja',
        character_role: 'main',
        name: 'Aoi Hoshino',
        tmdb_id: -62,
        anilist_id: 1999990901,
      },
      {
        character_name: 'Rin',
        language: 'pt',
        character_role: 'main',
        name: 'Bruna Fictícia',
        tmdb_id: null,
        anilist_id: 1999990902,
      },
      {
        character_name: 'Kenta',
        language: 'ja',
        character_role: 'supporting',
        name: 'Daichi Mori',
        tmdb_id: null,
        anilist_id: 1999990903,
      },
    ]);
  });

  it('pela busca: nota duvidosa vai para a revisão; aceitar liga e relaciona os títulos', async () => {
    const auth = await admin();
    const { series, movie } = await linkBoth(auth);

    expect(await media(movie)).toEqual([
      { anilist_id: 1999990701, season_number: null, is_main: true, link_method: 'admin' },
    ]);
    const candidate = await ctx.db
      .selectFrom('match_candidates')
      .select(['status', 'score'])
      .where('source', '=', 'anilist')
      .executeTakeFirstOrThrow();
    expect(candidate.status).toBe('accepted');
    expect(candidate.score).toBeGreaterThan(0.5);
    expect(candidate.score).toBeLessThan(0.9);

    // 602 → 701 (continuação): o filme é sequência da série.
    expect(await relations()).toEqual([
      { from_title_id: series, to_title_id: movie, relation: 'sequel', source: 'anilist' },
    ]);
    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('action', 'like', 'catalog.anime%')
      .execute();
    expect(audit.map((a) => a.action)).toEqual(['catalog.anime_linked']);
  });

  it('busca com nome igual liga sozinha', async () => {
    const id = await importTitle(MOVIE);
    await ctx.db
      .updateTable('titles')
      .set({ original_title: '劇場版 竹林の守護者 ～風の歌～' })
      .where('id', '=', id)
      .execute();
    expect(await anime.processTitle(id)).toBe('linked');
    expect(await media(id)).toEqual([
      { anilist_id: 1999990701, season_number: null, is_main: true, link_method: 'search' },
    ]);
  });

  it('sem correspondência: marca como verificado e não tenta de novo antes de 30 dias', async () => {
    const id = await importTitle(MOVIE);
    await ctx.db
      .updateTable('titles')
      .set({ original_title: 'Nada parecido' })
      .where('id', '=', id)
      .execute();
    await ctx.db.deleteFrom('title_localizations').where('title_id', '=', id).execute();
    expect(await anime.processTitle(id)).toBe('unmatched');
    const stats: Record<string, number> = {};
    await anime.enrichBatch(stats);
    expect(stats.unmatched ?? 0).toBe(0);
  });
});

describe('painel de animes', () => {
  it('lista por situação, mostra obras que faltam e recusa obra já ligada a outro título', async () => {
    const auth = await admin();
    const series = await importTitle(SERIES);
    const movie = await importTitle(MOVIE);
    await anime.processTitle(series);
    await anime.processTitle(movie);

    const list = async (status: string) =>
      (await ctx.http.get('/v1/admin/catalog/anime').query({ status }).set(auth).expect(200)).body;
    expect((await list('linked')).items.map((i: { title: { id: string } }) => i.title.id)).toEqual([
      series,
    ]);
    expect((await list('review')).items.map((i: { title: { id: string } }) => i.title.id)).toEqual([
      movie,
    ]);

    const detail = (await ctx.http.get(`/v1/admin/catalog/anime/${series}`).set(auth).expect(200))
      .body;
    expect(detail.seasonNumbers).toEqual([1, 2]);
    // O OVA (história paralela) e o filme (ainda sem título ligado) faltam; o mangá não é anime.
    expect(
      detail.missing.map((m: { anilistId: number; relation: string }) => [m.anilistId, m.relation]),
    ).toEqual([
      [1999990603, 'SIDE_STORY'],
      [1999990701, 'SEQUEL'],
    ]);

    const conflict = await ctx.http
      .post(`/v1/admin/catalog/anime/${movie}/links`)
      .set(auth)
      .send({ anilistId: 1999990601 })
      .expect(409);
    expect(conflict.body.code).toBe('ANIME_MEDIA_LINKED');

    // Sem permissão de catálogo, nada.
    const other = await viewer('pessoa@exemplo.org');
    await ctx.http.get('/v1/admin/catalog/anime').set(other).expect(403);
  });

  it('desligar uma obra: ela não volta; temporada escolhida no painel fica', async () => {
    const auth = await admin();
    const series = await importTitle(SERIES);
    await anime.processTitle(series);

    await ctx.http
      .patch(`/v1/admin/catalog/anime/${series}/links/1999990602`)
      .set(auth)
      .send({ seasonNumber: 1 })
      .expect(200);
    await anime.refreshTitle(series);
    expect((await media(series)).find((m) => m.anilist_id === 1999990602)).toMatchObject({
      season_number: 1,
      link_method: 'admin',
    });
    await ctx.http
      .patch(`/v1/admin/catalog/anime/${series}/links/1999990602`)
      .set(auth)
      .send({ seasonNumber: 7 })
      .expect(400);

    await ctx.http
      .delete(`/v1/admin/catalog/anime/${series}/links/1999990602`)
      .set(auth)
      .expect(200);
    const refreshed = (
      await ctx.http.post(`/v1/admin/catalog/anime/${series}/refresh`).set(auth).expect(200)
    ).body;
    expect(refreshed.outcome).toBe('updated');
    expect(refreshed.detail.media.map((m: { anilistId: number }) => m.anilistId)).toEqual([
      1999990601,
    ]);

    // Desligar a principal: o título perde o que veio do AniList.
    await ctx.http
      .delete(`/v1/admin/catalog/anime/${series}/links/1999990601`)
      .set(auth)
      .expect(200);
    const title = await ctx.db
      .selectFrom('titles')
      .select(['anime_season', 'alternative_titles'])
      .where('id', '=', series)
      .executeTakeFirstOrThrow();
    expect(title).toEqual({ anime_season: null, alternative_titles: [] });
    const left = await ctx.db
      .selectFrom('title_external_ids')
      .select('source')
      .where('title_id', '=', series)
      .where('source', 'in', ['anilist', 'mal', 'kitsu'])
      .execute();
    expect(left).toEqual([]);
    const voices = await ctx.db
      .selectFrom('title_voice_credits')
      .select('id')
      .where('title_id', '=', series)
      .execute();
    expect(voices).toEqual([]);
  });

  it('a curadoria vence: anime, formato, tags e relação removida', async () => {
    const auth = await admin();
    const { series, movie } = await linkBoth(auth);

    await ctx.http
      .patch(`/v1/admin/catalog/titles/${series}/attributes`)
      .set(auth)
      .send({ isAnime: true, format: 'ona' })
      .expect(200);
    await ctx.http
      .put(`/v1/admin/catalog/titles/${series}/tags`)
      .set(auth)
      .send({ tagIds: [] })
      .expect(200);
    await ctx.http
      .delete(`/v1/admin/catalog/titles/${series}/relations/${movie}`)
      .set(auth)
      .expect(200);

    await anime.refreshTitle(series);
    await anime.refreshTitle(movie);
    const title = await ctx.db
      .selectFrom('titles')
      .select(['format', 'attributes_curated', 'tags_curated'])
      .where('id', '=', series)
      .executeTakeFirstOrThrow();
    expect(title).toEqual({ format: 'ona', attributes_curated: true, tags_curated: true });
    const tags = await ctx.db
      .selectFrom('title_tags')
      .select('tag_id')
      .where('title_id', '=', series)
      .execute();
    expect(tags).toEqual([]);
    expect(await relations()).toEqual([]);

    // Recolocar a relação pelo painel desfaz a remoção.
    await ctx.http
      .post(`/v1/admin/catalog/titles/${series}/relations`)
      .set(auth)
      .send({ otherTitleId: movie, relation: 'sequel' })
      .expect(200);
    const dismissals = await ctx.db
      .selectFrom('title_relation_dismissals')
      .select('title_a')
      .execute();
    expect(dismissals).toEqual([]);
  });
});

describe('quem assiste', () => {
  it('página do título, pessoa e busca, respeitando a classificação do perfil', async () => {
    const auth = await admin();
    const { series, movie } = await linkBoth(auth);
    const adult = await viewer('adulto@exemplo.org');

    const page = (await ctx.http.get(`/v1/titles/${series}`).set(adult).expect(200)).body;
    expect(page.anime).toEqual({
      season: 'spring',
      seasonYear: 2023,
      alternativeTitles: expect.arrayContaining(['Chikurin no Shugosha']),
      source: 'anilist',
      sourceUrl: 'https://anilist.co/anime/1999990601',
    });
    expect(
      page.voices.map((v: { character: string; language: string; person: { name: string } }) => [
        v.character,
        v.language,
        v.person.name,
      ]),
    ).toEqual([
      ['Rin', 'ja', 'Aoi Hoshino'],
      ['Rin', 'pt', 'Bruna Fictícia'],
      ['Kenta', 'ja', 'Daichi Mori'],
    ]);
    expect(page.externalLinks).toEqual(
      expect.arrayContaining([
        { source: 'anilist', url: 'https://anilist.co/anime/1999990601' },
        { source: 'mal', url: 'https://myanimelist.net/anime/1999990611' },
        { source: 'kitsu', url: 'https://kitsu.app/anime/1999990621' },
      ]),
    );
    expect(page.companies).toEqual([
      expect.objectContaining({ name: 'Estúdio Bambu', role: 'animation_studio' }),
    ]);
    expect(page.related).toEqual([
      expect.objectContaining({
        relation: 'sequel',
        title: expect.objectContaining({ id: movie }),
      }),
    ]);

    const aoi = page.voices[0].person.id;
    const person = (await ctx.http.get(`/v1/people/${aoi}`).set(adult).expect(200)).body;
    expect(
      person.voiceCredits.map((c: { id: string; character: string; language: string }) => [
        c.id,
        c.character,
        c.language,
      ]),
    ).toEqual([
      [series, 'Rin', 'ja'],
      [movie, 'Rin', 'ja'],
    ]);

    // Perfil infantil (até 10 anos): a série (12) some do filme e da pessoa.
    const kids = await viewer('familia@exemplo.org', true);
    await ctx.http.get(`/v1/titles/${series}`).set(kids).expect(404);
    const moviePage = (await ctx.http.get(`/v1/titles/${movie}`).set(kids).expect(200)).body;
    expect(moviePage.related).toEqual([]);
    const kidsPerson = (await ctx.http.get(`/v1/people/${aoi}`).set(kids).expect(200)).body;
    expect(kidsPerson.voiceCredits.map((c: { id: string }) => c.id)).toEqual([movie]);

    // Busca pelo nome em romaji e pela voz principal.
    await ctx.app.get(SearchIndexer).reindexAll();
    const processor = new OutboxProcessor(ctx.db, [ctx.app.get(SearchIndexOutboxHandler)]);
    while ((await processor.processBatch(100)) > 0);
    const search = async (q: string) =>
      (await ctx.http.get('/v1/search').query({ q }).set(adult).expect(200)).body.items.map(
        (i: { id: string }) => i.id,
      );
    expect(await search('Chikurin no Shugosha')).toEqual(expect.arrayContaining([series, movie]));
    expect(await search('Bruna Fictícia')).toEqual([series]);
  });
});

describe('regras do banco', () => {
  it('temporada de anime exige o ano; remoção de relação guarda o par em ordem', async () => {
    const id = await importTitle(SERIES);
    await expect(
      sql`UPDATE titles SET anime_season = 'spring' WHERE id = ${id}`.execute(ctx.db),
    ).rejects.toThrow(/titles_anime_season_pair_check/);
    const other = await importTitle(MOVIE);
    const [a, b] = id < other ? [id, other] : [other, id];
    await expect(
      ctx.db
        .insertInto('title_relation_dismissals')
        .values({ title_a: b, title_b: a, dismissed_by: null })
        .execute(),
    ).rejects.toThrow(/title_relation_dismissals_check/);
  });
});
