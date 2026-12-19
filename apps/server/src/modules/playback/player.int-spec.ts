import { readFileSync } from 'node:fs';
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
import { ObjectStorage } from '../../platform/storage/object-storage.js';
import { CatalogSyncService } from '../catalog/application/catalog-sync.service.js';
import { MediaProcessor } from '../media/application/media-processor.js';

/*
 * Player avançado (Fase 14, ADR 0039) contra PostgreSQL, S3 e FFmpeg reais: várias faixas de áudio no
 * pacote, idioma corrigido no painel, preferências do perfil, marcações, próximo episódio e
 * reprocessamento. A série é a fictícia "Crônicas do Vale" (tv/1999990003, 2 episódios na T1).
 */
let ctx: TestContext;
let sync: CatalogSyncService;
let processor: MediaProcessor;
let storage: ObjectStorage;
const clip = readFileSync(inject('clipPath'));
const dualAudio = readFileSync(inject('dualAudioClipPath'));
const job = { id: '00000000-0000-7000-8000-000000000000', attempts: 1, max_attempts: 3 } as never;

beforeAll(async () => {
  ctx = await createTestContext();
  sync = ctx.app.get(CatalogSyncService);
  processor = ctx.app.get(MediaProcessor);
  storage = ctx.app.get(ObjectStorage);
}, 60_000);
beforeEach(() => resetState(ctx));
afterAll(() => ctx.close());

async function admin(email: string) {
  await registerVerified(ctx, email);
  await grantRole(ctx, email, 'admin');
  return bearer((await loginBearer(ctx, email)).accessToken);
}

async function viewer(email: string) {
  await registerVerified(ctx, email);
  const auth = bearer((await loginBearer(ctx, email)).accessToken);
  const profile = (await ctx.http.get('/v1/me/profiles').set(auth).expect(200)).body[0];
  await ctx.http.post(`/v1/me/profiles/${profile.id}/select`).set(auth).send({}).expect(200);
  return { auth, profileId: profile.id as string };
}

async function series() {
  await sync.importFromTmdb('tv/1999990003');
  const ana = await admin('ana.admin@exemplo.org');
  const bia = await admin('bia.admin@exemplo.org');
  const title = (
    await ctx.db
      .selectFrom('title_external_ids')
      .select('title_id')
      .where('external_id', '=', 'tv/1999990003')
      .executeTakeFirstOrThrow()
  ).title_id;
  const license = await ctx.http
    .post('/v1/admin/licenses')
    .set(ana)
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
  await ctx.http.post(`/v1/admin/licenses/${license.body.id}/submit`).set(ana).expect(200);
  await ctx.http
    .post(`/v1/admin/licenses/${license.body.id}/review`)
    .set(bia)
    .send({ decision: 'approve' })
    .expect(200);
  return { title, ana };
}

async function upload(auth: Record<string, string>, target: object, data = clip) {
  const started = await ctx.http
    .post('/v1/admin/media/uploads')
    .set(auth)
    .send({ ...target, fileName: 'clipe.mp4', sizeBytes: data.length })
    .expect(201);
  const { asset, partSize } = started.body as { asset: { id: string }; partSize: number };
  for (let part = 1; (part - 1) * partSize < data.length; part++) {
    await ctx.http
      .put(`/v1/admin/media/${asset.id}/parts/${part}`)
      .set(auth)
      .set('content-type', 'application/octet-stream')
      .send(data.subarray((part - 1) * partSize, part * partSize))
      .expect(200);
  }
  await ctx.http.post(`/v1/admin/media/${asset.id}/complete`).set(auth).expect(200);
  await processor.process(asset.id, job);
  return asset.id;
}

const stream = (url: string) => ctx.http.get(new URL(url).pathname);
const episode = (title: string, n: number) => ({
  titleId: title,
  seasonNumber: 1,
  episodeNumber: n,
});

