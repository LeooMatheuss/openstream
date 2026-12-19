import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestContext,
  loginBearer,
  registerVerified,
  resetState,
  type TestContext,
} from '../../test/helpers.js';
import { CatalogSyncService } from '../catalog/application/catalog-sync.service.js';
import { RecommendationService } from './application/recommendations.service.js';

/*
 * Experiência por perfil contra PostgreSQL real, com os títulos fictícios das fixtures:
 * "Aventura no Jardim" (L), "Noite Sem Fim" (18), a série "Crônicas do Vale" (12) e dois filmes reais.
 * O progresso é gravado direto no banco: a reprodução em si é coberta em playback.int-spec.
 */
let ctx: TestContext;
let sync: CatalogSyncService;
const ids: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  sync = ctx.app.get(CatalogSyncService);
}, 60_000);
beforeEach(async () => {
  await resetState(ctx);
  for (const tmdb of [
    'movie/10331',
    'movie/653',
    'movie/1999990001',
    'movie/1999990002',
    'tv/1999990003',
  ]) {
    const { titleId } = (await sync.importFromTmdb(tmdb))!;
    ids[tmdb] = titleId;
  }
});
afterAll(() => ctx.close());

const garden = () => ids['movie/1999990001']!;
const night = () => ids['movie/1999990002']!;
const series = () => ids['tv/1999990003']!;

