import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestContext,
  lastMailToken,
  loginBearer,
  ORIGIN,
  PASSWORD,
  registerVerified,
  resetState,
  type TestContext,
} from '../../test/helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(() => ctx.close());
beforeEach(() => resetState(ctx));

const cookiesOf = (res: { headers: Record<string, unknown> }) =>
  (res.headers['set-cookie'] as string[] | undefined) ?? [];

describe('cadastro e verificação de e-mail', () => {
  it('cria conta com perfil padrão e função de espectador', async () => {
    await registerVerified(ctx, 'ana@exemplo.org', 'Ana');
    const { accessToken } = await loginBearer(ctx, 'ANA@exemplo.org');
    const me = await ctx.http.get('/v1/me').set(bearer(accessToken)).expect(200);
    expect(me.body).toMatchObject({
      email: 'ana@exemplo.org',
      roles: ['viewer'],
      emailVerified: true,
    });
    const profiles = await ctx.http.get('/v1/me/profiles').set(bearer(accessToken)).expect(200);
    expect(profiles.body).toHaveLength(1);
    expect(profiles.body[0].name).toBe('Ana');
  });

  it('responde igual para e-mail já cadastrado e avisa o titular', async () => {
    await registerVerified(ctx, 'ana@exemplo.org');
    const res = await ctx.http
      .post('/v1/auth/register')
      .send({ email: 'ana@exemplo.org', password: PASSWORD, displayName: 'Outra' })
      .expect(202);
    expect(res.body.message).toMatch(/Se o e-mail puder ser usado/);
    const events = await ctx.db.selectFrom('outbox_events').select('payload').execute();
    expect(events.map((e) => (e.payload as { template: string }).template)).toContain(
      'already-registered',
    );
    const users = await ctx.db.selectFrom('users').select('id').execute();
    expect(users).toHaveLength(1);
  });

  it('recusa senha fraca com erro por campo', async () => {
    const res = await ctx.http
      .post('/v1/auth/register')
      .send({ email: 'b@exemplo.org', password: '1234567890', displayName: 'B' })
      .expect(400);
    expect(res.body).toMatchObject({ code: 'WEAK_PASSWORD', errors: [{ field: 'password' }] });
  });

  it('recusa campos desconhecidos', async () => {
    const res = await ctx.http
      .post('/v1/auth/register')
      .send({ email: 'b@exemplo.org', password: PASSWORD, displayName: 'B', role: 'admin' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('exige e-mail confirmado para entrar e o token é de uso único', async () => {
    await ctx.http
      .post('/v1/auth/register')
      .send({ email: 'c@exemplo.org', password: PASSWORD, displayName: 'C' })
      .expect(202);
    const login = await ctx.http
      .post('/v1/auth/login')
      .send({ email: 'c@exemplo.org', password: PASSWORD })
      .expect(403);
    expect(login.body.code).toBe('EMAIL_NOT_VERIFIED');

    const token = await lastMailToken(ctx, 'c@exemplo.org', 'verify-email');
    await ctx.http.post('/v1/auth/verify-email').send({ token }).expect(204);
    const reused = await ctx.http.post('/v1/auth/verify-email').send({ token }).expect(400);
    expect(reused.body.code).toBe('INVALID_TOKEN');
  });

  it('respeita a configuração que desativa o cadastro', async () => {
    await ctx.db
      .updateTable('system_settings')
      .set({ value: 'false' })
      .where('key', '=', 'auth.registration_enabled')
      .execute();
    const res = await ctx.http
      .post('/v1/auth/register')
      .send({ email: 'd@exemplo.org', password: PASSWORD, displayName: 'D' })
      .expect(403);
    expect(res.body.code).toBe('REGISTRATION_DISABLED');
  });
});

describe('login e sessões', () => {
  beforeEach(() => registerVerified(ctx, 'ana@exemplo.org', 'Ana'));

  it('navegador recebe cookies httpOnly e não recebe tokens no corpo', async () => {
    const res = await ctx.http
      .post('/v1/auth/login')
      .set('origin', ORIGIN)
      .send({ email: 'ana@exemplo.org', password: PASSWORD })
      .expect(200);
    expect(res.body.accessToken).toBeUndefined();
    const cookies = cookiesOf(res);
    expect(cookies.find((c) => c.startsWith('os_at='))).toMatch(/HttpOnly/);
    expect(cookies.find((c) => c.startsWith('os_rt='))).toMatch(/Path=\/v1\/auth/);

    const agent = (await import('supertest')).default.agent(ctx.app.getHttpServer());
    await agent
      .post('/v1/auth/login')
      .set('origin', ORIGIN)
      .send({ email: 'ana@exemplo.org', password: PASSWORD })
      .expect(200);
    await agent.get('/v1/me').expect(200);
    await agent.post('/v1/auth/refresh').set('origin', ORIGIN).send({}).expect(200);
    await agent.post('/v1/auth/logout').set('origin', ORIGIN).expect(204);
    await agent.get('/v1/me').expect(401);
  });

  it('senha errada é genérica e conta inexistente responde igual', async () => {
    const wrong = await ctx.http
      .post('/v1/auth/login')
      .send({ email: 'ana@exemplo.org', password: 'senha-errada-123' })
      .expect(401);
    const unknown = await ctx.http
      .post('/v1/auth/login')
      .send({ email: 'ninguem@exemplo.org', password: 'senha-errada-123' })
      .expect(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.detail).toBe(wrong.body.detail);
  });

  it('bloqueia a conta temporariamente após 5 falhas, mesmo com a senha certa', async () => {
    for (let i = 0; i < 5; i++) {
      await ctx.http
        .post('/v1/auth/login')
        .send({ email: 'ana@exemplo.org', password: 'senha-errada-123' })
        .expect(401);
    }
    const res = await ctx.http
      .post('/v1/auth/login')
      .send({ email: 'ana@exemplo.org', password: PASSWORD })
      .expect(429);
    expect(res.body.code).toBe('ACCOUNT_TEMPORARILY_LOCKED');
  });

  it('rotaciona o refresh token e encerra a sessão quando um token usado reaparece', async () => {
    const first = await loginBearer(ctx, 'ana@exemplo.org');
    const second = await ctx.http
      .post('/v1/auth/refresh')
      .send({ refreshToken: first.refreshToken })
      .expect(200);
    expect(second.body.refreshToken).not.toBe(first.refreshToken);
    await ctx.http.get('/v1/me').set(bearer(second.body.accessToken)).expect(200);

    // Reuso do token antigo: possível roubo.
    await ctx.http.post('/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(401);
    await ctx.http.get('/v1/me').set(bearer(second.body.accessToken)).expect(401);
    await ctx.http
      .post('/v1/auth/refresh')
      .send({ refreshToken: second.body.refreshToken })
      .expect(401);

    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('action', '=', 'auth.refresh_token_reused')
      .execute();
    expect(audit).toHaveLength(1);
  });

  it('lista e encerra sessões; o token de acesso da sessão encerrada para na hora', async () => {
    const tv = await loginBearer(ctx, 'ana@exemplo.org');
    const phone = await loginBearer(ctx, 'ana@exemplo.org');
    const list = await ctx.http.get('/v1/me/sessions').set(bearer(phone.accessToken)).expect(200);
    expect(list.body).toHaveLength(2);
    expect(list.body.find((s: { current: boolean }) => s.current).id).toBe(phone.sessionId);

    await ctx.http
      .delete(`/v1/me/sessions/${tv.sessionId}`)
      .set(bearer(phone.accessToken))
      .expect(204);
    await ctx.http.get('/v1/me').set(bearer(tv.accessToken)).expect(401);
    await ctx.http.get('/v1/me').set(bearer(phone.accessToken)).expect(200);
  });

  it('encerra a sessão mais antiga ao exceder o limite configurado', async () => {
    await ctx.db
      .updateTable('system_settings')
      .set({ value: '2' })
      .where('key', '=', 'auth.max_sessions_per_user')
      .execute();
    const oldest = await loginBearer(ctx, 'ana@exemplo.org');
    await loginBearer(ctx, 'ana@exemplo.org');
    const newest = await loginBearer(ctx, 'ana@exemplo.org');
    await ctx.http.get('/v1/me').set(bearer(oldest.accessToken)).expect(401);
    const list = await ctx.http.get('/v1/me/sessions').set(bearer(newest.accessToken)).expect(200);
    expect(list.body).toHaveLength(2);
  });

  it('recusa escrita com cookie vinda de origem não autorizada (CSRF)', async () => {
    const res = await ctx.http
      .post('/v1/auth/logout')
      .set('origin', 'https://malicioso.example')
      .set('cookie', 'os_at=qualquer')
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('aplica limite por IP no login', async () => {
    for (let i = 0; i < 10; i++) {
      await ctx.http
        .post('/v1/auth/login')
        .send({ email: `x${i}@exemplo.org`, password: 'y'.repeat(12) });
    }
    const res = await ctx.http
      .post('/v1/auth/login')
      .send({ email: 'ana@exemplo.org', password: PASSWORD })
      .expect(429);
    expect(res.headers['retry-after']).toBeDefined();
  });
});

describe('senha', () => {
  beforeEach(() => registerVerified(ctx, 'ana@exemplo.org', 'Ana'));

  it('redefinição por e-mail troca a senha e encerra todas as sessões', async () => {
    const session = await loginBearer(ctx, 'ana@exemplo.org');
    await ctx.http.post('/v1/auth/forgot-password').send({ email: 'ana@exemplo.org' }).expect(202);
    await ctx.http
      .post('/v1/auth/forgot-password')
      .send({ email: 'ninguem@exemplo.org' })
      .expect(202);
    const token = await lastMailToken(ctx, 'ana@exemplo.org', 'reset-password');

    await ctx.http
      .post('/v1/auth/reset-password')
      .send({ token, password: 'outra frase senha segura' })
      .expect(204);
    await ctx.http.get('/v1/me').set(bearer(session.accessToken)).expect(401);
    await ctx.http
      .post('/v1/auth/login')
      .send({ email: 'ana@exemplo.org', password: PASSWORD })
      .expect(401);
    await loginBearer(ctx, 'ana@exemplo.org', 'outra frase senha segura');
    await ctx.http
      .post('/v1/auth/reset-password')
      .send({ token, password: 'mais uma frase senha' })
      .expect(400);
  });

  it('troca de senha exige a atual e mantém apenas a sessão corrente', async () => {
    const other = await loginBearer(ctx, 'ana@exemplo.org');
    const current = await loginBearer(ctx, 'ana@exemplo.org');
    await ctx.http
      .post('/v1/me/password')
      .set(bearer(current.accessToken))
      .send({ currentPassword: 'errada-errada', newPassword: 'nova frase senha segura' })
      .expect(400);
    await ctx.http
      .post('/v1/me/password')
      .set(bearer(current.accessToken))
      .send({ currentPassword: PASSWORD, newPassword: 'nova frase senha segura' })
      .expect(204);
    await ctx.http.get('/v1/me').set(bearer(other.accessToken)).expect(401);
    await ctx.http.get('/v1/me').set(bearer(current.accessToken)).expect(200);
  });
});

describe('exclusão de conta (LGPD)', () => {
  it('anonimiza a conta, remove perfis e sessões e libera o e-mail', async () => {
    await registerVerified(ctx, 'ana@exemplo.org', 'Ana');
    const session = await loginBearer(ctx, 'ana@exemplo.org');
    await ctx.http
      .post('/v1/me/deletion')
      .set(bearer(session.accessToken))
      .send({ password: PASSWORD })
      .expect(204);
    await ctx.http.get('/v1/me').set(bearer(session.accessToken)).expect(401);

    const user = await ctx.db
      .selectFrom('users')
      .selectAll()
      .where('id', '=', session.user.id)
      .executeTakeFirstOrThrow();
    expect(user).toMatchObject({
      status: 'deleted',
      password_hash: null,
      display_name: 'Conta excluída',
    });
    expect(user.email).not.toContain('ana');
    const profiles = await ctx.db
      .selectFrom('profiles')
      .select('id')
      .where('user_id', '=', session.user.id)
      .execute();
    expect(profiles).toHaveLength(0);

    await registerVerified(ctx, 'ana@exemplo.org', 'Ana de novo');
  });
});

describe('cópia dos dados (LGPD)', () => {
  it('entrega em JSON os dados da conta, sem senha nem dados de outras pessoas, e audita', async () => {
    await registerVerified(ctx, 'ana@exemplo.org', 'Ana');
    await registerVerified(ctx, 'bruno@exemplo.org', 'Bruno');
    const session = await loginBearer(ctx, 'ana@exemplo.org');
    await loginBearer(ctx, 'bruno@exemplo.org');
    const auth = bearer(session.accessToken);
    const profileId = (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body[0].id;
    await ctx.http.post(`/v1/me/profiles/${profileId}/select`).set(auth).send({}).expect(200);
    await ctx.http.post('/v1/me/search-history').set(auth).send({ query: 'Jardim' }).expect(204);

    const res = await ctx.http.get('/v1/me/data-export').set(auth).expect(200);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="open-stream-meus-dados-\d{4}-\d{2}-\d{2}\.json"/,
    );
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.account).toMatchObject({ email: 'ana@exemplo.org', displayName: 'Ana' });
    expect(res.body.account.roles.length).toBeGreaterThan(0);
    expect(res.body.profiles).toHaveLength(1);
    expect(res.body.profiles[0]).toMatchObject({ name: 'Ana', hasPin: false });
    expect(res.body.profiles[0].searches).toEqual([expect.objectContaining({ query: 'Jardim' })]);
    expect(res.body.sessions).toHaveLength(1);
    expect(res.body.activity.map((a: { action: string }) => a.action)).toContain(
      'auth.login_succeeded',
    );

    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/argon2|password_hash|pin_hash|token/i);
    expect(text).not.toContain('bruno');

    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('actor_user_id', '=', session.user.id)
      .where('action', '=', 'account.data_exported')
      .execute();
    expect(audit).toHaveLength(1);
  });

  it('exige login', async () => {
    await ctx.http.get('/v1/me/data-export').expect(401);
  });
});
