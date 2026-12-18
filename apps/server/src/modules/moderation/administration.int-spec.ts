import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  bearer,
  createTestContext,
  grantRole,
  lastMailToken,
  loginBearer,
  registerVerified,
  resetState,
  testConfig,
  type TestContext,
} from '../../test/helpers.js';
import { ObjectStorage } from '../../platform/storage/object-storage.js';
import { AuditService } from '../audit/audit.service.js';
import { CatalogSyncService } from '../catalog/application/catalog-sync.service.js';
import { LicenseCheck } from '../licensing/application/license-check.service.js';
import { LicenseRetention } from '../licensing/application/license-retention.service.js';
import { MediaProcessor } from '../media/application/media-processor.js';
import { StatsRollup } from '../stats/application/stats-rollup.service.js';

/*
 * Fase 6 contra PostgreSQL, S3 e FFmpeg reais: denúncia → retirada pela moderação → o player para;
 * pedido de retirada público com e-mail confirmado; licença completa (suspensão, hospedagem,
 * territórios excluídos, pendências); estatísticas, relatórios CSV e integrações.
 */
let ctx: TestContext;
let sync: CatalogSyncService;
let processor: MediaProcessor;
const clip = readFileSync(inject('clipPath'));
const PDF = Buffer.from('%PDF-1.4\n% contrato de teste\n');
const job = { id: '00000000-0000-7000-8000-000000000000', attempts: 1, max_attempts: 3 } as never;
const TMDB = 'movie/1999990001';

beforeAll(async () => {
  ctx = await createTestContext();
  sync = ctx.app.get(CatalogSyncService);
  processor = ctx.app.get(MediaProcessor);
}, 60_000);
beforeEach(() => resetState(ctx));
afterAll(() => ctx.close());

async function titleId() {
  await sync.importFromTmdb(TMDB);
  const row = await ctx.db
    .selectFrom('title_external_ids')
    .select('title_id')
    .where('source', '=', 'tmdb')
    .where('external_id', '=', TMDB)
    .executeTakeFirstOrThrow();
  return row.title_id;
}

async function staff(email: string, role: string) {
  await registerVerified(ctx, email);
  await grantRole(ctx, email, role);
  return bearer((await loginBearer(ctx, email)).accessToken);
}

