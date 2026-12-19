import { readFileSync, statSync } from 'node:fs';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import {
  bearer,
  createTestContext,
  grantRole,
  loginBearer,
  mediaFetchStub,
  registerVerified,
  resetState,
  type TestContext,
} from '../../test/helpers.js';
import { CatalogSyncService } from '../catalog/application/catalog-sync.service.js';
import { MediaProcessor } from '../media/application/media-processor.js';
import { ObjectStorage } from '../../platform/storage/object-storage.js';

/*
 * Cadeia completa da Fase 3 contra PostgreSQL, S3 (SeaweedFS) e FFmpeg reais:
 * licença → envio em partes → processamento (CMAF/DASH/HLS) → sessão de reprodução → entrega.
 * Os títulos são os fictícios das fixtures do catálogo; o vídeo é um clipe sintético de 6 s.
 */
let ctx: TestContext;
let sync: CatalogSyncService;
let processor: MediaProcessor;
let storage: ObjectStorage;
const clip = readFileSync(inject('clipPath'));
const PDF = Buffer.from('%PDF-1.4\n% contrato de teste\n');
const job = { id: '00000000-0000-7000-8000-000000000000', attempts: 1, max_attempts: 3 } as never;

beforeAll(async () => {
  ctx = await createTestContext();
  sync = ctx.app.get(CatalogSyncService);
  processor = ctx.app.get(MediaProcessor);
  storage = ctx.app.get(ObjectStorage);
}, 60_000);
beforeEach(() => resetState(ctx));
afterAll(() => ctx.close());

async function titleId(tmdbId: string) {
  const row = await ctx.db
    .selectFrom('title_external_ids')
    .select('title_id')
    .where('source', '=', 'tmdb')
    .where('external_id', '=', tmdbId)
    .executeTakeFirstOrThrow();
  return row.title_id;
}

async function admin(email: string) {
  await registerVerified(ctx, email);
  await grantRole(ctx, email, 'admin');
  return bearer((await loginBearer(ctx, email)).accessToken);
}

