import 'reflect-metadata';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiModule } from './api.module.js';
import { CatalogCliModule } from './modules/catalog/catalog-cli.module.js';
import { CatalogSyncService } from './modules/catalog/application/catalog-sync.service.js';
import { SearchIndexer } from './modules/catalog/application/search-indexer.service.js';
import { createFixtureFetch } from './modules/catalog/sources/fixture-fetch.js';
import type { AppConfig } from './platform/config/config.js';
import { buildOpenApi, configureApp } from './app.setup.js';
import { loadEnvFile, parseConfig } from './platform/config/config.js';
import type { Kysely } from 'kysely';
import { createDatabase } from './platform/database/database.js';
import { ObjectStorage } from './platform/storage/object-storage.js';
import { assertMigrationResult, createMigrator } from './platform/database/migrator.js';
import { assertStrongPassword } from './modules/identity/application/auth.service.js';
import { demoServiceFrom } from './demo/demo.factory.js';
import { DEMO_ACCOUNTS, type DemoVideo } from './demo/demo.service.js';
import { DEMO_FILMS } from './demo/demo-catalog.js';
import { FIXTURE_IDS, removeFixtureTitles, removeTestData } from './maintenance/test-data.js';

const USAGE = `Uso: node dist/cli.js <comando>
  migrate:latest            aplica as migrations pendentes
  migrate:down              reverte a última migration
  grant-role <email> <role> atribui uma função a um usuário (ex.: admin)
  openapi <arquivo>         gera a especificação OpenAPI em JSON
  catalog:import <id...>    importa títulos do TMDB (ex.: movie/653 tv/1399)
  search:reindex            recria o índice de busca a partir do banco
  catalog:seed-fixtures <dir>  (fora de produção) importa os títulos fictícios de teste
  catalog:remove-fixtures   remove os títulos fictícios de teste (ids 1999990001+)
  test:cleanup              (fora de produção) remove contas, canais e títulos deixados pelos testes
  demo:seed [--offline] [--no-wait]
                            (fora de produção) carrega a instância de demonstração
  demo:live                 envia o sinal de teste do canal de demonstração (Ctrl+C para parar)
  demo:clean                remove tudo o que a demonstração criou`;

function assertNotProduction(config: AppConfig, what: string) {
  if (config.NODE_ENV === 'production') throw new Error(`${what} não pode ser usado em produção.`);
}

/** Contexto com todos os módulos da API (sem HTTP), para usar os mesmos serviços do painel. */
async function withApi<T>(
  config: AppConfig,
  fn: (app: Awaited<ReturnType<typeof NestFactory.createApplicationContext>>) => Promise<T>,
): Promise<T> {
  const app = await NestFactory.createApplicationContext(ApiModule.forRoot(config), {
    logger: ['error', 'warn'],
  });
  try {
    return await fn(app);
  } finally {
    await app.close();
  }
}

async function deletePrefixes(prefixes: string[]) {
  if (!prefixes.length) return;
  const storage = new ObjectStorage(parseConfig());
  for (const prefix of prefixes) await storage.deletePrefix(prefix);
  storage.onModuleDestroy();
}

/** Clipe sintético (barras de teste e tom de 440 Hz) para a demonstração sem internet. */
function syntheticClip(seconds: number): { path: string; dispose(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'openstream-demo-'));
  const path = join(dir, 'clipe-demonstracao.mp4');
  execFileSync('ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-y'],
    ...['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24'],
    ...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'],
    ...['-t', String(seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'],
    ...['-c:a', 'aac', '-shortest', path],
  ]);
  return { path, dispose: () => rmSync(dir, { recursive: true, force: true }) };
}

