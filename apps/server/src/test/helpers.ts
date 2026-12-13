import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Redis } from 'ioredis';
import { sql } from 'kysely';
import request from 'supertest';
import { inject } from 'vitest';
import { ApiModule } from '../api.module.js';
import { configureApp } from '../app.setup.js';
import { parseConfig, type AppConfig } from '../platform/config/config.js';
import { createDatabase, type Db } from '../platform/database/database.js';
import { CATALOG_FETCH } from '../modules/catalog/application/catalog-sources.js';
import { createFixtureFetch } from '../modules/catalog/sources/fixture-fetch.js';
import { MEDIA_FETCH, type FetchLike } from '../modules/media/application/media-fetch.js';
import { MediaWorkerModule } from '../modules/media/media.module.js';
import { LiveWorkerModule } from '../modules/live/live.module.js';
import { TEST_MEDIAMTX_SECRET, TEST_S3, TEST_SEARCH_KEY } from './global-setup.js';

export const FIXTURES_DIR = new URL('../modules/catalog/test/fixtures/', import.meta.url).pathname;

export const ORIGIN = 'http://localhost:3000';
export const PASSWORD = 'cavalo bateria grampo correto';

export function testConfig(): AppConfig {
  return parseConfig({
    NODE_ENV: 'test',
    API_PUBLIC_URL: 'http://localhost:4000',
    WEB_PUBLIC_URL: ORIGIN,
    CORS_ORIGINS: ORIGIN,
    DATABASE_URL: inject('databaseUrl'),
    VALKEY_URL: inject('valkeyUrl'),
    JWT_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
    SMTP_URL: 'smtp://localhost:1025',
    MAIL_FROM: 'Open Stream <teste@openstream.local>',
    SEARCH_URL: inject('searchUrl'),
    SEARCH_API_KEY: TEST_SEARCH_KEY,
    // As APIs externas respondem com fixtures (CATALOG_FETCH); o token só habilita o cliente do TMDB.
    TMDB_API_TOKEN: 'token-de-teste',
    S3_ENDPOINT: inject('s3Endpoint'),
    S3_ACCESS_KEY_ID: TEST_S3.accessKeyId,
    S3_SECRET_ACCESS_KEY: TEST_S3.secretAccessKey,
    S3_BUCKET: 'openstream-test',
    PLAYBACK_SIGNING_SECRET: 'segredo-de-reproducao-de-teste-com-32+',
    MEDIA_X264_PRESET: 'ultrafast',
    MEDIAMTX_API_URL: inject('mediamtxApiUrl'),
    MEDIAMTX_HLS_URL: inject('mediamtxHlsUrl'),
    MEDIAMTX_SECRET: TEST_MEDIAMTX_SECRET,
    LIVE_INGEST_RTMP_URL: inject('mediamtxRtmpUrl'),
    LOG_LEVEL: 'silent',
  });
}

/**
 * Respostas do Internet Archive para a importação de vídeos: cada teste define o que o "acervo"
 * responde. Sem definição, tudo responde 404.
 */
export const mediaFetchStub: { handler: FetchLike } = {
  handler: async () => new Response(null, { status: 404 }),
};

export interface TestContext {
  app: NestExpressApplication;
  db: Db;
  redis: Redis;
  http: ReturnType<typeof request>;
  close(): Promise<void>;
}

export async function createTestContext(): Promise<TestContext> {
  const config = testConfig();
  const moduleRef = await Test.createTestingModule({
    // O processamento de vídeo roda no worker; aqui ele entra no mesmo app para os testes o chamarem.
    // O mesmo vale para a sincronização dos canais ao vivo com o MediaMTX.
    imports: [ApiModule.forRoot(config), MediaWorkerModule.register(), LiveWorkerModule.register()],
  })
    .overrideProvider(CATALOG_FETCH)
    .useValue(createFixtureFetch(FIXTURES_DIR))
    .overrideProvider(MEDIA_FETCH)
    .useValue(((input, init) => mediaFetchStub.handler(input, init)) satisfies FetchLike)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  configureApp(app, config);
  await app.init();
  const db = createDatabase(config.DATABASE_URL, 2);
  const redis = new Redis(config.VALKEY_URL);
  return {
    app,
    db,
    redis,
    http: request(app.getHttpServer()),
    async close() {
      await app.close();
      await db.destroy();
      redis.disconnect();
    },
  };
}

/** Estado limpo entre testes: remove dados de usuários e eventos; restaura configurações. */
export async function resetState(ctx: TestContext): Promise<void> {
  // DELETE (e não TRUNCATE ... CASCADE): respeita ON DELETE SET NULL de system_settings.updated_by.
  await ctx.db.deleteFrom('users').execute();
  await sql`TRUNCATE outbox_events, audit_logs, jobs, sync_runs, match_candidates, titles, people, genres, live_channels, demo_records CASCADE`.execute(
    ctx.db,
  );
  await ctx.db.deleteFrom('watch_providers').where('id', '<>', 'internet-archive').execute();
  await sql`
    UPDATE system_settings SET value = CASE key
      WHEN 'auth.registration_enabled' THEN 'true'::jsonb
      WHEN 'auth.max_sessions_per_user' THEN '10'::jsonb
      WHEN 'profiles.max_per_account' THEN '5'::jsonb
      WHEN 'licenses.require_second_reviewer' THEN 'true'::jsonb
      WHEN 'playback.max_concurrent_streams' THEN '3'::jsonb
    END, updated_by = NULL
  `.execute(ctx.db);
  await ctx.redis.flushdb();
}

/** Lê o token do último e-mail agendado (outbox) para o destinatário. */
export async function lastMailToken(ctx: TestContext, to: string, template: string) {
  const event = await ctx.db
    .selectFrom('outbox_events')
    .select('payload')
    .where(sql<string>`payload->>'to'`, '=', to)
    .where(sql<string>`payload->>'template'`, '=', template)
    .orderBy('id', 'desc')
    .executeTakeFirstOrThrow();
  const link = (event.payload as { data: { link: string } }).data.link;
  return new URL(link).hash.replace('#token=', '');
}

export async function registerVerified(ctx: TestContext, email: string, displayName = 'Pessoa') {
  await ctx.http
    .post('/v1/auth/register')
    .send({ email, password: PASSWORD, displayName })
    .expect(202);
  const token = await lastMailToken(ctx, email, 'verify-email');
  await ctx.http.post('/v1/auth/verify-email').send({ token }).expect(204);
}

/** Login no modo de apps nativos; retorna os tokens. */
export async function loginBearer(ctx: TestContext, email: string, password = PASSWORD) {
  const res = await ctx.http
    .post('/v1/auth/login')
    .send({ email, password, delivery: 'body' })
    .expect(200);
  return res.body as {
    accessToken: string;
    refreshToken: string;
    sessionId: string;
    user: { id: string };
  };
}

export async function grantRole(ctx: TestContext, email: string, role: string) {
  await ctx.db
    .insertInto('user_roles')
    .columns(['user_id', 'role_id'])
    .expression((eb) =>
      eb
        .selectFrom('users as u')
        .innerJoin('roles as r', (j) => j.on('r.key', '=', role))
        .select(['u.id', 'r.id'])
        .where('u.email', '=', email),
    )
    .execute();
  await ctx.redis.flushdb();
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
