import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestContext,
  grantRole,
  loginBearer,
  registerVerified,
  resetState,
  type TestContext,
} from '../../test/helpers.js';
import { CatalogSyncService } from '../catalog/application/catalog-sync.service.js';
import {
  REFRESH_ALL_JOB,
  REFRESH_JOB,
  RecommendationService,
} from './application/recommendations.service.js';

/*
 * Recomendações v2 (ADR 0040) contra PostgreSQL real, com as fixtures do TMDB:
 * "Aventura no Jardim" e a continuação "Aventura no Jardim 2: O Lago" (mesma coleção, gêneros,
 * atriz e diretora), "Noite Sem Fim" (terror, 18), "Farol do Norte" (drama, 14), "Guardiões do
 * Bambuzal" (animação japonesa), a série "Crônicas do Vale" e dois filmes de terror reais.
 */
let ctx: TestContext;
let recs: RecommendationService;
const ids: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  recs = ctx.app.get(RecommendationService);
}, 60_000);
beforeEach(async () => {
  await resetState(ctx);
  const sync = ctx.app.get(CatalogSyncService);
  for (const tmdb of [
    'movie/1999990001',
    'movie/1999990005',
    'movie/1999990002',
    'movie/1999990004',
    'movie/1999990007',
    'movie/10331',
    'movie/653',
    'tv/1999990003',
  ]) {
    ids[tmdb] = (await sync.importFromTmdb(tmdb))!.titleId;
  }
});
afterAll(() => ctx.close());

const garden = () => ids['movie/1999990001']!;
const garden2 = () => ids['movie/1999990005']!;
const night = () => ids['movie/1999990002']!;
const lighthouse = () => ids['movie/1999990004']!;

type Auth = Record<string, string>;
interface Row {
  key: string;
  items: { id: string }[];
  reasons?: { titleId: string; kind: string; name: string }[];
}

