import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiModule } from './api.module.js';
import { buildOpenApi, configureApp } from './app.setup.js';
import { loadEnvFile, parseConfig } from './platform/config/config.js';
import type { Kysely } from 'kysely';
import { createDatabase } from './platform/database/database.js';
import { assertMigrationResult, createMigrator } from './platform/database/migrator.js';

const USAGE = `Uso: node dist/cli.js <comando>
  migrate:latest            aplica as migrations pendentes
  migrate:down              reverte a última migration
  grant-role <email> <role> atribui uma função a um usuário (ex.: admin)
  openapi <arquivo>         gera a especificação OpenAPI em JSON`;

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
  default:
    console.log(USAGE);
    process.exitCode = command ? 1 : 0;
}
