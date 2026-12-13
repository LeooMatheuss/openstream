import { spawn, type ChildProcess } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  bearer,
  createTestContext,
  grantRole,
  loginBearer,
  registerVerified,
  resetState,
  type TestContext,
} from '../../test/helpers.js';
import { LiveSync } from './application/live-sync.service.js';
import { MediaMtx } from './application/mediamtx.client.js';
import { mtxPath } from './domain/channel-rules.js';

/*
 * Canais ao vivo de ponta a ponta contra um MediaMTX real (Testcontainers): cadastro, licença com
 * quatro olhos, chave de envio, gancho de autorização, sinal enviado pelo FFmpeg (RTMP), saúde,
 * guia XMLTV, reprodução pela API (HLS repassado) e suspensão que corta o player.
 */
let ctx: TestContext;
let sync: LiveSync;
let mtx: MediaMtx;
const encoders: ChildProcess[] = [];
const API = 'http://localhost:4000';
const hookSecret = 'segredo-do-mediamtx-de-teste-123456';

beforeAll(async () => {
  ctx = await createTestContext();
  // O MediaMTX chama o gancho de autorização nesta porta (global-setup).
  await ctx.app.listen(inject('hookPort'), '0.0.0.0');
  sync = ctx.app.get(LiveSync);
  mtx = ctx.app.get(MediaMtx);
}, 60_000);
beforeEach(() => resetState(ctx));
afterAll(async () => {
  for (const e of encoders) e.kill('SIGKILL');
  await ctx.close();
});

async function admin(email: string) {
  await registerVerified(ctx, email);
  await grantRole(ctx, email, 'admin');
  return bearer((await loginBearer(ctx, email)).accessToken);
}

async function viewer(email: string, kids = false) {
  await registerVerified(ctx, email);
  const auth = bearer((await loginBearer(ctx, email)).accessToken);
  let profileId = (
    (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body as { id: string }[]
  )[0]!.id;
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
  return auth;
}

const channelInput = {
  name: 'TV Educativa de Teste',
  description: 'Canal fictício dos testes.',
  category: 'education',
  country: 'BR',
  language: 'pt-BR',
  maturityRatingId: 'BR-L',
  sourceKind: 'push',
};

async function createChannel(auth: Record<string, string>, input: Record<string, unknown> = {}) {
  const res = await ctx.http
    .post('/v1/admin/live/channels')
    .set(auth)
    .send({ ...channelInput, ...input })
    .expect(201);
  return res.body as { id: string; status: string; ingest: { rtmp: string } | null };
}

async function approveChannelLicense(
  channelId: string,
  creator: Record<string, string>,
  reviewer: Record<string, string>,
) {
  const created = await ctx.http
    .post('/v1/admin/licenses')
    .set(creator)
    .send({
      channelId,
      kind: 'own_production',
      licensor: 'Emissora parceira de teste',
      territories: ['BR'],
      validFrom: '2020-01-01',
      allowsStreaming: true,
      sourceUrl: 'https://exemplo.org/autorizacao',
    })
    .expect(201);
  expect(created.body.channel).toMatchObject({ id: channelId });
  expect(created.body.title).toBeNull();
  await ctx.http.post(`/v1/admin/licenses/${created.body.id}/submit`).set(creator).expect(200);
  await ctx.http
    .post(`/v1/admin/licenses/${created.body.id}/review`)
    .set(reviewer)
    .send({ decision: 'approve' })
    .expect(200);
  return created.body.id as string;
}

/** Sinal de teste (barras + tom) enviado por RTMP, como faria o encoder do parceiro. */
function startEncoder(rtmpUrl: string) {
  const ffmpeg = spawn('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-re',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-g',
    '48',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-t',
    '120',
    '-f',
    'flv',
    rtmpUrl,
  ]);
  encoders.push(ffmpeg);
  return ffmpeg;
}

async function hook(body: Record<string, unknown>, secret = hookSecret) {
  return ctx.http
    .post(`/v1/internal/mediamtx/auth?secret=${encodeURIComponent(secret)}`)
    .send(body);
}

