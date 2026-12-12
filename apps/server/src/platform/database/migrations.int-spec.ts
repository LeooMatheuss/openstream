import type { Kysely } from 'kysely';
import { inject, describe, expect, it } from 'vitest';
import { createDatabase } from './database.js';
import { migrations } from './migrations/index.js';
import { assertMigrationResult, createMigrator } from './migrator.js';

describe('migrations', () => {
  it('todas são reversíveis (down até o início e up novamente)', async () => {
    const db = createDatabase(inject('databaseUrl'), 1) as unknown as Kysely<unknown>;
    const migrator = createMigrator(db);
    try {
      for (const name of Object.keys(migrations).reverse()) {
        const result = await migrator.migrateDown();
        expect(assertMigrationResult(result)).toEqual([`Down ${name}: Success`]);
      }
      assertMigrationResult(await migrator.migrateToLatest());
    } finally {
      await db.destroy();
    }
  });
});
