import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestContext,
  grantRole,
  loginBearer,
  PASSWORD,
  registerVerified,
  resetState,
  type TestContext,
} from '../../test/helpers.js';

let ctx: TestContext;
let admin: Awaited<ReturnType<typeof loginBearer>>;
let viewer: Awaited<ReturnType<typeof loginBearer>>;

beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(() => ctx.close());
beforeEach(async () => {
  await resetState(ctx);
  await registerVerified(ctx, 'admin@exemplo.org', 'Admin');
  await registerVerified(ctx, 'ana@exemplo.org', 'Ana');
  await grantRole(ctx, 'admin@exemplo.org', 'admin');
  admin = await loginBearer(ctx, 'admin@exemplo.org');
  viewer = await loginBearer(ctx, 'ana@exemplo.org');
});

describe('autorização', () => {
  it('espectador não acessa rotas administrativas', async () => {
    await ctx.http.get('/v1/admin/users').set(bearer(viewer.accessToken)).expect(403);
    await ctx.http.get('/v1/admin/audit-logs').set(bearer(viewer.accessToken)).expect(403);
    await ctx.http.get('/v1/admin/settings').set(bearer(viewer.accessToken)).expect(403);
  });

  it('sem autenticação recebe 401', async () => {
    await ctx.http.get('/v1/admin/users').expect(401);
    await ctx.http.get('/v1/me').expect(401);
  });

  it('suporte consulta, mas não bloqueia nem altera funções', async () => {
    await grantRole(ctx, 'ana@exemplo.org', 'support');
    await ctx.http.get('/v1/admin/users').set(bearer(viewer.accessToken)).expect(200);
    await ctx.http
      .post(`/v1/admin/users/${admin.user.id}/block`)
      .set(bearer(viewer.accessToken))
      .send({ reason: 'teste' })
      .expect(403);
    await ctx.http
      .put(`/v1/admin/users/${viewer.user.id}/roles`)
      .set(bearer(viewer.accessToken))
      .send({ roles: ['admin'] })
      .expect(403);
  });
});

describe('gestão de usuários', () => {
  it('lista com busca e pagina', async () => {
    const res = await ctx.http
      .get('/v1/admin/users')
      .query({ q: 'ana', pageSize: 10 })
      .set(bearer(admin.accessToken))
      .expect(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 10 });
    expect(res.body.items[0]).toMatchObject({ email: 'ana@exemplo.org', roles: ['viewer'] });
  });

  it('trata curingas da busca como texto', async () => {
    const res = await ctx.http
      .get('/v1/admin/users')
      .query({ q: '%' })
      .set(bearer(admin.accessToken))
      .expect(200);
    expect(res.body.total).toBe(0);
  });

  it('bloqueio encerra sessões e impede login; desbloqueio restaura', async () => {
    await ctx.http
      .post(`/v1/admin/users/${viewer.user.id}/block`)
      .set(bearer(admin.accessToken))
      .send({ reason: 'Violação dos termos' })
      .expect(204);
    await ctx.http.get('/v1/me').set(bearer(viewer.accessToken)).expect(401);
    const login = await ctx.http
      .post('/v1/auth/login')
      .send({ email: 'ana@exemplo.org', password: PASSWORD })
      .expect(403);
    expect(login.body.code).toBe('ACCOUNT_BLOCKED');

    const detail = await ctx.http
      .get(`/v1/admin/users/${viewer.user.id}`)
      .set(bearer(admin.accessToken))
      .expect(200);
    expect(detail.body).toMatchObject({
      status: 'blocked',
      blockedReason: 'Violação dos termos',
      sessions: [],
    });

    await ctx.http
      .post(`/v1/admin/users/${viewer.user.id}/unblock`)
      .set(bearer(admin.accessToken))
      .expect(204);
    await loginBearer(ctx, 'ana@exemplo.org');
  });

  it('administrador não bloqueia a si mesmo', async () => {
    const res = await ctx.http
      .post(`/v1/admin/users/${admin.user.id}/block`)
      .set(bearer(admin.accessToken))
      .send({ reason: 'teste' })
      .expect(400);
    expect(res.body.code).toBe('CANNOT_BLOCK_SELF');
  });

  it('altera funções, com efeito imediato nas permissões', async () => {
    const res = await ctx.http
      .put(`/v1/admin/users/${viewer.user.id}/roles`)
      .set(bearer(admin.accessToken))
      .send({ roles: ['viewer', 'support'] })
      .expect(200);
    expect(res.body.roles).toEqual(['support', 'viewer']);
    await ctx.http.get('/v1/admin/users').set(bearer(viewer.accessToken)).expect(200);

    const unknown = await ctx.http
      .put(`/v1/admin/users/${viewer.user.id}/roles`)
      .set(bearer(admin.accessToken))
      .send({ roles: ['superuser'] })
      .expect(400);
    expect(unknown.body.code).toBe('UNKNOWN_ROLE');
  });

  it('impede remover o último administrador', async () => {
    const res = await ctx.http
      .put(`/v1/admin/users/${admin.user.id}/roles`)
      .set(bearer(admin.accessToken))
      .send({ roles: ['viewer'] })
      .expect(409);
    expect(res.body.code).toBe('LAST_ADMIN');
  });

  it('encerra uma sessão específica do usuário', async () => {
    await ctx.http
      .delete(`/v1/admin/users/${viewer.user.id}/sessions/${viewer.sessionId}`)
      .set(bearer(admin.accessToken))
      .expect(204);
    await ctx.http.get('/v1/me').set(bearer(viewer.accessToken)).expect(401);
  });
});

