import type { Kysely } from 'kysely';
import { Migrator, type MigrationResultSet } from 'kysely/migration';
import { migrations } from './migrations/index.js';

export function createMigrator(db: Kysely<unknown>): Migrator {
  return new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
  });
}

export function assertMigrationResult({ error, results }: MigrationResultSet): string[] {
  const applied = (results ?? []).map((r) => `${r.direction} ${r.migrationName}: ${r.status}`);
  if (error) {
    throw new Error(`Falha na migration:\n${applied.join('\n')}`, { cause: error });
  }
  return applied;
}