/** Conta com perfil selecionado (infantil BR-10, se pedido); devolve cabeçalho e id do perfil. */
async function viewer(email: string, kids = false) {
  await registerVerified(ctx, email);
  const auth = bearer((await loginBearer(ctx, email)).accessToken);
  let profileId = (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body[0]
    .id as string;
  if (kids) {
    profileId = (
      await ctx.http
        .post('/v1/me/profiles')
        .set(auth)
        .send({ name: 'Criança', isKids: true, maxMaturityRatingId: 'BR-10' })
        .expect(201)
    ).body.id;
  }
  await ctx.http.post(`/v1/me/profiles/${profileId}/select`).set(auth).send({}).expect(200);
  return { auth, profileId };
}

async function progress(
  profileId: string,
  titleId: string,
  position: number,
  opts: { completed?: boolean; season?: number; episode?: number; at?: Date } = {},
) {
  await ctx.db
    .insertInto('playback_progress')
    .values({
      profile_id: profileId,
      title_id: titleId,
      season_number: opts.season ?? null,
      episode_number: opts.episode ?? null,
      position_seconds: String(position),
      duration_seconds: '1200',
      completed: opts.completed ?? false,
      updated_at: opts.at ?? new Date(),
    })
    .execute();
}

/** Licença aprovada e vídeo pronto direto no banco, para a disponibilidade de reprodução. */
async function makePlayable(titleId: string, episodes: [number, number][] = []) {
  await ctx.db
    .insertInto('licenses')
    .values({
      title_id: titleId,
      kind: 'public_domain',
      licensor: 'Domínio público',
      territories: ['BR'],
      valid_from: '2020-01-01',
      status: 'approved',
      reviewed_at: new Date(),
      source_url: 'https://exemplo.org/obra',
    })
    .execute();
  const targets = episodes.length ? episodes : [[null, null] as const];
  for (const [season, episode] of targets) {
    const id = crypto.randomUUID();
    await ctx.db
      .insertInto('media_assets')
      .values({
        title_id: titleId,
        season_number: season,
        episode_number: episode,
        status: 'ready',
        source: 'upload',
        master_key: `masters/${id}/original.mp4`,
        package_prefix: `packages/${id}/`,
        duration_seconds: '1200',
      })
      .execute();
  }
}

const home = async (auth: Record<string, string>) =>
  (await ctx.http.get('/v1/catalog/home').set(auth).expect(200)).body;
const row = (page: { rows: { key: string }[] }, key: string) =>
  page.rows.find((r) => r.key === key) as
    { key: string; sourceTitle: string | null; items: { id: string }[] } | undefined;

describe('minha lista e avaliações', () => {
  it('lista por perfil, na página inicial e no estado do título', async () => {
    const { auth } = await viewer('ana@exemplo.org');
    await ctx.http.put(`/v1/me/list/${garden()}`).set(auth).expect(204);
    await ctx.http.put(`/v1/me/list/${series()}`).set(auth).expect(204);
    await ctx.http.put(`/v1/me/list/${series()}`).set(auth).expect(204); // repetir não duplica

    const list = (await ctx.http.get('/v1/me/list').set(auth).expect(200)).body as { id: string }[];
    expect(list.map((t) => t.id)).toEqual([series(), garden()]);
    expect(row(await home(auth), 'my-list')?.items.map((t) => t.id)).toEqual([series(), garden()]);
    expect((await ctx.http.get(`/v1/me/titles/${garden()}`).set(auth).expect(200)).body).toEqual({
      inMyList: true,
      rating: null,
      notInterested: false,
    });

    await ctx.http.delete(`/v1/me/list/${garden()}`).set(auth).expect(204);
    expect((await ctx.http.get('/v1/me/list').set(auth).expect(200)).body).toHaveLength(1);

    // Outro perfil da mesma conta tem a própria lista.
    const other = (
      await ctx.http.post('/v1/me/profiles').set(auth).send({ name: 'Bia' }).expect(201)
    ).body.id;
    await ctx.http.post(`/v1/me/profiles/${other}/select`).set(auth).send({}).expect(200);
    expect((await ctx.http.get('/v1/me/list').set(auth).expect(200)).body).toEqual([]);
  });

  it('perfil infantil não guarda nem vê título acima do limite', async () => {
    const { auth } = await viewer('familia@exemplo.org', true);
    await ctx.http.put(`/v1/me/list/${night()}`).set(auth).expect(404);
    await ctx.http.put(`/v1/me/ratings/${night()}`).set(auth).send({ rating: 'like' }).expect(404);
  });

  it('avaliação gostei/não gostei, troca e remoção', async () => {
    const { auth } = await viewer('ana@exemplo.org');
    await ctx.http.put(`/v1/me/ratings/${garden()}`).set(auth).send({ rating: 'like' }).expect(204);
    await ctx.http
      .put(`/v1/me/ratings/${garden()}`)
      .set(auth)
      .send({ rating: 'dislike' })
      .expect(204);
    expect(
      (await ctx.http.get(`/v1/me/titles/${garden()}`).set(auth).expect(200)).body.rating,
    ).toBe('dislike');
    await ctx.http.put(`/v1/me/ratings/${garden()}`).set(auth).send({ rating: 'meh' }).expect(400);
    await ctx.http.delete(`/v1/me/ratings/${garden()}`).set(auth).expect(204);
    expect(
      (await ctx.http.get(`/v1/me/titles/${garden()}`).set(auth).expect(200)).body.rating,
    ).toBeNull();
  });
});

describe('continuar assistindo e histórico', () => {
  it('retoma filmes pela metade, oferece o próximo episódio e pode ser dispensado', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await makePlayable(series(), [
      [1, 1],
      [1, 2],
    ]);
    const old = new Date(Date.now() - 60_000);
    await progress(profileId, garden(), 600, { at: old });
    await progress(profileId, night(), 10); // começo: não entra
    await progress(profileId, series(), 1190, { completed: true, season: 1, episode: 1 });

    let page = await home(auth);
    expect(
      page.continueWatching.map(
        (c: { title: { id: string }; kind: string; episodeNumber: number | null }) => [
          c.title.id,
          c.kind,
          c.episodeNumber,
        ],
      ),
    ).toEqual([
      [series(), 'next', 2],
      [garden(), 'resume', null],
    ]);
    expect(page.continueWatching[0]).toMatchObject({
      seasonNumber: 1,
      episodeName: 'Episódio 2',
      positionSeconds: 0,
    });
    expect(page.continueWatching[1]).toMatchObject({ positionSeconds: 600, durationSeconds: 1200 });

    // Terminou o último episódio disponível: nada a oferecer.
    await progress(profileId, series(), 1190, { completed: true, season: 1, episode: 2 });
    page = await home(auth);
    expect(page.continueWatching.map((c: { title: { id: string } }) => c.title.id)).toEqual([
      garden(),
    ]);

    await ctx.http.delete(`/v1/me/continue-watching/${garden()}`).set(auth).expect(204);
    expect((await home(auth)).continueWatching).toEqual([]);
    // Continua no histórico.
    const history = (await ctx.http.get('/v1/me/history').set(auth).expect(200)).body;
    expect(history.total).toBe(4);
  });

  it('histórico por perfil, com episódio, e apagável por item ou inteiro', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await progress(profileId, garden(), 300, { at: new Date(Date.now() - 120_000) });
    await progress(profileId, series(), 900, { season: 1, episode: 1 });

    const history = (await ctx.http.get('/v1/me/history?pageSize=1').set(auth).expect(200)).body;
    expect(history).toMatchObject({ total: 2, page: 1, pageSize: 1 });
    expect(history.items[0]).toMatchObject({
      title: { id: series() },
      seasonNumber: 1,
      episodeNumber: 1,
      episodeName: 'Episódio 1',
      positionSeconds: 900,
      completed: false,
    });

    // Outra conta não apaga o histórico alheio.
    const intruder = await viewer('intruso@exemplo.org');
    await ctx.http.delete(`/v1/me/history/${history.items[0].id}`).set(intruder.auth).expect(404);

    await ctx.http.delete(`/v1/me/history/${history.items[0].id}`).set(auth).expect(204);
    expect((await ctx.http.get('/v1/me/history').set(auth).expect(200)).body.total).toBe(1);
    await ctx.http.delete('/v1/me/history').set(auth).expect(204);
    expect((await ctx.http.get('/v1/me/history').set(auth).expect(200)).body.total).toBe(0);
  });

  it('assistir de novo devolve o título a "Continuar assistindo"', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await progress(profileId, garden(), 600);
    await ctx.http.delete(`/v1/me/continue-watching/${garden()}`).set(auth).expect(204);
    await ctx.db
      .updateTable('playback_progress')
      .set({ position_seconds: '700', updated_at: new Date(), dismissed_at: null })
      .where('profile_id', '=', profileId)
      .execute();
    expect((await home(auth)).continueWatching).toHaveLength(1);
  });
});