function guideXml(xmltvId: string) {
  const fmt = (d: Date) => d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
  const now = Date.now();
  const hour = 3_600_000;
  const at = (h: number) => new Date(Math.floor(now / hour) * hour + h * hour);
  return `<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <channel id="${xmltvId}"><display-name>TV Educativa</display-name></channel>
  <programme start="${fmt(at(0))}" stop="${fmt(at(1))}" channel="${xmltvId}"><title lang="pt">Aula ao vivo</title><desc>Matemática.</desc></programme>
  <programme start="${fmt(at(1))}" stop="${fmt(at(2))}" channel="${xmltvId}"><title lang="pt">Documentário da tarde</title></programme>
  <programme start="${fmt(at(1))}" stop="${fmt(at(3))}" channel="outro"><title>Outro canal</title></programme>
</tv>`;
}

describe('canais ao vivo', () => {
  it('do cadastro à reprodução: licença, chave, sinal, saúde, guia, HLS e suspensão', async () => {
    const ana = await admin('ana@exemplo.org');
    const bia = await admin('bia@exemplo.org');
    const pessoa = await viewer('pessoa@exemplo.org');

    const channel = await createChannel(ana, { epgChannelId: 'educativa.br' });
    expect(channel.status).toBe('draft');
    expect(channel.ingest?.rtmp).toContain(mtxPath(channel.id));

    // Sem chave e sem licença, não publica.
    const noKey = await ctx.http
      .post(`/v1/admin/live/channels/${channel.id}/publish`)
      .set(ana)
      .expect(409);
    expect(noKey.body.code).toBe('CHANNEL_SOURCE_INCOMPLETE');
    const key = (
      await ctx.http.post(`/v1/admin/live/channels/${channel.id}/stream-key`).set(ana).expect(200)
    ).body as {
      streamKey: string;
      rtmpUrl: string;
    };
    expect(key.streamKey).toHaveLength(43);
    const noLicense = await ctx.http
      .post(`/v1/admin/live/channels/${channel.id}/publish`)
      .set(ana)
      .expect(409);
    expect(noLicense.body.code).toBe('CHANNEL_NOT_LICENSED');
    expect((await ctx.http.get('/v1/live/channels').set(pessoa).expect(200)).body).toEqual([]);

    await approveChannelLicense(channel.id, ana, bia);
    const published = await ctx.http
      .post(`/v1/admin/live/channels/${channel.id}/publish`)
      .set(ana)
      .expect(200);
    expect(published.body).toMatchObject({
      status: 'published',
      licensed: true,
      hasStreamKey: true,
    });

    // Gancho: segredo, chave do canal e credencial interna.
    const path = mtxPath(channel.id);
    expect(
      (await hook({ action: 'publish', path, password: key.streamKey }, 'errado')).status,
    ).toBe(401);
    expect((await hook({ action: 'publish', path, password: 'chave-errada' })).status).toBe(401);
    expect((await hook({ action: 'publish', path, password: key.streamKey })).status).toBe(200);
    expect((await hook({ action: 'read', path, user: 'any', password: '' })).status).toBe(401);
    expect(
      (await hook({ action: 'playback', path, user: 'openstream', password: 'x' })).status,
    ).toBe(401);

    // O worker cria o caminho; o encoder envia o sinal; a saúde fica "no ar".
    await sync.tick();
    expect((await mtx.listPathConfigs()).get(path)).toMatchObject({ source: 'publisher' });
    startEncoder(key.rtmpUrl);
    await expect
      .poll(
        async () => {
          await sync.tick();
          return (await ctx.http.get(`/v1/admin/live/channels/${channel.id}`).set(ana)).body.health;
        },
        { timeout: 30_000, interval: 2_000 },
      )
      .toBe('online');
    const detailAdmin = (
      await ctx.http.get(`/v1/admin/live/channels/${channel.id}`).set(ana).expect(200)
    ).body;
    expect(detailAdmin).toMatchObject({ videoCodec: 'H264', width: 640, height: 360 });
    expect(detailAdmin.recentChecks.length).toBeGreaterThan(0);

    // Guia por arquivo: só os programas do canal configurado, sem sobreposição.
    const imported = await ctx.http
      .put(`/v1/admin/live/channels/${channel.id}/guide`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(Buffer.from(guideXml('educativa.br')))
      .expect(200);
    expect(imported.body.imported).toBe(2);

    // App: lista, favorito, detalhe com "agora" e grade.
    const list = (await ctx.http.get('/v1/live/channels').set(pessoa).expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: channel.id,
      health: 'online',
      favorite: false,
      now: { title: 'Aula ao vivo' },
    });
    await ctx.http.put(`/v1/me/favorite-channels/${channel.id}`).set(pessoa).expect(204);
    const detail = (await ctx.http.get(`/v1/live/channels/${channel.id}`).set(pessoa).expect(200))
      .body;
    expect(detail).toMatchObject({
      favorite: true,
      next: { title: 'Documentário da tarde' },
      license: { kind: 'own_production' },
    });
    const guide = (await ctx.http.get('/v1/live/guide?hours=3').set(pessoa).expect(200)).body;
    expect(guide.channels[0].programs.map((p: { title: string }) => p.title)).toEqual([
      'Aula ao vivo',
      'Documentário da tarde',
    ]);
    expect(
      (await ctx.http.get('/v1/catalog/home').set(pessoa).expect(200)).body.liveNow[0].id,
    ).toBe(channel.id);

    // Reprodução: o HLS do MediaMTX chega pela API, com o token no caminho.
    const session = (
      await ctx.http
        .post('/v1/playback/sessions/live')
        .set(pessoa)
        .send({ channelId: channel.id })
        .expect(200)
    ).body as { sessionId: string; token: string; manifests: { hls: string } };
    const manifest = session.manifests.hls.replace(API, '');
    const index = await ctx.http.get(manifest).expect(200);
    expect(index.text).toContain('#EXTM3U');
    expect(index.text).not.toContain('session=');
    const variant = index.text.split('\n').find((l) => l.endsWith('.m3u8'))!;
    const base = manifest.replace(/index\.m3u8$/, '');
    const media = await ctx.http.get(base + variant).expect(200);
    const segment = media.text.split('\n').find((l) => l && !l.startsWith('#'))!;
    const piece = await ctx.http
      .get(base + segment.split('?')[0])
      .buffer(true)
      .expect(200);
    expect(piece.headers['content-type']).toContain('mp4');
    expect(piece.body.length).toBeGreaterThan(1000);
    await ctx.http.get(base.replace(session.token, 'token-invalido') + variant).expect(403);

    const beat = await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/heartbeat`)
      .set(pessoa)
      .send({ positionSeconds: 0 })
      .expect(200);
    expect(beat.body.token).toBeTruthy();

    // Suspensão: sai do app, encerra a reprodução e o worker remove o caminho.
    await ctx.http
      .post(`/v1/admin/live/channels/${channel.id}/suspend`)
      .set(bia)
      .send({ reason: 'Teste.' })
      .expect(200);
    const stopped = await ctx.http
      .post(`/v1/playback/sessions/${session.sessionId}/heartbeat`)
      .set(pessoa)
      .send({ positionSeconds: 0 })
      .expect(410);
    expect(stopped.body.code).toBe('PLAYBACK_ENDED');
    expect((await ctx.http.get('/v1/live/channels').set(pessoa).expect(200)).body).toEqual([]);
    await sync.tick();
    expect((await mtx.listPathConfigs()).has(path)).toBe(false);
    expect((await hook({ action: 'publish', path, password: key.streamKey })).status).toBe(401);

    const actions = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('entity_id', '=', channel.id)
      .execute();
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'live.channel_created',
        'live.stream_key_rotated',
        'live.channel_published',
        'live.guide_imported',
        'live.channel_suspended',
      ]),
    );
  }, 90_000);

  it('troca de chave invalida a anterior; perfil infantil respeita a classificação', async () => {
    const ana = await admin('ana@exemplo.org');
    const bia = await admin('bia@exemplo.org');
    const channel = await createChannel(ana, { maturityRatingId: 'BR-16', name: 'Canal Noturno' });
    const first = (
      await ctx.http.post(`/v1/admin/live/channels/${channel.id}/stream-key`).set(ana).expect(200)
    ).body.streamKey;
    const second = (
      await ctx.http.post(`/v1/admin/live/channels/${channel.id}/stream-key`).set(ana).expect(200)
    ).body.streamKey;
    const path = mtxPath(channel.id);
    expect((await hook({ action: 'publish', path, password: first })).status).toBe(401);
    expect((await hook({ action: 'publish', path, password: second })).status).toBe(200);

    await approveChannelLicense(channel.id, ana, bia);
    await ctx.http.post(`/v1/admin/live/channels/${channel.id}/publish`).set(ana).expect(200);
    const adult = await viewer('adulto@exemplo.org');
    const kid = await viewer('familia@exemplo.org', true);
    expect((await ctx.http.get('/v1/live/channels').set(adult).expect(200)).body).toHaveLength(1);
    expect((await ctx.http.get('/v1/live/channels').set(kid).expect(200)).body).toEqual([]);
    await ctx.http.get(`/v1/live/channels/${channel.id}`).set(kid).expect(404);
    await ctx.http
      .post('/v1/playback/sessions/live')
      .set(kid)
      .send({ channelId: channel.id })
      .expect(404);
  });

  it('recusa endereços internos (SSRF), licença sem objeto e exclusão de canal com licença', async () => {
    const ana = await admin('ana@exemplo.org');
    for (const sourceUrl of [
      'https://127.0.0.1/live.m3u8',
      'https://169.254.169.254/x.m3u8',
      'https://[::1]/a.m3u8',
    ]) {
      const res = await ctx.http
        .post('/v1/admin/live/channels')
        .set(ana)
        .send({ ...channelInput, sourceKind: 'pull', sourceUrl })
        .expect(400);
      expect(res.body.code).toBe('URL_NOT_ALLOWED');
    }
    const pullHttp = await ctx.http
      .post('/v1/admin/live/channels')
      .set(ana)
      .send({ ...channelInput, sourceKind: 'pull', sourceUrl: 'http://exemplo.org/live.m3u8' })
      .expect(400);
    expect(pullHttp.body.code).toBe('CHANNEL_SOURCE_URL_REQUIRED');
    const epg = await ctx.http
      .post('/v1/admin/live/channels')
      .set(ana)
      .send({ ...channelInput, epgUrl: 'http://10.0.0.5/guia.xml' })
      .expect(400);
    expect(epg.body.code).toBe('URL_NOT_ALLOWED');

    const channel = await createChannel(ana);
    const both = await ctx.http
      .post('/v1/admin/licenses')
      .set(ana)
      .send({
        kind: 'own_production',
        licensor: 'X',
        territories: ['BR'],
        validFrom: '2020-01-01',
        allowsStreaming: true,
      })
      .expect(400);
    expect(both.body.code).toBe('LICENSE_SUBJECT_REQUIRED');

    const badGuide = await ctx.http
      .put(`/v1/admin/live/channels/${channel.id}/guide`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(Buffer.from('<!DOCTYPE tv [<!ENTITY x SYSTEM "file:///etc/passwd">]><tv>&x;</tv>'))
      .expect(400);
    expect(badGuide.body.code).toBe('GUIDE_INVALID');
    const gz = await ctx.http
      .put(`/v1/admin/live/channels/${channel.id}/guide`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(
        gzipSync(
          Buffer.from(guideXml('qualquer').replace(/<programme[^\n]*channel="outro"[^\n]*\n/, '')),
        ),
      )
      .expect(200);
    // Arquivo com um canal só: vale para este canal mesmo sem identificador configurado.
    expect(gz.body.imported).toBe(2);

    const svg = await ctx.http
      .put(`/v1/admin/live/channels/${channel.id}/logo`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))
      .expect(400);
    expect(svg.body.code).toBe('LOGO_TYPE_NOT_ALLOWED');

    await ctx.http
      .post('/v1/admin/licenses')
      .set(ana)
      .send({
        channelId: channel.id,
        kind: 'own_production',
        licensor: 'X',
        territories: ['BR'],
        validFrom: '2020-01-01',
        allowsStreaming: true,
      })
      .expect(201);
    const remove = await ctx.http
      .delete(`/v1/admin/live/channels/${channel.id}`)
      .set(ana)
      .expect(409);
    expect(remove.body.code).toBe('CHANNEL_HAS_LICENSES');
  });

  it('só quem administra mexe nos canais', async () => {
    const pessoa = await viewer('pessoa@exemplo.org');
    await ctx.http.get('/v1/admin/live/channels').set(pessoa).expect(403);
    await ctx.http.post('/v1/admin/live/channels').set(pessoa).send(channelInput).expect(403);
  });
});