async function viewer(email: string) {
  await registerVerified(ctx, email);
  const auth = bearer((await loginBearer(ctx, email)).accessToken);
  const [profile] = (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body as {
    id: string;
  }[];
  await ctx.http.post(`/v1/me/profiles/${profile!.id}/select`).set(auth).send({}).expect(200);
  return auth;
}

async function license(
  creator: Record<string, string>,
  reviewer: Record<string, string>,
  body: Record<string, unknown>,
  beforeSubmit?: (id: string) => Promise<unknown>,
) {
  const created = await ctx.http
    .post('/v1/admin/licenses')
    .set(creator)
    .send({
      kind: 'public_domain',
      licensor: 'Domínio público',
      territories: ['BR'],
      validFrom: '2020-01-01',
      allowsStreaming: true,
      sourceUrl: 'https://archive.org/details/exemplo',
      ...body,
    })
    .expect(201);
  await beforeSubmit?.(created.body.id);
  await ctx.http.post(`/v1/admin/licenses/${created.body.id}/submit`).set(creator).expect(200);
  await ctx.http
    .post(`/v1/admin/licenses/${created.body.id}/review`)
    .set(reviewer)
    .send({ decision: 'approve' })
    .expect(200);
  return created.body.id as string;
}

async function uploadClip(auth: Record<string, string>, title: string) {
  const started = await ctx.http
    .post('/v1/admin/media/uploads')
    .set(auth)
    .send({ titleId: title, fileName: 'clipe.mp4', sizeBytes: clip.length })
    .expect(201);
  const { asset, partSize } = started.body as { asset: { id: string }; partSize: number };
  for (let part = 1; (part - 1) * partSize < clip.length; part++) {
    await ctx.http
      .put(`/v1/admin/media/${asset.id}/parts/${part}`)
      .set(auth)
      .set('content-type', 'application/octet-stream')
      .send(clip.subarray((part - 1) * partSize, part * partSize))
      .expect(200);
  }
  await ctx.http.post(`/v1/admin/media/${asset.id}/complete`).set(auth).expect(200);
  await processor.process(asset.id, job);
}

/** Título com vídeo e licença aprovada; retorna os ids. */
async function playableTitle() {
  const title = await titleId();
  const ana = await staff('ana.admin@exemplo.org', 'admin');
  const bia = await staff('bia.admin@exemplo.org', 'admin');
  await uploadClip(ana, title);
  const licenseId = await license(ana, bia, { titleId: title });
  return { title, licenseId, ana, bia };
}

const mailsTo = (to: string, template: string) =>
  ctx.db
    .selectFrom('outbox_events')
    .select('payload')
    .where('type', '=', 'mail.send')
    .where(sql<string>`payload->>'to'`, '=', to)
    .where(sql<string>`payload->>'template'`, '=', template)
    .execute();

describe('denúncias e moderação', () => {
  it('quem assiste denuncia; a moderação suspende a licença e o player para; desfaz e conclui', async () => {
    const { title, licenseId } = await playableTitle();
    const mod = await staff('moderacao@exemplo.org', 'moderator');
    const carla = await viewer('carla@exemplo.org');

    const session = (
      await ctx.http.post('/v1/playback/sessions').set(carla).send({ titleId: title }).expect(200)
    ).body as { sessionId: string };
    // O player manda a qualidade junto com o batimento.
    await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/heartbeat`)
      .set(carla)
      .send({
        positionSeconds: 1,
        quality: {
          startupMs: 850,
          rebufferCount: 1,
          rebufferMs: 400,
          bitrateKbps: 900,
          height: 360,
        },
      })
      .expect(200);
    // Contadores só crescem; o tempo até começar é o primeiro informado.
    await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/heartbeat`)
      .set(carla)
      .send({ positionSeconds: 2, quality: { startupMs: 5, rebufferCount: 0 } })
      .expect(200);
    const q = await ctx.db
      .selectFrom('playback_sessions')
      .select(['startup_ms', 'rebuffer_count', 'height'])
      .where('id', '=', session.sessionId)
      .executeTakeFirstOrThrow();
    expect(q).toEqual({ startup_ms: 850, rebuffer_count: 1, height: 360 });

    const created = await ctx.http
      .post('/v1/reports')
      .set(carla)
      .send({
        titleId: title,
        reason: 'copyright',
        details: 'Este filme não é de domínio público.',
      })
      .expect(200);
    expect(created.body.duplicate).toBe(false);
    const again = await ctx.http
      .post('/v1/reports')
      .set(carla)
      .send({ titleId: title, reason: 'other' })
      .expect(200);
    expect(again.body).toEqual({ id: created.body.id, duplicate: true });
    await ctx.http.post('/v1/reports').set(carla).send({ reason: 'other' }).expect(400);

    // Quem assiste não vê a fila.
    await ctx.http.get('/v1/admin/moderation/reports').set(carla).expect(403);
    const queue = await ctx.http
      .get('/v1/admin/moderation/reports?status=pending')
      .set(mod)
      .expect(200);
    expect(queue.body.total).toBe(1);
    expect(queue.body.items[0]).toMatchObject({
      kind: 'report',
      reason: 'copyright',
      status: 'open',
      overdue: false,
    });
    const id = created.body.id as string;

    const claimed = await ctx.http
      .post(`/v1/admin/moderation/reports/${id}/claim`)
      .set(mod)
      .expect(200);
    expect(claimed.body.status).toBe('in_review');
    expect(claimed.body.title.playableLicenseId).toBe(licenseId);

    // Moderação não aprova licenças, mas suspende pela denúncia (a licença fica vinculada).
    await ctx.http
      .post(`/v1/admin/licenses/${licenseId}/suspend`)
      .set(mod)
      .send({ reason: 'direto' })
      .expect(403);
    const acted = await ctx.http
      .post(`/v1/admin/moderation/reports/${id}/action`)
      .set(mod)
      .send({
        action: 'license_suspended',
        reason: 'Conferir a cadeia de direitos.',
        interim: true,
      })
      .expect(200);
    expect(acted.body).toMatchObject({
      action: 'license_suspended',
      actionLicenseId: licenseId,
      interim: true,
    });
    const twice = await ctx.http
      .post(`/v1/admin/moderation/reports/${id}/action`)
      .set(mod)
      .send({ action: 'title_hidden', reason: 'de novo' })
      .expect(409);
    expect(twice.body.code).toBe('MODERATION_ACTION_ACTIVE');

    // O player para no próximo batimento e não começa de novo.
    const stopped = await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/heartbeat`)
      .set(carla)
      .send({ positionSeconds: 3 })
      .expect(410);
    expect(stopped.body.code).toBe('PLAYBACK_REVOKED');
    await ctx.http.post('/v1/playback/sessions').set(carla).send({ titleId: title }).expect(403);
    const lic = (await ctx.http.get(`/v1/admin/licenses/${licenseId}`).set(mod).expect(200)).body;
    expect(lic).toMatchObject({
      status: 'suspended',
      effectiveStatus: 'suspended',
      playable: false,
    });
    expect(lic.suspendedBy.name).toBe('Pessoa');

    // Improcedente com retirada ativa não é aceito.
    const blocked = await ctx.http
      .post(`/v1/admin/moderation/reports/${id}/resolve`)
      .set(mod)
      .send({ decision: 'dismissed', note: 'Licença conferida.' })
      .expect(409);
    expect(blocked.body.code).toBe('MODERATION_ACTION_ACTIVE');

    await ctx.http
      .post(`/v1/admin/moderation/reports/${id}/lift`)
      .set(mod)
      .send({ note: 'Documento do acervo conferido.' })
      .expect(200);
    await ctx.http.post('/v1/playback/sessions').set(carla).send({ titleId: title }).expect(200);

    await ctx.http
      .post(`/v1/admin/moderation/reports/${id}/notes`)
      .set(mod)
      .send({ body: 'Acervo confirma.' })
      .expect(200);
    const done = await ctx.http
      .post(`/v1/admin/moderation/reports/${id}/resolve`)
      .set(mod)
      .send({ decision: 'dismissed', note: 'A obra está em domínio público no Brasil.' })
      .expect(200);
    expect(done.body).toMatchObject({
      status: 'dismissed',
      action: null,
      resolvedBy: { name: 'Pessoa' },
    });
    expect(done.body.events.map((e: { kind: string }) => e.kind)).toEqual([
      'created',
      'assigned',
      'action',
      'action_lifted',
      'note',
      'status',
    ]);
    const mails = await mailsTo('carla@exemplo.org', 'moderation-resolved');
    expect(mails).toHaveLength(1);
    expect((mails[0]!.payload as { data: { upheld: boolean } }).data.upheld).toBe(false);

    const actions = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('action', 'like', 'moderation.%')
      .orderBy('id')
      .execute();
    expect(actions.map((a) => a.action)).toEqual([
      'moderation.reported',
      'moderation.claimed',
      'moderation.action_applied',
      'moderation.action_lifted',
      'moderation.noted',
      'moderation.resolved',
    ]);
    await ctx.http.post(`/v1/admin/moderation/reports/${id}/claim`).set(mod).expect(409);
  }, 90_000);

  it('pedido de retirada público só entra na fila com o e-mail confirmado; ocultar é ação manual', async () => {
    const title = await titleId();
    const mod = await staff('moderacao@exemplo.org', 'moderator');
    const support = await staff('suporte@exemplo.org', 'support');
    const base = {
      claimantName: 'Estúdio Exemplo',
      claimantEmail: 'Juridico@Estudio.example',
      workDescription: 'Somos os titulares dos direitos patrimoniais desta obra.',
      evidenceUrl: 'https://estudio.example/registro',
      goodFaith: true,
    };

    const badUrl = await ctx.http
      .post('/v1/takedown-requests')
      .send({ ...base, contentUrl: 'https://outro.example/qualquer' })
      .expect(400);
    expect(badUrl.body.code).toBe('CONTENT_URL_INVALID');
    await ctx.http
      .post('/v1/takedown-requests')
      .send({ ...base, goodFaith: false, contentUrl: `https://x.org/titulo/${title}` })
      .expect(400);
    await ctx.http
      .post('/v1/takedown-requests')
      .send({ ...base, contentUrl: `http://localhost:3000/titulo/${title}` })
      .expect(202);

    // Sem confirmação: fora da fila e o título continua no ar.
    expect(
      (await ctx.http.get('/v1/admin/moderation/reports').set(mod).expect(200)).body.total,
    ).toBe(0);
    const titleRow = await ctx.db
      .selectFrom('titles')
      .select('status')
      .where('id', '=', title)
      .executeTakeFirstOrThrow();
    expect(titleRow.status).toBe('published');

    const token = await lastMailToken(ctx, 'juridico@estudio.example', 'takedown-confirm');
    await ctx.http
      .post('/v1/takedown-requests/confirm')
      .send({ token: 'x'.repeat(43) })
      .expect(400);
    await ctx.http.post('/v1/takedown-requests/confirm').send({ token }).expect(204);
    await ctx.http.post('/v1/takedown-requests/confirm').send({ token }).expect(400); // token usado
    expect(await mailsTo('juridico@estudio.example', 'takedown-received')).toHaveLength(1);

    const queue = (
      await ctx.http.get('/v1/admin/moderation/reports?kind=takedown').set(mod).expect(200)
    ).body;
    expect(queue.total).toBe(1);
    const item = queue.items[0];
    const hours = (new Date(item.dueAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47);
    expect(hours).toBeLessThanOrEqual(48);
    const detail = (
      await ctx.http.get(`/v1/admin/moderation/reports/${item.id}`).set(support).expect(200)
    ).body;
    expect(detail.claimant).toMatchObject({
      name: 'Estúdio Exemplo',
      email: 'juridico@estudio.example',
    });

    // Suporte lê, mas não age.
    await ctx.http
      .post(`/v1/admin/moderation/reports/${item.id}/action`)
      .set(support)
      .send({ action: 'title_hidden', reason: 'cautelar' })
      .expect(403);
    const wrong = await ctx.http
      .post(`/v1/admin/moderation/reports/${item.id}/action`)
      .set(mod)
      .send({ action: 'channel_suspended', reason: 'cautelar' })
      .expect(400);
    expect(wrong.body.code).toBe('VALIDATION_FAILED');
    await ctx.http
      .post(`/v1/admin/moderation/reports/${item.id}/action`)
      .set(mod)
      .send({ action: 'title_hidden', reason: 'Retirada cautelar até a análise.', interim: true })
      .expect(200);
    const hidden = await ctx.db
      .selectFrom('titles')
      .select(['status', 'hidden_reason'])
      .where('id', '=', title)
      .executeTakeFirstOrThrow();
    expect(hidden.status).toBe('hidden');
    expect(hidden.hidden_reason).toContain(item.id);

    const upheld = await ctx.http
      .post(`/v1/admin/moderation/reports/${item.id}/resolve`)
      .set(mod)
      .send({ decision: 'upheld', note: 'Titularidade comprovada.' })
      .expect(200);
    expect(upheld.body).toMatchObject({ status: 'upheld', action: 'title_hidden', interim: false });
    expect(await mailsTo('juridico@estudio.example', 'moderation-resolved')).toHaveLength(1);
  }, 60_000);
});

describe('licença completa', () => {
  it('hospedagem, território excluído, suspensão, pendências e calendário da instância', async () => {
    const title = await titleId();
    const ana = await staff('ana.admin@exemplo.org', 'admin');
    const bia = await staff('bia.admin@exemplo.org', 'admin');

    const calendar = (await ctx.http.get('/v1/admin/licenses/calendar').set(ana).expect(200)).body;
    expect(calendar.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(calendar.region).toBe('BR');
    const inDays = (n: number) => {
      const d = new Date(`${calendar.today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };

    const overlap = await ctx.http
      .post('/v1/admin/licenses')
      .set(ana)
      .send({
        titleId: title,
        kind: 'public_domain',
        licensor: 'X',
        sourceUrl: 'https://archive.org/details/x',
        territories: ['BR'],
        excludedTerritories: ['BR'],
        validFrom: '2020-01-01',
        allowsStreaming: true,
      })
      .expect(400);
    expect(overlap.body.code).toBe('INVALID_TERRITORIES');

    // Mundo todo, exceto o Brasil (região desta instância): não reproduz aqui.
    const excluded = await license(ana, bia, {
      titleId: title,
      territories: ['WW'],
      excludedTerritories: ['BR'],
    });
    let detail = (await ctx.http.get(`/v1/admin/licenses/${excluded}`).set(ana).expect(200)).body;
    expect(detail).toMatchObject({
      excludedTerritories: ['BR'],
      playable: false,
      playabilityProblem: 'territory',
    });
    await ctx.http
      .post(`/v1/admin/licenses/${excluded}/revoke`)
      .set(bia)
      .send({ reason: 'Substituída.' })
      .expect(200);

    // Sem permissão de hospedar o arquivo, vídeo não toca.
    const noHosting = await license(ana, bia, { titleId: title, allowsHosting: false });
    detail = (await ctx.http.get(`/v1/admin/licenses/${noHosting}`).set(ana).expect(200)).body;
    expect(detail).toMatchObject({
      allowsHosting: false,
      playable: false,
      playabilityProblem: 'hosting_not_allowed',
    });
    await ctx.http
      .post(`/v1/admin/licenses/${noHosting}/revoke`)
      .set(bia)
      .send({ reason: 'Substituída.' })
      .expect(200);

    const good = await license(ana, bia, {
      titleId: title,
      validUntil: inDays(10),
      reviewDueOn: inDays(-1),
      restrictions: 'Sem uso em publicidade.',
      allowsRedistribution: true,
      allowsCommercialUse: false,
    });
    detail = (await ctx.http.get(`/v1/admin/licenses/${good}`).set(ana).expect(200)).body;
    expect(detail).toMatchObject({
      playable: true,
      effectiveStatus: 'approved_with_restrictions',
      allowsRedistribution: true,
      allowsCommercialUse: false,
      reviewDueOn: inDays(-1),
    });
    const list = (await ctx.http.get(`/v1/admin/licenses?titleId=${title}`).set(ana).expect(200))
      .body.items as {
      id: string;
      effectiveStatus: string;
    }[];
    expect(list.find((l) => l.id === excluded)?.effectiveStatus).toBe('removed');

    let pending = (await ctx.http.get('/v1/admin/licenses/pending').set(ana).expect(200)).body;
    expect(pending.expiring.map((l: { id: string }) => l.id)).toEqual([good]);
    expect(pending.reviewOverdue.map((l: { id: string }) => l.id)).toEqual([good]);
    expect(pending.expiring[0].title).toMatchObject({ id: title });

    const noReason = await ctx.http
      .post(`/v1/admin/licenses/${good}/suspend`)
      .set(bia)
      .send({ reason: '  ' })
      .expect(400);
    expect(noReason.body.code).toBeDefined();
    await ctx.http
      .post(`/v1/admin/licenses/${good}/suspend`)
      .set(bia)
      .send({ reason: 'Documento em revisão.' })
      .expect(200);
    pending = (await ctx.http.get('/v1/admin/licenses/pending').set(ana).expect(200)).body;
    expect(pending.suspended.map((l: { id: string }) => l.id)).toEqual([good]);
    await ctx.http
      .post(`/v1/admin/licenses/${good}/suspend`)
      .set(bia)
      .send({ reason: 'De novo.' })
      .expect(409);
    const back = await ctx.http
      .post(`/v1/admin/licenses/${good}/reinstate`)
      .set(bia)
      .send({ note: 'Ok.' })
      .expect(200);
    expect(back.body).toMatchObject({ status: 'approved', suspendedAt: null, playable: true });
    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('action', 'in', ['license.suspended', 'license.reinstated'])
      .orderBy('id')
      .execute();
    expect(audit.map((a) => a.action)).toEqual(['license.suspended', 'license.reinstated']);
  }, 60_000);

  it('documentos de licença encerrada há mais de 5 anos são expurgados; a licença fica', async () => {
    const title = await titleId();
    const ana = await staff('ana.admin@exemplo.org', 'admin');
    const bia = await staff('bia.admin@exemplo.org', 'admin');
    const id = await license(ana, bia, { titleId: title }, (draft) =>
      ctx.http
        .post(`/v1/admin/licenses/${draft}/documents?fileName=contrato.pdf`)
        .set(ana)
        .set('content-type', 'application/octet-stream')
        .send(PDF)
        .expect(201),
    );
    await ctx.http
      .post(`/v1/admin/licenses/${id}/revoke`)
      .set(bia)
      .send({ reason: 'Fim do contrato.' })
      .expect(200);

    const storage = ctx.app.get(ObjectStorage);
    const retention = new LicenseRetention(
      ctx.db,
      storage,
      ctx.app.get(LicenseCheck),
      ctx.app.get(AuditService),
    );
    expect(await retention.purgeDocuments()).toBe(0); // revogada agora: fica
    await ctx.db
      .updateTable('licenses')
      .set({ revoked_at: new Date(Date.now() - 6 * 365 * 86_400_000) })
      .where('id', '=', id)
      .execute();
    expect(await storage.list(`licenses/${id}/`)).toHaveLength(1);
    expect(await retention.purgeDocuments()).toBe(1);
    expect(await storage.list(`licenses/${id}/`)).toHaveLength(0);
    const detail = (await ctx.http.get(`/v1/admin/licenses/${id}`).set(ana).expect(200)).body;
    expect(detail.documents).toEqual([]);
    expect(detail.documentsPurgedAt).not.toBeNull();
    expect(await retention.purgeDocuments()).toBe(0);
  }, 60_000);
});

describe('estatísticas, relatórios e integrações', () => {
  it('consolida as reproduções, mostra no painel e exporta CSV sem dados de contas', async () => {
    const { title, ana } = await playableTitle();
    const carla = await viewer('carla@exemplo.org');
    const session = (
      await ctx.http.post('/v1/playback/sessions').set(carla).send({ titleId: title }).expect(200)
    ).body as { sessionId: string };
    await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/heartbeat`)
      .set(carla)
      .send({ positionSeconds: 2, quality: { startupMs: 1200, bitrateKbps: 800, height: 360 } })
      .expect(200);

    const monitor = (await ctx.http.get('/v1/admin/stats/playback').set(ana).expect(200)).body;
    expect(monitor.sessions).toHaveLength(1);
    expect(monitor.sessions[0]).toMatchObject({
      title: { id: title },
      startupMs: 1200,
      height: 360,
    });
    expect(JSON.stringify(monitor)).not.toContain('carla@exemplo.org');

    await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/stop`)
      .set(carla)
      .send({ positionSeconds: 3, quality: { errorCode: 'shaka.3016', rebufferCount: 2 } })
      .expect(204);

    const rollup = new StatsRollup(ctx.db, testConfig());
    await rollup.rollupRecent();
    await rollup.rollupRecent(); // idempotente

    const dash = (await ctx.http.get('/v1/admin/stats/dashboard').set(ana).expect(200)).body;
    const today = dash.series.at(-1);
    expect(dash.series).toHaveLength(30);
    expect(today).toMatchObject({ day: dash.today, plays: 1, activeUsers: 1 });
    expect(today.newUsers).toBeGreaterThanOrEqual(3);
    expect(dash.topTitles[0]).toMatchObject({ id: title, plays: 1 });
    expect(dash.quality).toMatchObject({
      plays: 1,
      avgStartupMs: 1200,
      rebufferRatio: 1,
      errorRatio: 1,
    });
    expect(dash.licensesByState).toEqual({ approved: 1 });
    expect(dash.streamsNow).toBe(0);
    expect(dash.moderation).toEqual({ pending: 0, overdue: 0, interim: 0 });

    const month = dash.today.slice(0, 7);
    const csv = await ctx.http
      .get(`/v1/admin/reports/plays.csv?month=${month}`)
      .set(ana)
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    const lines = csv.text
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe(
      'month,title_id,name,plays,peak_daily_profiles,watch_hours,avg_startup_ms,rebuffer_plays,error_plays',
    );
    expect(lines[1]).toContain(`${month},${title},`);
    await ctx.http.get('/v1/admin/reports/plays.csv?month=2026-13').set(ana).expect(400);

    const pendingCsv = await ctx.http
      .get('/v1/admin/reports/license-pending.csv')
      .set(ana)
      .expect(200);
    expect(pendingCsv.text.replace(/^\uFEFF/, '').split('\r\n')[0]).toBe(
      'situation,license_id,title_id,title_name,licensor,status,valid_until,review_due_on',
    );
    const mod = await ctx.http
      .get(`/v1/admin/reports/moderation.csv?from=${dash.today}&to=${dash.today}`)
      .set(ana)
      .expect(200);
    expect(mod.text).toContain('resolved_on_time');
    await ctx.http
      .get(`/v1/admin/reports/moderation.csv?from=2026-12-31&to=2026-12-01`)
      .set(ana)
      .expect(400);

    // Auditoria com período e exportação.
    const audit = (
      await ctx.http
        .get(`/v1/admin/audit-logs?from=${dash.today}&to=${dash.today}&limit=5`)
        .set(ana)
        .expect(200)
    ).body;
    expect(audit.items.length).toBeGreaterThan(0);
    const none = (
      await ctx.http.get('/v1/admin/audit-logs?from=2000-01-01&to=2000-01-31').set(ana).expect(200)
    ).body;
    expect(none.items).toEqual([]);
    const exported = await ctx.http
      .get(`/v1/admin/audit-logs/export?from=${dash.today}`)
      .set(ana)
      .expect(200);
    expect(exported.text).toContain('license.approved');

    const integrations = (await ctx.http.get('/v1/admin/integrations').set(ana).expect(200))
      .body as {
      key: string;
      state: string;
      endpoint: string | null;
    }[];
    expect(integrations.map((i) => i.key)).toEqual([
      'tmdb',
      'wikidata',
      'internet_archive',
      'anilist',
      'search',
      'storage',
      'smtp',
    ]);
    expect(integrations.find((i) => i.key === 'storage')?.state).toBe('ok');
    expect(integrations.find((i) => i.key === 'search')?.state).toBe('ok');
    // Nada de credenciais na resposta.
    for (const i of integrations) expect(i.endpoint ?? '').not.toMatch(/@|token|password/i);

    const roles = (await ctx.http.get('/v1/admin/roles').set(ana).expect(200)).body as {
      key: string;
      permissions: string[];
    }[];
    expect(roles.map((r) => r.key).sort()).toEqual(['admin', 'moderator', 'support', 'viewer']);
    expect(roles.find((r) => r.key === 'moderator')?.permissions).toContain('moderation.manage');
    const permissions = (await ctx.http.get('/v1/admin/permissions').set(ana).expect(200)).body as {
      key: string;
    }[];
    expect(permissions.map((p) => p.key)).toContain('reports.read');

    // Quem assiste não vê nada disso.
    await ctx.http.get('/v1/admin/stats/dashboard').set(carla).expect(403);
    await ctx.http.get('/v1/admin/integrations').set(carla).expect(403);
  }, 90_000);
});