describe('faixas de áudio', () => {
  it('empacota todas as faixas com idioma; o painel corrige e os manifestos acompanham', async () => {
    const { title, ana } = await series();
    const assetId = await upload(ana, episode(title, 1), dualAudio);
    const asset = (await ctx.http.get(`/v1/admin/media/${assetId}`).set(ana).expect(200)).body;
    expect(asset.audioTracks).toEqual([
      { position: 0, language: 'und', label: null, channels: 1, isDefault: true },
      { position: 1, language: 'ja', label: 'Original', channels: 1, isDefault: false },
    ]);

    const { auth } = await viewer('dani@exemplo.org');
    const session = (
      await ctx.http.post('/v1/playback/sessions').set(auth).send(episode(title, 1)).expect(200)
    ).body;
    expect(session.audioTracks).toEqual([
      { language: 'und', label: null, isDefault: true },
      { language: 'ja', label: 'Original', isDefault: false },
    ]);
    let mpd = (await stream(session.manifests.dash).expect(200)).text;
    expect(mpd.match(/contentType="audio"/g)).toHaveLength(2);
    expect(mpd).toContain('lang="ja"');
    expect(mpd).toContain('<Label>Original</Label>');
    let m3u8 = (await stream(session.manifests.hls).expect(200)).text;
    expect(m3u8).toContain('LANGUAGE="ja"');
    expect(m3u8.match(/TYPE=AUDIO/g)).toHaveLength(2);
    // Cada faixa tem os próprios segmentos.
    const audioPlaylists = [...m3u8.matchAll(/URI="(media_\d+\.m3u8)"/g)].map((m) => m[1]);
    expect(audioPlaylists).toHaveLength(2);

    // O painel informa o idioma da primeira faixa e troca a principal.
    const fixed = await ctx.http
      .put(`/v1/admin/media/${assetId}/audio-tracks`)
      .set(ana)
      .send({
        tracks: [
          { position: 0, language: 'pt', label: 'Dublado', isDefault: false },
          { position: 1, language: 'ja', label: 'Original', isDefault: true },
        ],
      })
      .expect(200);
    expect(fixed.body.audioTracks.map((t: { language: string }) => t.language)).toEqual([
      'pt',
      'ja',
    ]);
    const renewed = (
      await ctx.http.post('/v1/playback/sessions').set(auth).send(episode(title, 1)).expect(200)
    ).body;
    mpd = (await stream(renewed.manifests.dash).expect(200)).text;
    expect(mpd).toContain('lang="pt"');
    expect(mpd).toContain('<Label>Dublado</Label>');
    expect(mpd.match(/value="main"/g)).toHaveLength(1);
    m3u8 = (await stream(renewed.manifests.hls).expect(200)).text;
    expect(m3u8).toMatch(/NAME="Dublado",LANGUAGE="pt",DEFAULT=NO/);
    expect(m3u8).toMatch(/NAME="Original",LANGUAGE="ja",DEFAULT=YES/);

    const mismatch = await ctx.http
      .put(`/v1/admin/media/${assetId}/audio-tracks`)
      .set(ana)
      .send({ tracks: [{ position: 0, language: 'pt', isDefault: true }] })
      .expect(400);
    expect(mismatch.body.code).toBe('AUDIO_TRACKS_MISMATCH');
    const twoMain = await ctx.http
      .put(`/v1/admin/media/${assetId}/audio-tracks`)
      .set(ana)
      .send({
        tracks: [
          { position: 0, language: 'pt', isDefault: true },
          { position: 1, language: 'ja', isDefault: true },
        ],
      })
      .expect(400);
    expect(twoMain.body.code).toBe('AUDIO_DEFAULT_REQUIRED');
    await ctx.http
      .put(`/v1/admin/media/${assetId}/audio-tracks`)
      .set(ana)
      .send({ tracks: [{ position: 0, language: 'Português', isDefault: true }] })
      .expect(400);

    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('entity_id', '=', assetId)
      .where('action', '=', 'media.audio_tracks_updated')
      .execute();
    expect(audit).toHaveLength(1);
  }, 90_000);
});