/** Conta com perfil selecionado (infantil BR-10, se pedido). Cada chamada é um login (uma tela). */
async function viewer(email: string, kids = false) {
  const exists = await ctx.db
    .selectFrom('users')
    .select('id')
    .where('email', '=', email)
    .executeTakeFirst();
  if (!exists) await registerVerified(ctx, email);
  const auth = bearer((await loginBearer(ctx, email)).accessToken);
  const profiles = (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body as {
    id: string;
    isKids: boolean;
  }[];
  let profileId = profiles.find((p) => p.isKids === kids)?.id;
  if (!profileId) {
    profileId = (
      await ctx.http
        .post('/v1/me/profiles')
        .set(auth)
        .send({ name: 'Criança', isKids: true, maxMaturityRatingId: 'BR-10' })
        .expect(201)
    ).body.id;
  }
  await ctx.http.post(`/v1/me/profiles/${profileId}/select`).set(auth).send({}).expect(200);
  return auth;
}

/** Licença de domínio público aprovada por uma segunda pessoa (regra de quatro olhos). */
async function approvedLicense(
  title: string,
  creator: Record<string, string>,
  reviewer: Record<string, string>,
) {
  const created = await ctx.http
    .post('/v1/admin/licenses')
    .set(creator)
    .send({
      titleId: title,
      kind: 'public_domain',
      licensor: 'Domínio público',
      territories: ['BR'],
      validFrom: '2020-01-01',
      allowsStreaming: true,
      sourceUrl: 'https://archive.org/details/exemplo',
    })
    .expect(201);
  await ctx.http.post(`/v1/admin/licenses/${created.body.id}/submit`).set(creator).expect(200);
  await ctx.http
    .post(`/v1/admin/licenses/${created.body.id}/review`)
    .set(reviewer)
    .send({ decision: 'approve' })
    .expect(200);
  return created.body.id as string;
}

/** Envia o clipe em partes pela API e processa como o worker faria. */
async function uploadClip(auth: Record<string, string>, target: Record<string, unknown>) {
  const started = await ctx.http
    .post('/v1/admin/media/uploads')
    .set(auth)
    .send({ ...target, fileName: 'clipe.mp4', sizeBytes: clip.length })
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
  const completed = await ctx.http
    .post(`/v1/admin/media/${asset.id}/complete`)
    .set(auth)
    .expect(200);
  expect(completed.body.status).toBe('queued');
  await processor.process(asset.id, job);
  return asset.id;
}

/** Segue a URL de streaming (absoluta, com o host da API) contra o app em teste. */
const stream = (url: string) => ctx.http.get(new URL(url).pathname);

describe('licenças', () => {
  it('ciclo completo com documento e regra de quatro olhos, tudo auditado', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');
    const bia = await admin('bia.admin@exemplo.org');

    const created = await ctx.http
      .post('/v1/admin/licenses')
      .set(ana)
      .send({
        titleId: title,
        kind: 'contract',
        licensor: 'Produtora Exemplo',
        territories: ['BR'],
        validFrom: '2026-01-01',
        validUntil: '2027-12-31',
        allowsStreaming: true,
      })
      .expect(201);
    const id = created.body.id as string;
    expect(created.body).toMatchObject({
      status: 'draft',
      playable: false,
      playabilityProblem: 'not_approved',
    });

    // Contrato exige documento antes de ir para revisão.
    const incomplete = await ctx.http.post(`/v1/admin/licenses/${id}/submit`).set(ana).expect(400);
    expect(incomplete.body.code).toBe('LICENSE_INCOMPLETE');

    // O tipo vem do conteúdo, não do nome: texto com nome .pdf é recusado.
    const fake = await ctx.http
      .post(`/v1/admin/licenses/${id}/documents?fileName=contrato.pdf`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(Buffer.from('não sou um pdf'))
      .expect(400);
    expect(fake.body.code).toBe('DOCUMENT_TYPE_NOT_ALLOWED');

    const withDoc = await ctx.http
      .post(`/v1/admin/licenses/${id}/documents?fileName=contrato.pdf`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(PDF)
      .expect(201);
    expect(withDoc.body.documents).toEqual([
      expect.objectContaining({
        fileName: 'contrato.pdf',
        contentType: 'application/pdf',
        sizeBytes: PDF.length,
      }),
    ]);
    const download = await ctx.http
      .get(`/v1/admin/licenses/${id}/documents/${withDoc.body.documents[0].id}`)
      .set(ana)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(Buffer.compare(download.body as Buffer, PDF)).toBe(0);

    await ctx.http.post(`/v1/admin/licenses/${id}/submit`).set(ana).expect(200);
    // Em revisão, não se edita.
    await ctx.http
      .put(`/v1/admin/licenses/${id}`)
      .set(ana)
      .send({
        kind: 'contract',
        licensor: 'X',
        territories: ['BR'],
        validFrom: '2026-01-01',
        allowsStreaming: true,
      })
      .expect(409);

    const self = await ctx.http
      .post(`/v1/admin/licenses/${id}/review`)
      .set(ana)
      .send({ decision: 'approve' })
      .expect(403);
    expect(self.body.code).toBe('SECOND_REVIEWER_REQUIRED');

    const approved = await ctx.http
      .post(`/v1/admin/licenses/${id}/review`)
      .set(bia)
      .send({ decision: 'approve', note: 'Contrato conferido.' })
      .expect(200);
    expect(approved.body).toMatchObject({
      status: 'approved',
      reviewedBy: { name: 'Pessoa' },
      reviewNote: 'Contrato conferido.',
    });

    const revoked = await ctx.http
      .post(`/v1/admin/licenses/${id}/revoke`)
      .set(bia)
      .send({ reason: 'Contrato rescindido.' })
      .expect(200);
    expect(revoked.body).toMatchObject({
      status: 'revoked',
      playable: false,
      revokeReason: 'Contrato rescindido.',
    });

    const actions = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('entity_type', '=', 'license')
      .where('entity_id', '=', id)
      .orderBy('id')
      .execute();
    expect(actions.map((a) => a.action)).toEqual([
      'license.created',
      'license.document_added',
      'license.submitted',
      'license.approved',
      'license.revoked',
    ]);
  });

  it('com a regra de quatro olhos desligada, a mesma pessoa aprova e isso fica registrado', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');
    await ctx.http
      .put('/v1/admin/settings/licenses.require_second_reviewer')
      .set(ana)
      .send({ value: false })
      .expect(200);
    const id = await approvedLicense(title, ana, ana);
    const log = await ctx.db
      .selectFrom('audit_logs')
      .select('metadata')
      .where('action', '=', 'license.approved')
      .where('entity_id', '=', id)
      .executeTakeFirstOrThrow();
    expect(log.metadata).toMatchObject({ selfReviewed: true });
  });

  it('recusa período invertido e Creative Commons sem atribuição', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');
    const base = { titleId: title, licensor: 'X', territories: ['BR'], allowsStreaming: true };
    const inverted = await ctx.http
      .post('/v1/admin/licenses')
      .set(ana)
      .send({ ...base, kind: 'public_domain', validFrom: '2027-01-01', validUntil: '2026-01-01' })
      .expect(400);
    expect(inverted.body.code).toBe('INVALID_LICENSE_PERIOD');

    const cc = await ctx.http
      .post('/v1/admin/licenses')
      .set(ana)
      .send({
        ...base,
        kind: 'creative_commons',
        ccVariant: 'by-sa',
        validFrom: '2026-01-01',
        sourceUrl: 'https://exemplo.org/obra',
      })
      .expect(201);
    const submit = await ctx.http
      .post(`/v1/admin/licenses/${cc.body.id}/submit`)
      .set(ana)
      .expect(400);
    expect(submit.body.detail).toContain('atribuição');
  });
});

