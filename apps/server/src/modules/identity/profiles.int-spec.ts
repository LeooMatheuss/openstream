import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestContext,
  loginBearer,
  registerVerified,
  resetState,
  type TestContext,
} from '../../test/helpers.js';

let ctx: TestContext;
let token: string;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(() => ctx.close());
beforeEach(async () => {
  await resetState(ctx);
  await registerVerified(ctx, 'ana@exemplo.org', 'Ana');
  token = (await loginBearer(ctx, 'ana@exemplo.org')).accessToken;
});

const create = (body: object) => ctx.http.post('/v1/me/profiles').set(bearer(token)).send(body);

describe('perfis', () => {
  it('cria, edita e exclui perfis', async () => {
    const created = await create({ name: 'Bia', avatar: 'avatar-03' }).expect(201);
    expect(created.body).toMatchObject({ name: 'Bia', avatar: 'avatar-03', hasPin: false });
    const updated = await ctx.http
      .patch(`/v1/me/profiles/${created.body.id}`)
      .set(bearer(token))
      .send({ name: 'Beatriz', preferredLocale: 'en-US' })
      .expect(200);
    expect(updated.body).toMatchObject({ name: 'Beatriz', preferredLocale: 'en-US' });
    await ctx.http.delete(`/v1/me/profiles/${created.body.id}`).set(bearer(token)).expect(204);
    const list = await ctx.http.get('/v1/me/profiles').set(bearer(token)).expect(200);
    expect(list.body).toHaveLength(1);
  });

  it('respeita o limite de perfis por conta', async () => {
    for (const name of ['B', 'C', 'D', 'E']) await create({ name }).expect(201);
    const res = await create({ name: 'F' }).expect(409);
    expect(res.body.code).toBe('PROFILE_LIMIT_REACHED');
  });

  it('não permite nomes repetidos (sem diferenciar maiúsculas)', async () => {
    const res = await create({ name: 'ANA' }).expect(409);
    expect(res.body.code).toBe('PROFILE_NAME_TAKEN');
  });

  it('perfil infantil exige classificação máxima válida', async () => {
    expect((await create({ name: 'Kids', isKids: true }).expect(400)).body.code).toBe(
      'KIDS_PROFILE_NEEDS_RATING',
    );
    expect(
      (await create({ name: 'Kids', isKids: true, maxMaturityRatingId: 'XX-99' }).expect(400)).body
        .code,
    ).toBe('INVALID_MATURITY_RATING');
    const ok = await create({ name: 'Kids', isKids: true, maxMaturityRatingId: 'BR-10' }).expect(
      201,
    );
    expect(ok.body.maxMaturityRatingId).toBe('BR-10');
  });

  it('não permite excluir o último perfil', async () => {
    const [only] = (await ctx.http.get('/v1/me/profiles').set(bearer(token))).body;
    const res = await ctx.http.delete(`/v1/me/profiles/${only.id}`).set(bearer(token)).expect(409);
    expect(res.body.code).toBe('LAST_PROFILE');
  });

  it('exige PIN para selecionar perfil protegido e limita tentativas', async () => {
    const p = await create({ name: 'Adulto', pin: '4321' }).expect(201);
    expect(p.body.hasPin).toBe(true);
    expect(JSON.stringify(p.body)).not.toContain('4321');
    const select = (pin?: string) =>
      ctx.http
        .post(`/v1/me/profiles/${p.body.id}/select`)
        .set(bearer(token))
        .send(pin ? { pin } : {});

    await select().expect(403);
    await select('0000').expect(403);
    await select('4321').expect(200);
    for (let i = 0; i < 5; i++) await select('0000');
    await select('4321').expect(429);
  });

  it('não acessa perfis de outra conta', async () => {
    await registerVerified(ctx, 'bob@exemplo.org', 'Bob');
    const bob = await loginBearer(ctx, 'bob@exemplo.org');
    const [anaProfile] = (await ctx.http.get('/v1/me/profiles').set(bearer(token))).body;
    await ctx.http
      .patch(`/v1/me/profiles/${anaProfile.id}`)
      .set(bearer(bob.accessToken))
      .send({ name: 'Invadido' })
      .expect(404);
    await ctx.http
      .delete(`/v1/me/profiles/${anaProfile.id}`)
      .set(bearer(bob.accessToken))
      .expect(404);
  });

  it('lista classificações indicativas sem autenticação', async () => {
    const res = await ctx.http.get('/v1/maturity-ratings').expect(200);
    expect(res.body.map((r: { code: string }) => r.code)).toEqual([
      'L',
      '10',
      '12',
      '14',
      '16',
      '18',
    ]);
  });
});