async function archiveReachable(config: AppConfig): Promise<boolean> {
  try {
    const base = config.INTERNET_ARCHIVE_URL.replace(/\/$/, '');
    const res = await fetch(`${base}/metadata/${DEMO_FILMS[0]!.identifier}/metadata`, {
      headers: { 'user-agent': config.CATALOG_USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function withCatalog<T>(
  config: AppConfig,
  fetchImpl: typeof fetch | undefined,
  fn: (app: Awaited<ReturnType<typeof NestFactory.createApplicationContext>>) => Promise<T>,
): Promise<T> {
  const app = await NestFactory.createApplicationContext(
    CatalogCliModule.forRoot(config, fetchImpl),
    { logger: ['error', 'warn'] },
  );
  try {
    return await fn(app);
  } finally {
    await app.close();
  }
}

loadEnvFile();
const [command, ...args] = process.argv.slice(2);

async function withDb<T>(fn: (db: ReturnType<typeof createDatabase>) => Promise<T>): Promise<T> {
  const db = createDatabase(parseConfig().DATABASE_URL, 2);
  try {
    return await fn(db);
  } finally {
    await db.destroy();
  }
}

switch (command) {
  case 'migrate:latest':
  case 'migrate:down': {
    const lines = await withDb((db) => {
      const migrator = createMigrator(db as unknown as Kysely<unknown>);
      return command === 'migrate:latest'
        ? migrator.migrateToLatest().then(assertMigrationResult)
        : migrator.migrateDown().then(assertMigrationResult);
    });
    console.log(lines.length ? lines.join('\n') : 'Nada a fazer.');
    break;
  }
  case 'grant-role': {
    const [email, role] = args;
    if (!email || !role) throw new Error(USAGE);
    await withDb(async (db) => {
      const user = await db
        .selectFrom('users')
        .select('id')
        .where('email', '=', email.trim().toLowerCase())
        .where('status', '=', 'active')
        .executeTakeFirst();
      const roleRow = await db
        .selectFrom('roles')
        .select('id')
        .where('key', '=', role)
        .executeTakeFirst();
      if (!user) throw new Error(`Usuário ativo não encontrado: ${email}`);
      if (!roleRow) throw new Error(`Função inexistente: ${role}`);
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto('user_roles')
          .values({ user_id: user.id, role_id: roleRow.id })
          .onConflict((oc) => oc.doNothing())
          .execute();
        await trx
          .insertInto('audit_logs')
          .values({
            actor_user_id: null,
            action: 'cli.role_granted',
            entity_type: 'user',
            entity_id: user.id,
            metadata: JSON.stringify({ role }),
          })
          .execute();
      });
      console.log(`Função "${role}" atribuída a ${email}. Pode levar até 60 s para valer.`);
    });
    break;
  }
  case 'openapi': {
    const [out] = args;
    if (!out) throw new Error(USAGE);
    const config = parseConfig();
    const app = await NestFactory.create<NestExpressApplication>(ApiModule.forRoot(config), {
      logger: false,
    });
    configureApp(app, config);
    await app.init();
    writeFileSync(out, `${JSON.stringify(buildOpenApi(app), null, 2)}\n`);
    await app.close();
    console.log(`OpenAPI gerado em ${out}`);
    break;
  }
  case 'catalog:import':
  case 'catalog:seed-fixtures': {
    const config = parseConfig();
    const seeding = command === 'catalog:seed-fixtures';
    if (seeding && config.NODE_ENV === 'production') {
      throw new Error('catalog:seed-fixtures não pode ser usado em produção.');
    }
    if (seeding && !args[0]) throw new Error(USAGE);
    const ids = seeding ? FIXTURE_IDS : args;
    if (!ids.length) throw new Error(USAGE);
    // Com fixtures, o cliente do TMDB precisa estar "configurado" mesmo sem token real.
    const effective = seeding
      ? { ...config, TMDB_API_TOKEN: config.TMDB_API_TOKEN ?? 'fixtures' }
      : config;
    await withCatalog(
      effective,
      seeding ? createFixtureFetch(args[0]!) : undefined,
      async (app) => {
        const sync = app.get(CatalogSyncService);
        for (const id of ids) {
          const result = await sync.importFromTmdb(id);
          console.log(
            result
              ? `${id}: ${result.created ? 'criado' : 'atualizado'} (${result.titleId})`
              : `${id}: ignorado`,
          );
        }
      },
    );
    break;
  }
  case 'catalog:remove-fixtures': {
    await deletePrefixes(await withDb((db) => removeFixtureTitles(db)));
    console.log('Títulos fictícios removidos.');
    break;
  }
  case 'test:cleanup': {
    assertNotProduction(parseConfig(), 'test:cleanup');
    const removed = await withDb((db) => removeTestData(db));
    await deletePrefixes(removed.prefixes);
    console.log(
      `Dados de teste removidos: ${removed.users} conta(s), ${removed.channels} canal(is), ${removed.titles} título(s) fictício(s), ${removed.reports} denúncia(s).`,
    );
    break;
  }
  case 'demo:seed': {
    const config = parseConfig();
    assertNotProduction(config, 'demo:seed');
    const generated = !process.env.DEMO_PASSWORD;
    const password = process.env.DEMO_PASSWORD ?? randomBytes(15).toString('base64url');
    assertStrongPassword(password);
    const offline = args.includes('--offline') || !(await archiveReachable(config));
    if (offline && !args.includes('--offline')) {
      console.log('Internet Archive inacessível: os vídeos serão um clipe sintético.');
    }
    const clip = offline ? syntheticClip(60) : null;
    const video: DemoVideo = clip ? { kind: 'file', path: clip.path } : { kind: 'archive' };
    try {
      await withApi(config, async (app) => {
        const demo = demoServiceFrom(app);
        await demo.seed({ password, video, log: (line) => console.log(line) });
        console.log('\nContas da demonstração (e-mail confirmado):');
        for (const account of Object.values(DEMO_ACCOUNTS)) {
          console.log(
            `  ${account.email}  ${(account.roles as readonly string[]).includes('admin') ? '(painel)' : '(site)'}`,
          );
        }
        console.log(
          generated
            ? `  Senha: ${password}  (gerada agora e não guardada: anote. Para escolher, use DEMO_PASSWORD)`
            : '  Senha: a de DEMO_PASSWORD',
        );
        if (args.includes('--no-wait')) return;
        console.log(
          '\nAguardando o worker converter os vídeos (pnpm --dir apps/server start:worker)...',
        );
        let last = '';
        const deadline = Date.now() + 60 * 60_000;
        for (;;) {
          const status = await demo.mediaStatus();
          const ready = status.filter((s) => s.status === 'ready').length;
          const failed = status.filter((s) => s.status === 'failed');
          const line = `  ${ready} de ${status.length} prontos${failed.length ? `, ${failed.length} com falha` : ''}`;
          if (line !== last) console.log(line);
          last = line;
          if (ready + failed.length === status.length) {
            for (const f of failed) console.log(`  Falha (${f.titleId}): ${f.error}`);
            break;
          }
          if (Date.now() > deadline) {
            console.log('  Tempo esgotado: os vídeos continuam no worker; acompanhe pelo painel.');
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 5_000));
        }
      });
    } finally {
      clip?.dispose();
    }
    break;
  }
  case 'demo:live': {
    const config = parseConfig();
    const { srtUrl } = await withApi(config, (app) => demoServiceFrom(app).liveIngest());
    console.log('Enviando o sinal de teste do Canal Demonstração. Ctrl+C para parar.');
    const encoder = spawn(
      'ffmpeg',
      [
        ...['-hide_banner', '-loglevel', 'error', '-re'],
        ...['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25'],
        ...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'],
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-g', '50'],
        ...['-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'mpegts', srtUrl],
      ],
      { stdio: 'inherit' },
    );
    const stop = () => encoder.kill('SIGINT');
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    const code = await new Promise<number | null>((resolve) => encoder.once('exit', resolve));
    process.exitCode = code && code !== 255 ? code : 0;
    break;
  }
  case 'demo:clean': {
    const removed = await withApi(parseConfig(), (app) => demoServiceFrom(app).clean());
    console.log(
      `Demonstração removida: ${removed.users} conta(s), ${removed.titles} título(s), ${removed.channels} canal(is).`,
    );
    break;
  }
  case 'search:reindex': {
    const total = await withCatalog(parseConfig(), undefined, (app) =>
      app.get(SearchIndexer).reindexAll(),
    );
    console.log(`${total} títulos indexados.`);
    break;
  }
  default:
    console.log(USAGE);
    process.exitCode = command ? 1 : 0;
}