describe('mídia e reprodução', () => {
  it('do envio à reprodução: só com licença, entrega com token, progresso e retomada', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');
    const bia = await admin('bia.admin@exemplo.org');

    const assetId = await uploadClip(ana, { titleId: title });
    const asset = (await ctx.http.get(`/v1/admin/media/${assetId}`).set(ana).expect(200)).body;
    expect(asset).toMatchObject({
      status: 'ready',
      progress: 100,
      width: 640,
      height: 360,
      hasAudio: true,
      hasPoster: true,
      renditions: [{ height: 360, width: 640, videoBitrate: 800_000 }],
    });
    expect(asset.durationSeconds).toBeGreaterThan(5.5);
    const stored = await ctx.db
      .selectFrom('media_assets')
      .select('sha256')
      .where('id', '=', assetId)
      .executeTakeFirstOrThrow();
    expect(stored.sha256?.length).toBe(32);
    await ctx.http
      .get(`/v1/admin/media/${assetId}/poster`)
      .set(ana)
      .expect(200)
      .expect('content-type', 'image/jpeg');

    // Vídeo pronto, mas sem licença: nada é reproduzido.
    const carla = await viewer('carla@exemplo.org');
    const before = await ctx.http.get(`/v1/titles/${title}`).set(carla).expect(200);
    expect(before.body.playback).toMatchObject({ available: false });
    const denied = await ctx.http
      .post('/v1/playback/sessions')
      .set(carla)
      .send({ titleId: title })
      .expect(403);
    expect(denied.body.code).toBe('NOT_LICENSED');

    await approvedLicense(title, ana, bia);
    const after = await ctx.http.get(`/v1/titles/${title}`).set(carla).expect(200);
    expect(after.body.playback).toMatchObject({
      available: true,
      licenseKind: 'public_domain',
      resume: null,
    });

    // Origem inválida é recusada; a válida (fileira da home) fica na sessão, só para totais.
    await ctx.http
      .post('/v1/playback/sessions')
      .set(carla)
      .send({ titleId: title, origin: 'Fileira Com Espaço' })
      .expect(400);
    const session = (
      await ctx.http
        .post('/v1/playback/sessions')
        .set(carla)
        .send({ titleId: title, origin: 'recommended' })
        .expect(200)
    ).body;
    expect(session).toMatchObject({ startPositionSeconds: 0, heartbeatIntervalSeconds: 15 });
    expect(
      (
        await ctx.db
          .selectFrom('playback_sessions')
          .select('origin')
          .where('id', '=', session.sessionId)
          .executeTakeFirstOrThrow()
      ).origin,
    ).toBe('recommended');
    expect(session.manifests.dash).toMatch(
      /^http:\/\/localhost:4000\/v1\/stream\/.+\/manifest\.mpd$/,
    );

    const mpd = await stream(session.manifests.dash).expect(200);
    expect(mpd.headers['content-type']).toContain('application/dash+xml');
    expect(mpd.text).toContain('<MPD');
    const hls = await stream(session.manifests.hls).buffer(true).expect(200);
    expect(hls.text).toContain('#EXT-X-STREAM-INF');
    // Segmentos são relativos ao manifesto: herdam o token do caminho.
    const base = session.manifests.dash.replace(/manifest\.mpd$/, '');
    const segment = await stream(`${base}seg-0-00001.m4s`).expect(200);
    expect(segment.headers['cache-control']).toContain('immutable');
    await stream(`${base}init-1.m4s`).expect(200);
    await stream(`${base}poster.jpg`).expect(200);

    // Token adulterado, outro vídeo ou nome de arquivo fora do pacote: negado.
    const tampered = session.manifests.dash.replace(
      /\.([A-Za-z0-9_-]{43})\//,
      '.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/',
    );
    expect((await stream(tampered)).status).toBe(403);
    await stream(`${base}..%2F..%2Fmasters`).expect(404);

    // Batimento grava o progresso e renova o token; a próxima sessão retoma de onde parou.
    const beat = await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/heartbeat`)
      .set(carla)
      .send({ positionSeconds: 3 })
      .expect(200);
    expect(new Date(beat.body.expiresAt).getTime()).toBeGreaterThanOrEqual(
      new Date(session.expiresAt).getTime(),
    );
    await stream(session.manifests.dash.replace(session.token, beat.body.token)).expect(200);
    await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/stop`)
      .set(carla)
      .send({ positionSeconds: 4 })
      .expect(204);
    const progress = await ctx.db
      .selectFrom('playback_progress')
      .selectAll()
      .executeTakeFirstOrThrow();
    expect(Number(progress.position_seconds)).toBe(4);
    expect(progress.completed).toBe(false);
    // Sessão encerrada não serve mais segmentos nem aceita batimento.
    await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/heartbeat`)
      .set(carla)
      .send({ positionSeconds: 5 })
      .expect(410);

    const detail = await ctx.http.get(`/v1/titles/${title}`).set(carla).expect(200);
    expect(detail.body.playback.resume).toMatchObject({ positionSeconds: 4, completed: false });
  }, 60_000);

  it('vídeo substituído continua servindo quem já assistia e sai depois', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');
    const bia = await admin('bia.admin@exemplo.org');
    const oldAsset = await uploadClip(ana, { titleId: title });
    await approvedLicense(title, ana, bia);
    const carla = await viewer('carla@exemplo.org');
    const watching = (
      await ctx.http.post('/v1/playback/sessions').set(carla).send({ titleId: title }).expect(200)
    ).body;
    const oldBase = watching.manifests.dash.replace(/manifest\.mpd$/, '');

    // Novo vídeo do mesmo título: o anterior é arquivado, mas os arquivos ficam.
    const newAsset = await uploadClip(ana, { titleId: title });
    const archived = await ctx.db
      .selectFrom('media_assets')
      .selectAll()
      .where('id', '=', oldAsset)
      .executeTakeFirstOrThrow();
    expect(archived).toMatchObject({ status: 'archived', files_removed_at: null });
    expect(archived.archived_at).not.toBeNull();
    await stream(`${oldBase}seg-0-00001.m4s`).expect(200);

    // Com a sessão ativa, a manutenção não apaga; quem começa agora recebe o vídeo novo.
    expect(await processor.removeArchivedFiles()).toBe(0);
    await stream(`${oldBase}seg-0-00002.m4s`).expect(200);
    const dora = await viewer('dora@exemplo.org');
    const fresh = (
      await ctx.http.post('/v1/playback/sessions').set(dora).send({ titleId: title }).expect(200)
    ).body;
    expect(fresh.manifests.dash).toContain(`/${newAsset}/manifest.mpd`);

    // Terminada a sessão, os arquivos do vídeo antigo saem; os do novo ficam.
    await ctx.http.post(`/v1/playback/sessions/${watching.sessionId}/stop`).set(carla).send({});
    expect(await processor.removeArchivedFiles()).toBe(1);
    expect(await storage.list(`packages/${oldAsset}/`)).toEqual([]);
    expect(await storage.list(archived.master_key.replace(/[^/]+$/, ''))).toEqual([]);
    expect(await storage.list(`packages/${newAsset}/`)).not.toEqual([]);
    expect(await processor.removeArchivedFiles()).toBe(0);

    // Sessão esquecida aberta não segura o armazenamento além do prazo: Dora segue no vídeo que
    // acaba de ser substituído.
    await uploadClip(ana, { titleId: title });
    expect(await processor.removeArchivedFiles()).toBe(0);
    await ctx.db
      .updateTable('media_assets')
      .set({ archived_at: sql<Date>`now() - interval '25 hours'` })
      .where('id', '=', newAsset)
      .execute();
    expect(await processor.removeArchivedFiles()).toBe(1);
  }, 120_000);

  it('perfil infantil não reproduz título acima do limite', async () => {
    await sync.importFromTmdb('movie/1999990002'); // classificação 18
    const title = await titleId('movie/1999990002');
    const ana = await admin('ana.admin@exemplo.org');
    const bia = await admin('bia.admin@exemplo.org');
    await uploadClip(ana, { titleId: title });
    await approvedLicense(title, ana, bia);

    const kid = await viewer('familia@exemplo.org', true);
    await ctx.http.post('/v1/playback/sessions').set(kid).send({ titleId: title }).expect(404);
    const adult = await viewer('familia@exemplo.org');
    await ctx.http.post('/v1/playback/sessions').set(adult).send({ titleId: title }).expect(200);
  }, 60_000);

  it('limite de telas por conta e revogação cortam a reprodução', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');
    const bia = await admin('bia.admin@exemplo.org');
    await uploadClip(ana, { titleId: title });
    const licenseId = await approvedLicense(title, ana, bia);
    await ctx.http
      .put('/v1/admin/settings/playback.max_concurrent_streams')
      .set(ana)
      .send({ value: 1 })
      .expect(200);

    const tv = await viewer('casa@exemplo.org');
    const phone = await viewer('casa@exemplo.org');
    const first = (
      await ctx.http.post('/v1/playback/sessions').set(tv).send({ titleId: title }).expect(200)
    ).body;
    const limit = await ctx.http
      .post('/v1/playback/sessions')
      .set(phone)
      .send({ titleId: title })
      .expect(409);
    expect(limit.body.code).toBe('STREAM_LIMIT_REACHED');
    // O mesmo aparelho pode trocar de vídeo: a sessão anterior é substituída.
    const again = (
      await ctx.http.post('/v1/playback/sessions').set(tv).send({ titleId: title }).expect(200)
    ).body;
    await ctx.http
      .post(`/v1/playback/sessions/${first.sessionId}/heartbeat`)
      .set(tv)
      .send({ positionSeconds: 1 })
      .expect(410);

    await ctx.http
      .post(`/v1/admin/licenses/${licenseId}/revoke`)
      .set(bia)
      .send({ reason: 'Teste de revogação.' })
      .expect(200);
    const revoked = await ctx.http
      .post(`/v1/playback/sessions/${again.sessionId}/heartbeat`)
      .set(tv)
      .send({ positionSeconds: 2 })
      .expect(410);
    expect(revoked.body.code).toBe('PLAYBACK_REVOKED');
    // A sessão ainda não tinha pedido segmentos: a entrega é negada na hora.
    expect((await stream(again.manifests.dash)).status).toBe(403);
    const ended = await ctx.db
      .selectFrom('playback_sessions')
      .select('end_reason')
      .where('id', '=', again.sessionId)
      .executeTakeFirstOrThrow();
    expect(ended.end_reason).toBe('license_revoked');
    await ctx.http.post('/v1/playback/sessions').set(phone).send({ titleId: title }).expect(403);
  }, 60_000);

  it('séries: vídeo por episódio, legenda SRT convertida e disponibilidade na temporada', async () => {
    await sync.importFromTmdb('tv/1999990003');
    const title = await titleId('tv/1999990003');
    const ana = await admin('ana.admin@exemplo.org');
    const bia = await admin('bia.admin@exemplo.org');

    const noEpisode = await ctx.http
      .post('/v1/admin/media/uploads')
      .set(ana)
      .send({ titleId: title, fileName: 'x.mp4', sizeBytes: 10 })
      .expect(400);
    expect(noEpisode.body.code).toBe('EPISODE_REQUIRED');
    const missing = await ctx.http
      .post('/v1/admin/media/uploads')
      .set(ana)
      .send({ titleId: title, seasonNumber: 9, episodeNumber: 1, fileName: 'x.mp4', sizeBytes: 10 })
      .expect(400);
    expect(missing.body.code).toBe('EPISODE_NOT_FOUND');

    const assetId = await uploadClip(ana, { titleId: title, seasonNumber: 1, episodeNumber: 2 });
    const srt = '1\n00:00:01,000 --> 00:00:03,000\nOlá, vale!\n';
    const withSub = await ctx.http
      .post(`/v1/admin/media/${assetId}/text-tracks?language=pt-BR&label=Português`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(Buffer.from(srt))
      .expect(201);
    expect(withSub.body.textTracks).toEqual([
      expect.objectContaining({ language: 'pt-BR', label: 'Português' }),
    ]);
    await approvedLicense(title, ana, bia);

    // Reimportar a série não apaga o vínculo do vídeo com o episódio.
    await sync.importFromTmdb('tv/1999990003');

    const dani = await viewer('dani@exemplo.org');
    const season = await ctx.http.get(`/v1/titles/${title}/seasons/1`).set(dani).expect(200);
    expect(
      season.body.episodes.map((e: { number: number; playable: boolean }) => [
        e.number,
        e.playable,
      ]),
    ).toEqual([
      [1, false],
      [2, true],
    ]);
    const needsEpisode = await ctx.http
      .post('/v1/playback/sessions')
      .set(dani)
      .send({ titleId: title })
      .expect(400);
    expect(needsEpisode.body.code).toBe('EPISODE_REQUIRED');
    await ctx.http
      .post('/v1/playback/sessions')
      .set(dani)
      .send({ titleId: title, seasonNumber: 1, episodeNumber: 1 })
      .expect(404);

    const session = (
      await ctx.http
        .post('/v1/playback/sessions')
        .set(dani)
        .send({ titleId: title, seasonNumber: 1, episodeNumber: 2 })
        .expect(200)
    ).body;
    expect(session.title).toMatchObject({
      seasonNumber: 1,
      episodeNumber: 2,
      episodeName: 'Episódio 2',
    });
    expect(session.textTracks).toHaveLength(1);
    const vtt = await stream(session.textTracks[0].url).expect(200);
    expect(vtt.text).toBe('WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nOlá, vale!\n');
  }, 60_000);

  it('importa o vídeo de um item do Internet Archive ligado ao título', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');

    const notLinked = await ctx.http
      .post('/v1/admin/media/archive-imports')
      .set(ana)
      .send({ titleId: title, identifier: 'item-qualquer' })
      .expect(400);
    expect(notLinked.body.code).toBe('ARCHIVE_ITEM_NOT_LINKED');

    await ctx.db
      .insertInto('title_external_ids')
      .values({
        source: 'internet_archive',
        external_id: 'aventura_jardim_1950',
        title_id: title,
        metadata: JSON.stringify({
          licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
        }),
      })
      .execute();
    const requested: string[] = [];
    mediaFetchStub.handler = async (input) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith('/metadata/aventura_jardim_1950')) {
        return Response.json({
          files: [
            { name: 'aventura.ogv', format: 'Ogg Video', size: '999' },
            {
              name: 'aventura.mp4',
              format: 'h.264',
              size: String(statSync(inject('clipPath')).size),
            },
          ],
        });
      }
      if (url.endsWith('/download/aventura_jardim_1950/aventura.mp4')) return new Response(clip);
      return new Response(null, { status: 404 });
    };

    const created = await ctx.http
      .post('/v1/admin/media/archive-imports')
      .set(ana)
      .send({ titleId: title, identifier: 'aventura_jardim_1950' })
      .expect(201);
    expect(created.body).toMatchObject({ status: 'uploading', source: 'internet_archive' });
    await processor.importArchive(created.body.id, job);
    const queued = (await ctx.http.get(`/v1/admin/media/${created.body.id}`).set(ana).expect(200))
      .body;
    expect(queued).toMatchObject({
      status: 'queued',
      originalFilename: 'aventura.mp4',
      sizeBytes: clip.length,
    });
    expect(requested).toEqual([
      'https://archive.org/metadata/aventura_jardim_1950',
      'https://archive.org/download/aventura_jardim_1950/aventura.mp4',
    ]);
    await processor.process(created.body.id, job);
    const ready = (await ctx.http.get(`/v1/admin/media/${created.body.id}`).set(ana).expect(200))
      .body;
    expect(ready.status).toBe('ready');
  }, 60_000);

  it('importação repetida do acervo não devolve para a fila um vídeo já convertido', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');
    await ctx.db
      .insertInto('title_external_ids')
      .values({
        source: 'internet_archive',
        external_id: 'aventura_jardim_1950',
        title_id: title,
        metadata: JSON.stringify({
          licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
        }),
      })
      .execute();
    // O primeiro download fica preso até ser liberado; o segundo responde na hora.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let downloads = 0;
    mediaFetchStub.handler = async (input) => {
      const url = String(input);
      if (url.endsWith('/metadata/aventura_jardim_1950')) {
        return Response.json({
          files: [{ name: 'aventura.mp4', format: 'h.264', size: String(clip.length) }],
        });
      }
      if (url.endsWith('/download/aventura_jardim_1950/aventura.mp4')) {
        if (++downloads === 1) await held;
        return new Response(clip);
      }
      return new Response(null, { status: 404 });
    };
    const created = await ctx.http
      .post('/v1/admin/media/archive-imports')
      .set(ana)
      .send({ titleId: title, identifier: 'aventura_jardim_1950' })
      .expect(201);
    const assetId = created.body.id as string;

    // Aluguel vencido: a mesma tarefa roda de novo enquanto a primeira execução segue baixando.
    const first = processor.importArchive(assetId, job);
    await vi.waitFor(() => expect(downloads).toBe(1));
    await processor.importArchive(assetId, job);
    await processor.process(assetId, job);
    const get = async () =>
      (await ctx.http.get(`/v1/admin/media/${assetId}`).set(ana).expect(200)).body;
    expect((await get()).status).toBe('ready');

    release();
    await first;
    expect((await get()).status).toBe('ready');
  }, 60_000);

  it('arquivo que não é vídeo falha sem novas tentativas', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    const ana = await admin('ana.admin@exemplo.org');
    const junk = Buffer.from('isto não é um vídeo');
    const { asset } = (
      await ctx.http
        .post('/v1/admin/media/uploads')
        .set(ana)
        .send({ titleId: title, fileName: 'falso.mp4', sizeBytes: junk.length })
        .expect(201)
    ).body;
    await ctx.http
      .put(`/v1/admin/media/${asset.id}/parts/1`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(junk)
      .expect(200);
    await ctx.http.post(`/v1/admin/media/${asset.id}/complete`).set(ana).expect(200);
    await expect(processor.process(asset.id, job)).rejects.toThrow();
    const failed = (await ctx.http.get(`/v1/admin/media/${asset.id}`).set(ana).expect(200)).body;
    expect(failed.status).toBe('failed');
    expect(failed.error).toBeTruthy();

    await ctx.http.delete(`/v1/admin/media/${asset.id}`).set(ana).expect(204);
    await ctx.http.get(`/v1/admin/media/${asset.id}`).set(ana).expect(404);
  }, 60_000);

  it('quem não gerencia mídia nem licenças não envia nem aprova', async () => {
    await sync.importFromTmdb('movie/1999990001');
    const title = await titleId('movie/1999990001');
    await registerVerified(ctx, 'suporte@exemplo.org');
    await grantRole(ctx, 'suporte@exemplo.org', 'support');
    const support = bearer((await loginBearer(ctx, 'suporte@exemplo.org')).accessToken);
    await ctx.http.get('/v1/admin/licenses').set(support).expect(200);
    await ctx.http
      .post('/v1/admin/media/uploads')
      .set(support)
      .send({ titleId: title, fileName: 'x.mp4', sizeBytes: 10 })
      .expect(403);
    await ctx.http
      .post('/v1/admin/licenses')
      .set(support)
      .send({
        titleId: title,
        kind: 'public_domain',
        licensor: 'X',
        territories: ['BR'],
        validFrom: '2020-01-01',
        allowsStreaming: true,
      })
      .expect(403);
  });
});