async function viewer(email: string, opts: { kids?: boolean; admin?: boolean } = {}) {
  await registerVerified(ctx, email);
  if (opts.admin) await grantRole(ctx, email, 'admin');
  const auth = bearer((await loginBearer(ctx, email)).accessToken);
  let profileId = (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body[0]
    .id as string;
  if (opts.kids) {
    profileId = (
      await ctx.http
        .post('/v1/me/profiles')
        .set(auth)
        .send({ name: 'Criança', isKids: true, maxMaturityRatingId: 'BR-12' })
        .expect(201)
    ).body.id;
  }
  await ctx.http.post(`/v1/me/profiles/${profileId}/select`).set(auth).send({}).expect(200);
  return { auth, profileId };
}

const home = async (auth: Auth) =>
  (await ctx.http.get('/v1/catalog/home').set(auth).expect(200)).body as { rows: Row[] };
const row = (page: { rows: Row[] }, key: string) => page.rows.find((r) => r.key === key);
const rate = (auth: Auth, titleId: string, rating: string) =>
  ctx.http.put(`/v1/me/ratings/${titleId}`).set(auth).send({ rating }).expect(204);
const consent = (auth: Auth, profileId: string, browseSignals: boolean) =>
  ctx.http.patch(`/v1/me/profiles/${profileId}`).set(auth).send({ browseSignals });
const signal = (auth: Auth, titleId: string, kind = 'view') =>
  ctx.http.post('/v1/me/signals').set(auth).send({ titleId, kind });
const refreshJobs = (profileId: string) =>
  ctx.db
    .selectFrom('jobs')
    .select(['run_at', 'status'])
    .where('type', '=', REFRESH_JOB)
    .where(sql<string>`payload->>'profileId'`, '=', profileId)
    .execute();
const runRefreshJob = (profileId: string) =>
  recs
    .handlers()
    .find((h) => h.type === REFRESH_JOB)!
    .handle({ profileId }, {} as never);

describe('cálculo e recálculo', () => {
  it('um sinal marca o perfil e agenda um único recálculo, que o worker faz depois', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await rate(auth, garden(), 'like');
    await ctx.http.put(`/v1/me/list/${night()}`).set(auth).expect(204);

    const jobs = await refreshJobs(profileId);
    expect(jobs).toHaveLength(1);
    // Espera padrão de 60 s entre o sinal e o recálculo.
    expect(jobs[0]!.run_at.getTime()).toBeGreaterThan(Date.now() + 50_000);
    let profile = await ctx.db
      .selectFrom('profiles')
      .select(['recs_stale_at', 'recs_computed_at'])
      .where('id', '=', profileId)
      .executeTakeFirstOrThrow();
    expect(profile.recs_stale_at).not.toBeNull();
    expect(profile.recs_computed_at).toBeNull();

    await runRefreshJob(profileId);
    profile = await ctx.db
      .selectFrom('profiles')
      .select(['recs_stale_at', 'recs_computed_at'])
      .where('id', '=', profileId)
      .executeTakeFirstOrThrow();
    expect(profile.recs_stale_at).toBeNull();
    expect(profile.recs_computed_at).not.toBeNull();
    const stored = await ctx.db
      .selectFrom('profile_recommendations')
      .select(['title_id', 'rank'])
      .where('profile_id', '=', profileId)
      .orderBy('rank')
      .execute();
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.map((s) => s.rank)).toEqual(stored.map((_, i) => i + 1));
    // Nunca o que o perfil já avaliou ou guardou.
    expect(stored.map((s) => s.title_id)).not.toContain(garden());
    expect(stored.map((s) => s.title_id)).not.toContain(night());

    // Depois do recálculo, um sinal novo agenda outro.
    await rate(auth, lighthouse(), 'like');
    expect(await refreshJobs(profileId)).toHaveLength(2);
  });

  it('perfil sem cálculo é calculado na hora, uma vez, ao abrir a home', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await rate(auth, garden(), 'like');
    const page = await home(auth);
    expect(row(page, 'recommended')!.items[0]!.id).toBe(garden2());
    const { recs_computed_at } = await ctx.db
      .selectFrom('profiles')
      .select('recs_computed_at')
      .where('id', '=', profileId)
      .executeTakeFirstOrThrow();
    expect(recs_computed_at).not.toBeNull();
  });

  it('recálculo noturno inclui os perfis usados e os marcados', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await rate(auth, garden(), 'like');
    await ctx.db.deleteFrom('jobs').execute();
    const count = await recs.refreshActive();
    expect(count).toBeGreaterThanOrEqual(1);
    const stored = await ctx.db
      .selectFrom('profile_recommendations')
      .select('title_id')
      .where('profile_id', '=', profileId)
      .execute();
    expect(stored.map((s) => s.title_id)).toContain(garden2());
    expect(recs.recurring()).toEqual([{ type: REFRESH_ALL_JOB, intervalMinutes: 1440 }]);
  });

  it('sinais antigos pesam menos (meia-vida de 90 dias)', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await rate(auth, garden(), 'like');
    await recs.refresh(profileId);
    const scoreOf = async () =>
      (
        await ctx.db
          .selectFrom('profile_recommendations')
          .select('score')
          .where('profile_id', '=', profileId)
          .where('title_id', '=', garden2())
          .executeTakeFirstOrThrow()
      ).score;
    const recent = await scoreOf();
    await ctx.db
      .updateTable('title_ratings')
      .set({ updated_at: sql<Date>`now() - interval '180 days'` })
      .where('profile_id', '=', profileId)
      .execute();
    await recs.refresh(profileId);
    // Duas meias-vidas: um quarto do peso.
    expect((await scoreOf()) / recent).toBeCloseTo(0.25, 2);
  });

  it('lançamento recente ganha o bônus de novidade', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await rate(auth, garden(), 'like');
    await recs.refresh(profileId);
    const before = await ctx.db
      .selectFrom('profile_recommendations')
      .select(['score', 'is_new'])
      .where('profile_id', '=', profileId)
      .where('title_id', '=', garden2())
      .executeTakeFirstOrThrow();
    expect(before.is_new).toBe(false);
    await ctx.db
      .updateTable('titles')
      .set({ release_date: sql<string>`current_date - 10` })
      .where('id', '=', garden2())
      .execute();
    await recs.refresh(profileId);
    const after = await ctx.db
      .selectFrom('profile_recommendations')
      .select(['score', 'is_new'])
      .where('profile_id', '=', profileId)
      .where('title_id', '=', garden2())
      .executeTakeFirstOrThrow();
    expect(after.is_new).toBe(true);
    expect(after.score / before.score).toBeCloseTo(1.3, 2);
  });
});

