import { sql, type Kysely } from 'kysely';

/**
 * Vídeo substituído continua servindo quem já estava assistindo: os arquivos do pacote arquivado só
 * são apagados pela manutenção do worker quando não há mais sessão ativa nele (ou depois de 24 h).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE media_assets
      ADD COLUMN archived_at      timestamptz,
      ADD COLUMN files_removed_at timestamptz
  `.execute(db);
  // Até aqui, os arquivos de vídeos arquivados eram apagados na hora da substituição.
  await sql`
    UPDATE media_assets SET archived_at = updated_at, files_removed_at = updated_at
    WHERE status = 'archived'
  `.execute(db);
  await sql`
    CREATE INDEX media_assets_archived_files_idx ON media_assets (archived_at)
    WHERE status = 'archived' AND files_removed_at IS NULL
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX media_assets_archived_files_idx`.execute(db);
  await sql`ALTER TABLE media_assets DROP COLUMN archived_at, DROP COLUMN files_removed_at`.execute(
    db,
  );
}