describe('recomendações e página inicial', () => {
  it('perfil novo vê só as fileiras gerais; com sinais, recebe recomendações', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    let page = await home(auth);
    expect(page.continueWatching).toEqual([]);
    expect(page.rows.map((r: { key: string }) => r.key)).not.toContain('recommended');
    expect(page.rows[0].key).toBe('trending');

    await ctx.http.put(`/v1/me/ratings/${garden()}`).set(auth).send({ rating: 'like' }).expect(204);
    await progress(profileId, night(), 1190, { completed: true });
    page = await home(auth);
    const recommended = row(page, 'recommended')!;
    expect(recommended.items.length).toBeGreaterThan(0);
    // Nunca recomenda o que o perfil já assistiu, avaliou ou guardou.
    expect(recommended.items.map((t) => t.id)).not.toContain(garden());
    expect(recommended.items.map((t) => t.id)).not.toContain(night());

    // Os parecidos com "Noite Sem Fim" já estão em "Recomendados": como nenhum título se repete
    // entre as fileiras pessoais (ADR 0040), "Porque você assistiu" fica vazia e não aparece.
    expect(row(page, 'because-watched')).toBeUndefined();
  });

  it('"Porque você assistiu" traz parecidos que não estão em "Recomendados"', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    // "Recomendados" é calculado a partir de um terror em inglês; o filme assistido depois
    // (gravado direto no banco, sem recálculo) tem parecidos em português que ainda não estão lá.
    await ctx.http
      .put(`/v1/me/ratings/${ids['movie/10331']!}`)
      .set(auth)
      .send({ rating: 'like' })
      .expect(204);
    await home(auth);
    await progress(profileId, night(), 1190, { completed: true });
    const page = await home(auth);
    const recommended = row(page, 'recommended')?.items.map((t) => t.id) ?? [];
    const because = row(page, 'because-watched')!;
    expect(because.sourceTitle).toBe('Noite Sem Fim');
    expect(because.items.map((t) => t.id)).toContain(garden());
    expect(because.items.map((t) => t.id)).not.toContain(night());
    for (const t of because.items) expect(recommended).not.toContain(t.id);
  });

  it('"não gostei" afasta títulos parecidos', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await ctx.http.put(`/v1/me/ratings/${garden()}`).set(auth).send({ rating: 'like' }).expect(204);
    const liked = row(await home(auth), 'recommended')!.items.map((t) => t.id);
    expect(liked.length).toBeGreaterThan(0);

    await ctx.http
      .put(`/v1/me/ratings/${garden()}`)
      .set(auth)
      .send({ rating: 'dislike' })
      .expect(204);
    // O recálculo roda no worker pouco depois do sinal (ADR 0040).
    await ctx.app.get(RecommendationService).refresh(profileId);
    expect(row(await home(auth), 'recommended')).toBeUndefined();
  });

  it('recomendações do perfil infantil respeitam a classificação', async () => {
    const { auth, profileId } = await viewer('familia@exemplo.org', true);
    await progress(profileId, garden(), 1190, { completed: true });
    const page = await home(auth);
    const all = page.rows.flatMap((r: { items: { id: string }[] }) => r.items.map((t) => t.id));
    expect(all).not.toContain(night());
    expect(all).not.toContain(series());
  });

  it('fileira "Assista no Open Stream" só com licença válida e vídeo pronto', async () => {
    const { auth } = await viewer('ana@exemplo.org');
    expect(row(await home(auth), 'open-stream')).toBeUndefined();
    await makePlayable(garden());
    expect(row(await home(auth), 'open-stream')?.items.map((t) => t.id)).toEqual([garden()]);
    await ctx.db.updateTable('licenses').set({ valid_until: '2020-12-31' }).execute();
    expect(row(await home(auth), 'open-stream')).toBeUndefined();
  });
});