describe('home', () => {
  it('"amei", motivo em cada cartão e nenhum título repetido nas fileiras pessoais', async () => {
    const { auth } = await viewer('ana@exemplo.org');
    await rate(auth, garden(), 'love');
    await ctx.db
      .insertInto('playback_progress')
      .values({
        profile_id: (await ctx.db.selectFrom('profiles').select('id').executeTakeFirstOrThrow()).id,
        title_id: night(),
        position_seconds: '1190',
        duration_seconds: '1200',
        completed: true,
      })
      .execute();
    expect(
      (await ctx.http.get(`/v1/me/titles/${garden()}`).set(auth).expect(200)).body,
    ).toMatchObject({ rating: 'love', notInterested: false });

    const page = await home(auth);
    const recommended = row(page, 'recommended')!;
    expect(recommended.items[0]!.id).toBe(garden2());
    const reasonOf = (id: string) => recommended.reasons!.find((r) => r.titleId === id);
    // A continuação deve muito à coleção em comum; a animação japonesa, só ao título amado.
    expect(reasonOf(garden2())).toEqual({
      titleId: garden2(),
      kind: 'collection',
      name: 'Aventura no Jardim: a coleção',
    });
    expect(reasonOf(ids['movie/1999990007']!)).toEqual({
      titleId: ids['movie/1999990007'],
      kind: 'loved',
      name: 'Aventura no Jardim',
    });
    for (const r of recommended.reasons!) {
      expect(recommended.items.map((i) => i.id)).toContain(r.titleId);
    }
    const personal = ['recommended', 'new-for-you', 'because-watched'].flatMap(
      (key) => row(page, key)?.items.map((i) => i.id) ?? [],
    );
    expect(new Set(personal).size).toBe(personal.length);
  });

  it('"não me interessa" tira o título na hora e pode ser desfeito', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await rate(auth, garden(), 'like');
    expect(row(await home(auth), 'recommended')!.items.map((i) => i.id)).toContain(garden2());

    await ctx.http.put(`/v1/me/not-interested/${garden2()}`).set(auth).expect(204);
    // Some antes do recálculo (a leitura filtra) e não volta depois dele.
    expect(row(await home(auth), 'recommended')?.items.map((i) => i.id) ?? []).not.toContain(
      garden2(),
    );
    await recs.refresh(profileId);
    expect(row(await home(auth), 'recommended')?.items.map((i) => i.id) ?? []).not.toContain(
      garden2(),
    );
    expect(
      (await ctx.http.get(`/v1/me/titles/${garden2()}`).set(auth).expect(200)).body,
    ).toMatchObject({ rating: null, notInterested: true });
    // Não conta como "não gostei": não afasta os parecidos.
    const { n } = await ctx.db
      .selectFrom('title_ratings')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('title_id', '=', garden2())
      .executeTakeFirstOrThrow();
    expect(Number(n)).toBe(0);

    await ctx.http.delete(`/v1/me/not-interested/${garden2()}`).set(auth).expect(204);
    await recs.refresh(profileId);
    expect(row(await home(auth), 'recommended')!.items.map((i) => i.id)).toContain(garden2());
  });
});

