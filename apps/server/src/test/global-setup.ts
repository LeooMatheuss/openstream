import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { Kysely } from 'kysely';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import { createDatabase } from '../platform/database/database.js';
import { assertMigrationResult, createMigrator } from '../platform/database/migrator.js';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    valkeyUrl: string;
    searchUrl: string;
    s3Endpoint: string;
    clipPath: string;
    mediamtxApiUrl: string;
    mediamtxHlsUrl: string;
    mediamtxRtmpUrl: string;
    hookPort: number;
  }
}

let postgres: StartedPostgreSqlContainer;
let valkey: StartedTestContainer;
let meili: StartedTestContainer;
let seaweed: StartedTestContainer;
let mediamtx: StartedTestContainer;
let clipDir: string;
export const TEST_SEARCH_KEY = 'chave-de-busca-de-teste-123456';
export const TEST_MEDIAMTX_SECRET = 'segredo-do-mediamtx-de-teste-123456';
const MEDIAMTX_CONFIG = new URL('../../../../infra/compose/mediamtx/mediamtx.yml', import.meta.url)
  .pathname;

/** Porta livre para a API dos testes que recebem o gancho de autorização do MediaMTX. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

export const TEST_S3 = {
  accessKeyId: 'openstream-test',
  secretAccessKey: 'segredo-s3-de-teste-123456',
};

const S3_CONFIG = JSON.stringify({
  identities: [
    {
      name: 'openstream-test',
      credentials: [{ accessKey: TEST_S3.accessKeyId, secretKey: TEST_S3.secretAccessKey }],
      actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'],
    },
  ],
});

/**
 * Clipe sintético (barras de teste + tom de 440 Hz) gerado pelo próprio FFmpeg: nenhuma obra de
 * terceiros nos testes. Exige ffmpeg instalado, como o worker.
 */
function generateClip(): string {
  clipDir = mkdtempSync(join(tmpdir(), 'openstream-clip-'));
  const path = join(clipDir, 'clipe.mp4');
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-t',
    '6',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    path,
  ]);
  return path;
}

/**
 * Sobe PostgreSQL 18, Valkey, Meilisearch, SeaweedFS e MediaMTX reais (Testcontainers) e aplica as
 * migrations. O MediaMTX chama o gancho de autorização numa porta reservada aqui, onde os testes de
 * canais ao vivo põem a API para escutar.
 */
export async function setup(project: TestProject) {
  const clipPath = generateClip();
  const hookPort = await freePort();
  [postgres, valkey, meili, seaweed, mediamtx] = await Promise.all([
    new PostgreSqlContainer('postgres:18-alpine').start(),
    new GenericContainer('valkey/valkey:8-alpine')
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start(),
    new GenericContainer('getmeili/meilisearch:v1.60')
      .withEnvironment({ MEILI_MASTER_KEY: TEST_SEARCH_KEY, MEILI_NO_ANALYTICS: 'true' })
      .withExposedPorts(7700)
      .withWaitStrategy(Wait.forHttp('/health', 7700))
      .start(),
    new GenericContainer('chrislusf/seaweedfs:4.57')
      .withCopyContentToContainer([{ content: S3_CONFIG, target: '/etc/seaweedfs/s3.json' }])
      .withCommand([
        'server',
        '-dir=/data',
        '-s3',
        '-s3.port=8333',
        '-s3.config=/etc/seaweedfs/s3.json',
        '-master.volumeSizeLimitMB=64',
        '-volume.max=0',
      ])
      .withExposedPorts(8333)
      .withWaitStrategy(Wait.forHttp('/healthz', 8333).withStartupTimeout(60_000))
      .start(),
    new GenericContainer('bluenviron/mediamtx:1.22.1')
      .withCopyContentToContainer([
        { content: readFileSync(MEDIAMTX_CONFIG, 'utf8'), target: '/mediamtx.yml' },
      ])
      .withEnvironment({
        MTX_AUTHHTTPADDRESS: `http://host.docker.internal:${hookPort}/v1/internal/mediamtx/auth?secret=${TEST_MEDIAMTX_SECRET}`,
      })
      .withExtraHosts([{ host: 'host.docker.internal', ipAddress: 'host-gateway' }])
      .withExposedPorts(9997, 8888, 1935)
      .withWaitStrategy(Wait.forLogMessage(/\[API\] started/))
      .start(),
  ]);
  const databaseUrl = postgres.getConnectionUri();
  const db = createDatabase(databaseUrl, 2);
  assertMigrationResult(await createMigrator(db as unknown as Kysely<unknown>).migrateToLatest());
  await db.destroy();

  project.provide('databaseUrl', databaseUrl);
  project.provide('valkeyUrl', `redis://${valkey.getHost()}:${valkey.getMappedPort(6379)}`);
  project.provide('searchUrl', `http://${meili.getHost()}:${meili.getMappedPort(7700)}`);
  project.provide('s3Endpoint', `http://${seaweed.getHost()}:${seaweed.getMappedPort(8333)}`);
  project.provide('clipPath', clipPath);
  const mtxHost = mediamtx.getHost();
  project.provide('mediamtxApiUrl', `http://${mtxHost}:${mediamtx.getMappedPort(9997)}`);
  project.provide('mediamtxHlsUrl', `http://${mtxHost}:${mediamtx.getMappedPort(8888)}`);
  project.provide('mediamtxRtmpUrl', `rtmp://${mtxHost}:${mediamtx.getMappedPort(1935)}`);
  project.provide('hookPort', hookPort);
}

export async function teardown() {
  await Promise.all([
    postgres?.stop(),
    valkey?.stop(),
    meili?.stop(),
    seaweed?.stop(),
    mediamtx?.stop(),
  ]);
  if (clipDir) rmSync(clipDir, { recursive: true, force: true });
}
