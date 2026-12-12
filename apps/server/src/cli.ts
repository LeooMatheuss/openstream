import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiModule } from './api.module.js';
import { CatalogCliModule } from './modules/catalog/catalog-cli.module.js';
import { CatalogSyncService } from './modules/catalog/application/catalog-sync.service.js';
import { SearchIndexer } from './modules/catalog/application/search-indexer.service.js';
import { SEARCH_INDEX_EVENT } from './modules/catalog/application/title-importer.service.js';
import { createFixtureFetch } from './modules/catalog/sources/fixture-fetch.js';
import type { AppConfig } from './platform/config/config.js';
import { buildOpenApi, configureApp } from './app.setup.js';
import { loadEnvFile, parseConfig } from './platform/config/config.js';
import type { Kysely } from 'kysely';
import { createDatabase } from './platform/database/database.js';
import { ObjectStorage } from './platform/storage/object-storage.js';
import { assertMigrationResult, createMigrator } from './platform/database/migrator.js';

const USAGE = `Uso: node dist/cli.js <comando>
  migrate:latest            aplica as migrations pendentes
  migrate:down              reverte a última migration
  grant-role <email> <role> atribui uma função a um usuário (ex.: admin)
  openapi <arquivo>         gera a especificação OpenAPI em JSON
  catalog:import <id...>    importa títulos do TMDB (ex.: movie/653 tv/1399)
  search:reindex            recria o índice de busca a partir do banco
  catalog:seed-fixtures <dir>  (fora de produção) importa os títulos fictícios de teste
  catalog:remove-fixtures   remove os títulos fictícios de teste (ids 1999990001+)`;

/** Ids do TMDB reservados aos títulos fictícios das fixtures de teste. */
const FIXTURE_IDS = ['movie/1999990001', 'movie/1999990002', 'tv/1999990003'];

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
    const prefixes: string[] = [];
    await withDb(async (db) => {
      await db.transaction().execute(async (trx) => {
        const rows = await trx
          .selectFrom('title_external_ids')
          .select('title_id')
          .where('source', '=', 'tmdb')
          .where('external_id', 'in', FIXTURE_IDS)
          .execute();
        const ids = rows.map((r) => r.title_id);
        if (!ids.length) return;
        // Licenças e vídeos impedem excluir o título (RESTRICT): saem antes, com seus arquivos.
        const assets = await trx
          .selectFrom('media_assets')
          .select(['id', 'master_key'])
          .where('title_id', 'in', ids)
          .execute();
        const licenses = await trx
          .selectFrom('licenses')
          .select('id')
          .where('title_id', 'in', ids)
          .execute();
        await trx.deleteFrom('playback_sessions').where('title_id', 'in', ids).execute();
        await trx.deleteFrom('media_assets').where('title_id', 'in', ids).execute();
        if (licenses.length) {
          const licenseIds = licenses.map((l) => l.id);
          await trx.deleteFrom('license_documents').where('license_id', 'in', licenseIds).execute();
          await trx.deleteFrom('licenses').where('id', 'in', licenseIds).execute();
        }
        prefixes.push(
          ...assets.flatMap((a) => [`packages/${a.id}/`, a.master_key.replace(/[^/]+$/, '')]),
          ...licenses.map((l) => `licenses/${l.id}/`),
        );
        await trx.deleteFrom('titles').where('id', 'in', ids).execute();
        // O worker remove os títulos do índice de busca.
        await trx
          .insertInto('outbox_events')
          .values(
            ids.map((titleId) => ({
              type: SEARCH_INDEX_EVENT,
              payload: JSON.stringify({ titleId }),
            })),
          )
          .execute();
      });
      // Pessoas fictícias usam ids negativos; remove as que ficaram sem créditos.
      await db
        .deleteFrom('people')
        .where('tmdb_id', '<', 0)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('title_credits')
                .select('person_id')
                .whereRef('person_id', '=', 'people.id'),
            ),
          ),
        )
        .execute();
    });
    if (prefixes.length) {
      const storage = new ObjectStorage(parseConfig());
      for (const prefix of prefixes) await storage.deletePrefix(prefix);
      storage.onModuleDestroy();
    }
    console.log('Títulos fictícios removidos.');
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
