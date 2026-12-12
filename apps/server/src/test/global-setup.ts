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
  }
}

let postgres: StartedPostgreSqlContainer;
let valkey: StartedTestContainer;

/** Sobe PostgreSQL 18 e Valkey reais (Testcontainers) e aplica as migrations uma vez. */
export async function setup(project: TestProject) {
  [postgres, valkey] = await Promise.all([
    new PostgreSqlContainer('postgres:18-alpine').start(),
    new GenericContainer('valkey/valkey:8-alpine')
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start(),
  ]);
  const databaseUrl = postgres.getConnectionUri();
  const db = createDatabase(databaseUrl, 2);
  assertMigrationResult(await createMigrator(db as unknown as Kysely<unknown>).migrateToLatest());
  await db.destroy();

  project.provide('databaseUrl', databaseUrl);
  project.provide('valkeyUrl', `redis://${valkey.getHost()}:${valkey.getMappedPort(6379)}`);
}

export async function teardown() {
  await Promise.all([postgres?.stop(), valkey?.stop()]);
}