describe('buscas recentes', () => {
  it('guarda sem repetir, mantém as 20 mais recentes e apaga', async () => {
    const { auth } = await viewer('ana@exemplo.org');
    await ctx.http.post('/v1/me/search-history').set(auth).send({ query: 'Noite' }).expect(204);
    await ctx.http.post('/v1/me/search-history').set(auth).send({ query: '  NOÍTE  ' }).expect(204);
    let recent = (await ctx.http.get('/v1/me/search-history').set(auth).expect(200)).body;
    expect(recent).toHaveLength(1);
    expect(recent[0].query).toBe('NOÍTE');

    for (let i = 1; i <= 22; i++) {
      await ctx.http
        .post('/v1/me/search-history')
        .set(auth)
        .send({ query: `busca ${i}` })
        .expect(204);
    }
    recent = (await ctx.http.get('/v1/me/search-history').set(auth).expect(200)).body;
    expect(recent).toHaveLength(20);
    expect(recent[0].query).toBe('busca 22');

    await ctx.http.delete(`/v1/me/search-history/${recent[0].id}`).set(auth).expect(204);
    expect((await ctx.http.get('/v1/me/search-history').set(auth).expect(200)).body).toHaveLength(
      19,
    );
    await ctx.http.delete('/v1/me/search-history').set(auth).expect(204);
    expect((await ctx.http.get('/v1/me/search-history').set(auth).expect(200)).body).toEqual([]);
  });

  it('apagar o perfil apaga lista, avaliações, buscas e progresso (LGPD)', async () => {
    const { auth } = await viewer('ana@exemplo.org');
    const profile = (
      await ctx.http.post('/v1/me/profiles').set(auth).send({ name: 'Bia' }).expect(201)
    ).body.id;
    await ctx.http.post(`/v1/me/profiles/${profile}/select`).set(auth).send({}).expect(200);
    await ctx.http.put(`/v1/me/list/${garden()}`).set(auth).expect(204);
    await ctx.http.put(`/v1/me/ratings/${garden()}`).set(auth).send({ rating: 'like' }).expect(204);
    await ctx.http.post('/v1/me/search-history').set(auth).send({ query: 'jardim' }).expect(204);
    await progress(profile, garden(), 100);

    await ctx.http.delete(`/v1/me/profiles/${profile}`).set(auth).expect(204);
    for (const table of [
      'profile_list_items',
      'title_ratings',
      'search_history',
      'playback_progress',
    ] as const) {
      const rows = await ctx.db
        .selectFrom(table)
        .select('profile_id')
        .where('profile_id', '=', profile)
        .execute();
      expect(rows, table).toEqual([]);
    }
  });
});
