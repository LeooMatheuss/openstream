import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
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
    dualAudioClipPath: string;
  }
}

let postgres: StartedPostgreSqlContainer;
let valkey: StartedTestContainer;
let meili: StartedTestContainer;
let seaweed: StartedTestContainer;
let clipDir: string;
export const TEST_SEARCH_KEY = 'chave-de-busca-de-teste-123456';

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
 * Clipe com duas faixas de áudio (Fase 14): a primeira sem idioma (como muitos arquivos chegam) e a
 * segunda em japonês, com título, para testar as faixas no pacote.
 */
function generateDualAudioClip(): string {
  const path = join(clipDir, 'clipe-dois-audios.mp4');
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
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=660:sample_rate=48000',
    '-t',
    '6',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-map',
    '2:a',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-metadata:s:a:0',
    'language=und',
    '-metadata:s:a:1',
    'language=jpn',
    // No MP4, o nome da faixa fica em handler_name.
    '-metadata:s:a:1',
    'handler_name=Original',
    '-shortest',
    path,
  ]);
  return path;
}

/**
 * Sobe PostgreSQL 18, Valkey, Meilisearch e SeaweedFS reais (Testcontainers) e aplica as
 * migrations.
 */
export async function setup(project: TestProject) {
  const clipPath = generateClip();
  const dualAudioClipPath = generateDualAudioClip();
  [postgres, valkey, meili, seaweed] = await Promise.all([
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
  project.provide('dualAudioClipPath', dualAudioClipPath);
}

export async function teardown() {
  await Promise.all([postgres?.stop(), valkey?.stop(), meili?.stop(), seaweed?.stop()]);
  if (clipDir) rmSync(clipDir, { recursive: true, force: true });
}