describe('auditoria e configurações', () => {
  it('registra ações administrativas e pagina por cursor', async () => {
    await ctx.http
      .post(`/v1/admin/users/${viewer.user.id}/block`)
      .set(bearer(admin.accessToken))
      .send({ reason: 'Motivo registrado' })
      .expect(204);
    const page = await ctx.http
      .get('/v1/admin/audit-logs')
      .query({ action: 'admin.user_blocked' })
      .set(bearer(admin.accessToken))
      .expect(200);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.items[0]).toMatchObject({
      actorEmail: 'admin@exemplo.org',
      entityId: viewer.user.id,
      metadata: { reason: 'Motivo registrado' },
    });

    const first = await ctx.http
      .get('/v1/admin/audit-logs')
      .query({ limit: 2 })
      .set(bearer(admin.accessToken))
      .expect(200);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await ctx.http
      .get('/v1/admin/audit-logs')
      .query({ limit: 2, before: first.body.nextCursor })
      .set(bearer(admin.accessToken))
      .expect(200);
    const ids = new Set(
      [...first.body.items, ...second.body.items].map((i: { id: string }) => i.id),
    );
    expect(ids.size).toBe(first.body.items.length + second.body.items.length);
  });

  it('valida e audita mudanças de configuração', async () => {
    await ctx.http
      .put('/v1/admin/settings/profiles.max_per_account')
      .set(bearer(admin.accessToken))
      .send({ value: 'muitos' })
      .expect(400);
    await ctx.http
      .put('/v1/admin/settings/nao.existe')
      .set(bearer(admin.accessToken))
      .send({ value: 1 })
      .expect(404);
    const res = await ctx.http
      .put('/v1/admin/settings/profiles.max_per_account')
      .set(bearer(admin.accessToken))
      .send({ value: 2 })
      .expect(200);
    expect(res.body).toMatchObject({
      key: 'profiles.max_per_account',
      value: 2,
      updatedBy: admin.user.id,
    });

    await ctx.http
      .post('/v1/me/profiles')
      .set(bearer(viewer.accessToken))
      .send({ name: 'B' })
      .expect(201);
    await ctx.http
      .post('/v1/me/profiles')
      .set(bearer(viewer.accessToken))
      .send({ name: 'C' })
      .expect(409);
  });
});