describe('sinais de navegação com consentimento', () => {
  it('sem consentimento nada é guardado; com ele, viram recomendações com motivo', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    expect((await signal(auth, garden()).expect(200)).body).toEqual({ recorded: false });
    expect(await ctx.db.selectFrom('profile_browse_signals').selectAll().execute()).toEqual([]);
    expect(row(await home(auth), 'recommended')).toBeUndefined();

    const profile = (await consent(auth, profileId, true).expect(200)).body;
    expect(profile.browseSignals).toBe(true);
    expect((await signal(auth, garden()).expect(200)).body).toEqual({ recorded: true });
    await signal(auth, garden()).expect(200);
    await signal(auth, garden(), 'trailer').expect(200);
    const rows = await ctx.db
      .selectFrom('profile_browse_signals')
      .select(['kind', 'count'])
      .orderBy('kind')
      .execute();
    // Um registro por título, tipo e dia, com contagem.
    expect(rows).toEqual([
      { kind: 'view', count: 2 },
      { kind: 'trailer', count: 1 },
    ]);

    await recs.refresh(profileId);
    const recommended = row(await home(auth), 'recommended')!;
    expect(recommended.items[0]!.id).toBe(garden2());
    // O título visto continua candidato, mas não por se parecer consigo mesmo.
    expect(recommended.items.map((i) => i.id)).not.toContain(garden());
    expect(recommended.reasons!.find((r) => r.titleId === ids['movie/1999990007'])).toMatchObject({
      kind: 'viewed',
      name: 'Aventura no Jardim',
    });

    // Revogar apaga os sinais e fica na auditoria.
    expect((await consent(auth, profileId, false).expect(200)).body.browseSignals).toBe(false);
    expect(await ctx.db.selectFrom('profile_browse_signals').selectAll().execute()).toEqual([]);
    const actions = (
      await ctx.db
        .selectFrom('audit_logs')
        .select('action')
        .where('entity_id', '=', profileId)
        .execute()
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['profile.browse_signals_enabled', 'profile.browse_signals_disabled']),
    );
    // A próxima home recalcula sem os sinais.
    expect(row(await home(auth), 'recommended')).toBeUndefined();
  });

  it('perfil infantil nunca consente; virar infantil revoga', async () => {
    const { auth, profileId } = await viewer('familia@exemplo.org', { kids: true });
    const res = await consent(auth, profileId, true).expect(400);
    expect(res.body.code).toBe('KIDS_PROFILE_NO_BROWSE_SIGNALS');

    const adult = (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body.find(
      (p: { isKids: boolean }) => !p.isKids,
    ).id as string;
    await consent(auth, adult, true).expect(200);
    const updated = await ctx.http
      .patch(`/v1/me/profiles/${adult}`)
      .set(auth)
      .send({ isKids: true, maxMaturityRatingId: 'BR-10' })
      .expect(200);
    expect(updated.body.browseSignals).toBe(false);
    await ctx.http
      .post('/v1/me/profiles')
      .set(auth)
      .send({ name: 'Outra', isKids: true, maxMaturityRatingId: 'BR-10', browseSignals: true })
      .expect(400);
  });

  it('cópia dos dados traz consentimento, sinais, "não me interessa" e recomendações', async () => {
    const { auth, profileId } = await viewer('ana@exemplo.org');
    await consent(auth, profileId, true).expect(200);
    await signal(auth, garden()).expect(200);
    await rate(auth, lighthouse(), 'love');
    await ctx.http.put(`/v1/me/not-interested/${night()}`).set(auth).expect(204);
    await recs.refresh(profileId);
    const body = (await ctx.http.get('/v1/me/data-export').set(auth).expect(200)).body;
    const profile = body.profiles[0];
    expect(profile.browseSignals).toBe(true);
    expect(profile.browseSignalsConsentAt).toBeTruthy();
    expect(profile.ratings).toEqual([
      expect.objectContaining({ title: 'Farol do Norte', rating: 'amei' }),
    ]);
    expect(profile.browsingSignals).toEqual([
      expect.objectContaining({ title: 'Aventura no Jardim', kind: 'view', count: 1 }),
    ]);
    expect(profile.notInterested).toEqual([expect.objectContaining({ title: 'Noite Sem Fim' })]);
    expect(profile.recommendations.length).toBeGreaterThan(0);
    expect(profile.recommendations[0]).toHaveProperty('reason');
  });
});

