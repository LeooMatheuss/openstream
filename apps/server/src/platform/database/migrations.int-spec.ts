import { sql, type Kysely, type RawBuilder } from 'kysely';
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

  it('0009 apaga o que era do ao vivo e mantém o que é de títulos', async () => {
    const db = createDatabase(inject('databaseUrl'), 1) as unknown as Kysely<unknown>;
    const migrator = createMigrator(db);
    const count = async (query: RawBuilder<{ n: string }>) =>
      Number((await query.execute(db)).rows[0]!.n);
    try {
      expect(assertMigrationResult(await migrator.migrateTo('0008_archived_media'))).toEqual([
        'Down 0014_recommendations: Success',
        'Down 0013_player: Success',
        'Down 0012_availability: Success',
        'Down 0011_anime_sources: Success',
        'Down 0010_catalog_enrichment: Success',
        'Down 0009_remove_live: Success',
      ]);
      // Estado anterior: um título e um canal, cada um com licença, denúncia e estatística.
      const {
        rows: [title],
      } = await sql<{ id: string }>`
        INSERT INTO titles (kind, original_title, normalized_title)
        VALUES ('movie', 'Migração 0009', 'migracao 0009') RETURNING id
      `.execute(db);
      const {
        rows: [channel],
      } = await sql<{ id: string }>`
        INSERT INTO live_channels (name, category, country, language, source_kind)
        VALUES ('Canal antigo', 'other', 'BR', 'pt', 'push') RETURNING id
      `.execute(db);
      for (const [column, id] of [
        ['title_id', title!.id],
        ['channel_id', channel!.id],
      ] as const) {
        await sql`
          INSERT INTO licenses (${sql.ref(column)}, kind, licensor, territories, valid_from)
          VALUES (${id}, 'own_production', 'Teste', '{BR}', '2026-01-01')
        `.execute(db);
        await sql`
          INSERT INTO moderation_reports (${sql.ref(column)}, kind, reason, status)
          VALUES (${id}, 'report', 'other', 'open')
        `.execute(db);
        await sql`
          INSERT INTO playback_daily_stats (day, subject_kind, subject_id, plays, profiles,
            watch_seconds, rebuffer_plays, error_plays)
          VALUES ('2026-12-01', ${column === 'title_id' ? 'title' : 'channel'}, ${id}, 1, 1, 60, 0, 0)
        `.execute(db);
      }
      await sql`
        INSERT INTO jobs (type, payload) VALUES ('live.refresh-guides', '{}'), ('stats.rollup', '{}')
      `.execute(db);

      assertMigrationResult(await migrator.migrateToLatest());

      expect(await count(sql`SELECT count(*) AS n FROM licenses`)).toBe(1);
      expect(await count(sql`SELECT count(*) AS n FROM moderation_reports`)).toBe(1);
      expect(await count(sql`SELECT count(*) AS n FROM playback_daily_stats`)).toBe(1);
      expect(await count(sql`SELECT count(*) AS n FROM jobs WHERE type LIKE 'live.%'`)).toBe(0);
      expect(await count(sql`SELECT count(*) AS n FROM jobs`)).toBe(1);
      expect(await count(sql`SELECT count(*) AS n FROM permissions WHERE key LIKE 'live.%'`)).toBe(
        0,
      );
      expect(
        await count(
          sql`SELECT count(*) AS n FROM information_schema.tables WHERE table_name IN
           ('live_channels', 'live_health_checks', 'channel_programs', 'profile_favorite_channels')`,
        ),
      ).toBe(0);
      // Licenças passam a exigir um título.
      await expect(
        sql`
          INSERT INTO licenses (kind, licensor, territories, valid_from)
          VALUES ('own_production', 'Teste', '{BR}', '2026-01-01')
        `.execute(db),
      ).rejects.toThrow(/title_id/);
    } finally {
      await sql`TRUNCATE jobs, playback_daily_stats, titles CASCADE`.execute(db);
      await db.destroy();
    }
  });
});