describe('preferências, marcações e próximo episódio', () => {
  it('a sessão traz as preferências resolvidas, as marcações e o próximo episódio', async () => {
    const { title, ana } = await series();
    const first = await upload(ana, episode(title, 1));
    await upload(ana, episode(title, 2));

    const invalid = await ctx.http
      .put(`/v1/admin/media/${first}/markers`)
      .set(ana)
      .send({ markers: [{ kind: 'credits', startSeconds: 4, endSeconds: 9 }] })
      .expect(400);
    expect(invalid.body.code).toBe('MARKERS_INVALID');
    const marked = await ctx.http
      .put(`/v1/admin/media/${first}/markers`)
      .set(ana)
      .send({
        markers: [
          { kind: 'credits', startSeconds: 4.5, endSeconds: 6 },
          { kind: 'intro', startSeconds: 1, endSeconds: 3 },
        ],
      })
      .expect(200);
    expect(marked.body.markers).toEqual([
      { kind: 'intro', startSeconds: 1, endSeconds: 3 },
      { kind: 'credits', startSeconds: 4.5, endSeconds: 6 },
    ]);

    const { auth, profileId } = await viewer('dani@exemplo.org');
    // Padrão: idioma original do título e legenda automática no idioma do perfil.
    let session = (
      await ctx.http.post('/v1/playback/sessions').set(auth).send(episode(title, 1)).expect(200)
    ).body;
    expect(session.preferences).toEqual({
      audioLanguage: 'pt',
      subtitleMode: 'auto',
      subtitleLanguage: 'pt',
      autoplayNext: true,
    });
    expect(session.markers).toEqual(marked.body.markers);
    expect(session.nextEpisode).toEqual({
      seasonNumber: 1,
      episodeNumber: 2,
      name: 'Episódio 2',
    });

    const updated = await ctx.http
      .patch(`/v1/me/profiles/${profileId}`)
      .set(auth)
      .send({
        audioLanguage: 'ja',
        subtitleMode: 'always',
        subtitleLanguage: 'en',
        autoplayNext: false,
      })
      .expect(200);
    expect(updated.body.playback).toEqual({
      audioLanguage: 'ja',
      subtitleMode: 'always',
      subtitleLanguage: 'en',
      autoplayNext: false,
    });
    await ctx.http
      .patch(`/v1/me/profiles/${profileId}`)
      .set(auth)
      .send({ subtitleMode: 'sometimes' })
      .expect(400);

    session = (
      await ctx.http.post('/v1/playback/sessions').set(auth).send(episode(title, 2)).expect(200)
    ).body;
    expect(session.preferences).toEqual({
      audioLanguage: 'ja',
      subtitleMode: 'always',
      subtitleLanguage: 'en',
      autoplayNext: false,
    });
    // Último episódio com vídeo, sem marcações.
    expect(session.nextEpisode).toBeNull();
    expect(session.markers).toEqual([]);

    // As preferências entram na cópia dos dados do titular.
    const exported = (await ctx.http.get('/v1/me/data-export').set(auth).expect(200)).body;
    expect(exported.profiles[0]).toMatchObject({ audioLanguage: 'ja', autoplayNext: false });
  }, 90_000);
});

describe('reprocessamento', () => {
  it('gera versão nova com legendas e marcações; o original só sai quando ninguém usa', async () => {
    const { title, ana } = await series();
    const oldId = await upload(ana, episode(title, 1));
    await ctx.http
      .post(`/v1/admin/media/${oldId}/text-tracks?language=pt-BR&label=Português`)
      .set(ana)
      .set('content-type', 'application/octet-stream')
      .send(Buffer.from('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOi\n'))
      .expect(201);
    await ctx.http
      .put(`/v1/admin/media/${oldId}/markers`)
      .set(ana)
      .send({ markers: [{ kind: 'intro', startSeconds: 0, endSeconds: 2 }] })
      .expect(200);
    const { master_key: masterKey } = await ctx.db
      .selectFrom('media_assets')
      .select('master_key')
      .where('id', '=', oldId)
      .executeTakeFirstOrThrow();

    const created = await ctx.http.post(`/v1/admin/media/${oldId}/reprocess`).set(ana).expect(201);
    expect(created.body).toMatchObject({
      status: 'queued',
      textTracks: [expect.objectContaining({ language: 'pt-BR' })],
      markers: [{ kind: 'intro', startSeconds: 0, endSeconds: 2 }],
    });
    const busy = await ctx.http.post(`/v1/admin/media/${oldId}/reprocess`).set(ana).expect(409);
    expect(busy.body.code).toBe('MEDIA_BUSY');

    await processor.process(created.body.id, job);
    const statuses = await ctx.db
      .selectFrom('media_assets')
      .select(['id', 'status', 'master_key'])
      .orderBy('created_at')
      .execute();
    expect(statuses.map((a) => [a.id, a.status, a.master_key])).toEqual([
      [oldId, 'archived', masterKey],
      [created.body.id, 'ready', masterKey],
    ]);
    const { auth } = await viewer('dani@exemplo.org');
    const session = (
      await ctx.http.post('/v1/playback/sessions').set(auth).send(episode(title, 1)).expect(200)
    ).body;
    expect((await stream(session.textTracks[0].url).expect(200)).text).toContain('Oi');

    // Os arquivos da versão antiga saem, mas o original continua: a versão nova usa.
    expect(await processor.removeArchivedFiles()).toBe(1);
    expect(await storage.list(masterKey)).toHaveLength(1);
    await ctx.http.delete(`/v1/admin/media/${created.body.id}`).set(ana).expect(204);
    expect(await storage.list(masterKey)).toHaveLength(0);

    const audit = await ctx.db
      .selectFrom('audit_logs')
      .select('action')
      .where('action', 'in', ['media.reprocessed', 'media.markers_updated'])
      .orderBy('action')
      .execute();
    expect(audit.map((a) => a.action)).toEqual(['media.markers_updated', 'media.reprocessed']);
  }, 120_000);
});