describe('painel', () => {
  it('suporte consulta; só quem gerencia altera pesos, exclusões e exporta', async () => {
    await viewer('admin@exemplo.org', { admin: true });
    const support = await viewer('suporte@exemplo.org');
    await grantRole(ctx, 'suporte@exemplo.org', 'support');
    const overview = await ctx.http.get('/v1/admin/recommendations').set(support.auth).expect(200);
    expect(overview.body.weights).toEqual(overview.body.defaults);
    await ctx.http
      .put('/v1/admin/recommendations/weights')
      .set(support.auth)
      .send(overview.body.defaults)
      .expect(403);
    await ctx.http
      .put(`/v1/admin/recommendations/exclusions/${garden2()}`)
      .set(support.auth)
      .send({})
      .expect(403);
    await ctx.http
      .get('/v1/admin/recommendations/training-data.jsonl')
      .set(support.auth)
      .expect(403);
    const ana = await viewer('ana@exemplo.org');
    await ctx.http.get('/v1/admin/recommendations').set(ana.auth).expect(403);
  });

  it('pesos validados, gravados, auditados e com recálculo de todos', async () => {
    const { auth } = await viewer('admin@exemplo.org', { admin: true });
    const { defaults } = (await ctx.http.get('/v1/admin/recommendations').set(auth).expect(200))
      .body;
    await ctx.http
      .put('/v1/admin/recommendations/weights')
      .set(auth)
      .send({ ...defaults, maxPerGroup: 50 })
      .expect(400);
    const changed = { ...defaults, features: { ...defaults.features, collection: 5 } };
    const saved = await ctx.http
      .put('/v1/admin/recommendations/weights')
      .set(auth)
      .send(changed)
      .expect(200);
    expect(saved.body.features.collection).toBe(5);
    expect(
      (await ctx.http.get('/v1/admin/recommendations').set(auth).expect(200)).body.weights.features
        .collection,
    ).toBe(5);
    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('action', '=', 'recommendations.weights_changed')
      .execute();
    expect(audit).toHaveLength(1);
    const jobs = await ctx.db
      .selectFrom('jobs')
      .select('type')
      .where('type', '=', REFRESH_ALL_JOB)
      .execute();
    expect(jobs).toHaveLength(1);
    // A configuração estruturada não aparece na página genérica de configurações.
    const settings = (await ctx.http.get('/v1/admin/settings').set(auth).expect(200)).body;
    expect(settings.map((s: { key: string }) => s.key)).not.toContain('recommendations.weights');
  });

  it('exclusão tira o título de todos os perfis na hora e pode ser desfeita', async () => {
    const admin = await viewer('admin@exemplo.org', { admin: true });
    const ana = await viewer('ana@exemplo.org');
    await rate(ana.auth, garden(), 'like');
    expect(row(await home(ana.auth), 'recommended')!.items.map((i) => i.id)).toContain(garden2());

    await ctx.http
      .put(`/v1/admin/recommendations/exclusions/${garden2()}`)
      .set(admin.auth)
      .send({ reason: 'Pedido do licenciante' })
      .expect(204);
    expect(row(await home(ana.auth), 'recommended')?.items.map((i) => i.id) ?? []).not.toContain(
      garden2(),
    );
    const overview = (await ctx.http.get('/v1/admin/recommendations').set(admin.auth).expect(200))
      .body;
    expect(overview.exclusions).toEqual([
      expect.objectContaining({ titleId: garden2(), reason: 'Pedido do licenciante' }),
    ]);
    await recs.refresh(ana.profileId);
    expect(row(await home(ana.auth), 'recommended')?.items.map((i) => i.id) ?? []).not.toContain(
      garden2(),
    );

    await ctx.http
      .delete(`/v1/admin/recommendations/exclusions/${garden2()}`)
      .set(admin.auth)
      .expect(204);
    await ctx.http
      .delete(`/v1/admin/recommendations/exclusions/${garden2()}`)
      .set(admin.auth)
      .expect(404);
    await recs.refresh(ana.profileId);
    expect(row(await home(ana.auth), 'recommended')!.items.map((i) => i.id)).toContain(garden2());
  });

  it('estatísticas: perfis calculados, consentimentos e origem das reproduções', async () => {
    const admin = await viewer('admin@exemplo.org', { admin: true });
    const ana = await viewer('ana@exemplo.org');
    await consent(ana.auth, ana.profileId, true).expect(200);
    await rate(ana.auth, garden(), 'like');
    await recs.refresh(ana.profileId);
    const body = (await ctx.http.get('/v1/admin/recommendations').set(admin.auth).expect(200)).body;
    expect(body.profiles).toMatchObject({ consenting: 1, withRecommendations: 1 });
    expect(body.profiles.computed).toBeGreaterThanOrEqual(1);
    expect(body.coverage.recommendedTitles).toBeGreaterThan(0);
    expect(body.coverage.publishedTitles).toBe(8);
    expect(body.originDays).toBe(30);
    expect(body.origins).toEqual([]);
  });

  it('exportação de treino: só quem consentiu, pseudônimo, semana e títulos com 5 perfis', async () => {
    const admin = await viewer('admin@exemplo.org', { admin: true });
    // Uma família com cinco perfis, todos com consentimento, avalia o mesmo título.
    const family = await viewer('familia@exemplo.org');
    const consented = [family.profileId];
    for (let i = 2; i <= 5; i++) {
      consented.push(
        (
          await ctx.http
            .post('/v1/me/profiles')
            .set(family.auth)
            .send({ name: `Pessoa ${i}`, browseSignals: true })
            .expect(201)
        ).body.id,
      );
    }
    await consent(family.auth, family.profileId, true).expect(200);
    for (const id of consented) {
      await ctx.http.post(`/v1/me/profiles/${id}/select`).set(family.auth).send({}).expect(200);
      await rate(family.auth, garden(), 'like');
    }
    // Só um perfil avaliou "Farol do Norte": fica fora (menos de 5 perfis).
    await rate(family.auth, lighthouse(), 'love');
    // Quem não consentiu não entra, mesmo com avaliação.
    const other = await viewer('sem-consentimento@exemplo.org');
    await rate(other.auth, garden(), 'like');

    const res = await ctx.http
      .get('/v1/admin/recommendations/training-data.jsonl')
      .set(admin.auth)
      .expect(200);
    expect(res.headers['content-type']).toContain('application/x-ndjson');
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="recomendacoes-treino-\d{4}-\d{2}-\d{2}\.jsonl"/,
    );
    const lines = res.text
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { profile: string; title: string; event: string; week: string });
    expect(lines).toHaveLength(5);
    expect(new Set(lines.map((l) => l.profile)).size).toBe(5);
    for (const l of lines) {
      expect(Object.keys(l).sort()).toEqual(['event', 'profile', 'title', 'week']);
      expect(l).toMatchObject({ title: garden(), event: 'like' });
      expect(l.week).toMatch(/^\d{4}-W\d{2}$/);
      expect(consented).not.toContain(l.profile);
    }
    expect(res.text).not.toContain(other.profileId);
    // Outra exportação usa outro segredo: os códigos não se cruzam.
    const again = (
      await ctx.http
        .get('/v1/admin/recommendations/training-data.jsonl')
        .set(admin.auth)
        .expect(200)
    ).text;
    const firstCodes = new Set(lines.map((l) => l.profile));
    for (const l of again.trim().split('\n')) {
      expect(firstCodes.has(JSON.parse(l).profile)).toBe(false);
    }
    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('metadata')
      .where('action', '=', 'recommendations.training_exported')
      .execute();
    expect(audit).toHaveLength(2);
    expect(audit[0]!.metadata).toEqual({ events: 5, profiles: 5, titles: 1 });
  });
});
