import { sql, type Kysely } from 'kysely';
import { up as createLive } from './0005_live.js';

/**
 * Fase P0: a plataforma passa a ser só sob demanda (ADR 0034). Saem os canais ao vivo, o guia de
 * programação, a saúde das fontes e os favoritos de canal; licenças, sessões de reprodução, denúncias,
 * estatísticas e marcas da demonstração voltam a tratar só de títulos.
 *
 * O `down` recria a estrutura (como depois das migrations 0005 a 0007), mas não os dados apagados.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // Dados que só existem por causa dos canais.
  await sql`DELETE FROM playback_sessions WHERE channel_id IS NOT NULL`.execute(db);
  await sql`DELETE FROM moderation_reports WHERE channel_id IS NOT NULL`.execute(db);
  await sql`DELETE FROM playback_daily_stats WHERE subject_kind = 'channel'`.execute(db);
  await sql`DELETE FROM demo_records WHERE entity_type = 'channel'`.execute(db);
  await sql`
    DELETE FROM license_documents
    WHERE license_id IN (SELECT id FROM licenses WHERE channel_id IS NOT NULL)
  `.execute(db);
  await sql`DELETE FROM licenses WHERE channel_id IS NOT NULL`.execute(db);
  await sql`DELETE FROM jobs WHERE type LIKE 'live.%'`.execute(db);

  // Sessões de reprodução: sempre de um vídeo.
  await sql`
    ALTER TABLE playback_sessions
      DROP CONSTRAINT playback_sessions_subject_check,
      DROP COLUMN channel_id,
      ALTER COLUMN media_asset_id SET NOT NULL,
      ALTER COLUMN title_id SET NOT NULL
  `.execute(db);

  // Licenças: sempre de um título.
  await sql`
    ALTER TABLE licenses
      DROP CONSTRAINT licenses_subject_check,
      DROP COLUMN channel_id,
      ALTER COLUMN title_id SET NOT NULL
  `.execute(db);

  // Denúncias: sempre sobre um título. Tirar a coluna leva junto a regra "título ou canal", o índice
  // do canal e o índice de denúncia aberta (que usava os dois).
  await sql`
    ALTER TABLE moderation_reports
      DROP COLUMN channel_id,
      ALTER COLUMN title_id SET NOT NULL,
      DROP CONSTRAINT moderation_reports_action_check,
      ADD CONSTRAINT moderation_reports_action_check
        CHECK (action IN ('title_hidden', 'license_suspended'))
  `.execute(db);
  await sql`
    CREATE UNIQUE INDEX moderation_reports_open_unique ON moderation_reports (reporter_user_id, title_id)
      WHERE kind = 'report' AND status IN ('open', 'in_review')
  `.execute(db);

  await sql`
    ALTER TABLE playback_daily_stats
      DROP CONSTRAINT playback_daily_stats_subject_kind_check,
      ADD CONSTRAINT playback_daily_stats_subject_kind_check CHECK (subject_kind = 'title')
  `.execute(db);
  await sql`
    ALTER TABLE demo_records
      DROP CONSTRAINT demo_records_entity_type_check,
      ADD CONSTRAINT demo_records_entity_type_check CHECK (entity_type IN ('user', 'title'))
  `.execute(db);

  await sql`DROP TABLE profile_favorite_channels`.execute(db);
  await sql`DROP TABLE channel_programs`.execute(db);
  await sql`DROP TABLE live_health_checks`.execute(db);
  await sql`DROP TABLE live_channels`.execute(db);
  await sql`DROP TYPE live_health`.execute(db);
  await sql`DROP TYPE live_source_kind`.execute(db);
  await sql`DROP TYPE live_channel_status`.execute(db);
  // As ligações com as funções saem em cascata.
  await sql`DELETE FROM permissions WHERE key IN ('live.read', 'live.manage')`.execute(db);
  // Logotipos de canais no S3 (prefixo channels/) não são apagados pela migration.
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE demo_records
      DROP CONSTRAINT demo_records_entity_type_check,
      ADD CONSTRAINT demo_records_entity_type_check
        CHECK (entity_type IN ('user', 'title', 'channel'))
  `.execute(db);
  await sql`
    ALTER TABLE playback_daily_stats
      DROP CONSTRAINT playback_daily_stats_subject_kind_check,
      ADD CONSTRAINT playback_daily_stats_subject_kind_check
        CHECK (subject_kind IN ('title', 'channel'))
  `.execute(db);

  // Canais, guia, saúde, favoritos, permissões e as colunas de canal em licenças e sessões.
  await createLive(db);
  // A função de moderação também consultava os canais (migration 0006).
  await sql`
    INSERT INTO role_permissions (role_id, permission_key)
    SELECT r.id, 'live.read' FROM roles r WHERE r.key = 'moderator'
  `.execute(db);

  await sql`DROP INDEX moderation_reports_open_unique`.execute(db);
  await sql`
    ALTER TABLE moderation_reports
      ADD COLUMN channel_id uuid REFERENCES live_channels (id) ON DELETE CASCADE,
      ALTER COLUMN title_id DROP NOT NULL,
      ADD CONSTRAINT moderation_reports_check CHECK (num_nonnulls(title_id, channel_id) = 1),
      DROP CONSTRAINT moderation_reports_action_check,
      ADD CONSTRAINT moderation_reports_action_check
        CHECK (action IN ('title_hidden', 'channel_suspended', 'license_suspended'))
  `.execute(db);
  await sql`
    CREATE INDEX moderation_reports_channel_idx ON moderation_reports (channel_id) WHERE channel_id IS NOT NULL
  `.execute(db);
  await sql`
    CREATE UNIQUE INDEX moderation_reports_open_unique ON moderation_reports
      (reporter_user_id, (coalesce(title_id, channel_id)))
      WHERE kind = 'report' AND status IN ('open', 'in_review')
  `.execute(db);
}
