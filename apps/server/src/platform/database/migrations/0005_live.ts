import { sql, type Kysely } from 'kysely';

/**
 * Fase 5: canais ao vivo autorizados (ADR 0020), guia de programação (ADR 0021), saúde das fontes e
 * favoritos por perfil. A autorização de um canal é uma licença do mesmo módulo dos títulos: a
 * licença passa a apontar para um título **ou** um canal, e a sessão de reprodução, para um vídeo
 * **ou** um canal.
 */
export const LIVE_CATEGORIES = [
  'news',
  'sports',
  'kids',
  'education',
  'culture',
  'music',
  'entertainment',
  'documentary',
  'religion',
  'government',
  'other',
] as const;

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    INSERT INTO permissions (key, description) VALUES
      ('live.read',   'Consultar canais ao vivo, fontes e saúde'),
      ('live.manage', 'Cadastrar canais, configurar fontes e guia, publicar e suspender')
  `.execute(db);
  await sql`
    INSERT INTO role_permissions (role_id, permission_key)
    SELECT r.id, p.key FROM roles r JOIN permissions p
      ON (r.key = 'admin' AND p.key IN ('live.read', 'live.manage'))
      OR (r.key = 'support' AND p.key = 'live.read')
  `.execute(db);

  await sql`CREATE TYPE live_channel_status AS ENUM ('draft', 'published', 'suspended')`.execute(
    db,
  );
  await sql`CREATE TYPE live_source_kind AS ENUM ('push', 'pull')`.execute(db);
  await sql`CREATE TYPE live_health AS ENUM ('unknown', 'online', 'unstable', 'offline')`.execute(
    db,
  );

  const categories = sql.join(LIVE_CATEGORIES.map((c) => sql.lit(c)));
  await sql`
    CREATE TABLE live_channels (
      id                    uuid PRIMARY KEY DEFAULT uuidv7(),
      name                  text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
      description           text CHECK (char_length(description) <= 2000),
      logo_key              text,
      category              text NOT NULL CHECK (category IN (${categories})),
      country               text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
      language              text NOT NULL CHECK (language ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
      maturity_rating_id    text REFERENCES maturity_ratings (id),
      status                live_channel_status NOT NULL DEFAULT 'draft',
      source_kind           live_source_kind NOT NULL,
      source_url            text CHECK (source_url ~ '^https://' AND char_length(source_url) <= 2000),
      stream_key_hash       bytea CHECK (octet_length(stream_key_hash) = 32),
      stream_key_rotated_at timestamptz,
      epg_url               text CHECK (epg_url ~ '^https?://' AND char_length(epg_url) <= 2000),
      epg_channel_id        text CHECK (char_length(epg_channel_id) BETWEEN 1 AND 200),
      epg_synced_at         timestamptz,
      epg_error             text CHECK (char_length(epg_error) <= 1000),
      health                live_health NOT NULL DEFAULT 'unknown',
      health_checked_at     timestamptz,
      health_changed_at     timestamptz,
      video_codec           text,
      width                 smallint,
      height                smallint,
      bitrate_kbps          integer,
      created_by            uuid REFERENCES users (id) ON DELETE SET NULL,
      created_at            timestamptz NOT NULL DEFAULT now(),
      updated_at            timestamptz NOT NULL DEFAULT now(),
      CHECK (source_kind <> 'pull' OR source_url IS NOT NULL),
      CHECK (source_kind <> 'push' OR source_url IS NULL)
    )
  `.execute(db);
  await sql`CREATE INDEX live_channels_status_idx ON live_channels (status, category)`.execute(db);
  await sql`CREATE INDEX live_channels_name_trgm ON live_channels USING gin (name gin_trgm_ops)`.execute(
    db,
  );
  await sql`
    CREATE TRIGGER live_channels_set_updated_at BEFORE UPDATE ON live_channels
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);

  await sql`
    CREATE TABLE live_health_checks (
      id            uuid PRIMARY KEY DEFAULT uuidv7(),
      channel_id    uuid NOT NULL REFERENCES live_channels (id) ON DELETE CASCADE,
      checked_at    timestamptz NOT NULL DEFAULT now(),
      health        live_health NOT NULL,
      bitrate_kbps  integer,
      width         smallint,
      height        smallint,
      detail        text CHECK (char_length(detail) <= 500)
    )
  `.execute(db);
  await sql`CREATE INDEX live_health_checks_channel_idx ON live_health_checks (channel_id, checked_at DESC)`.execute(
    db,
  );
  await sql`CREATE INDEX live_health_checks_age_idx ON live_health_checks (checked_at)`.execute(db);

  await sql`
    CREATE TABLE channel_programs (
      id           uuid PRIMARY KEY DEFAULT uuidv7(),
      channel_id   uuid NOT NULL REFERENCES live_channels (id) ON DELETE CASCADE,
      starts_at    timestamptz NOT NULL,
      ends_at      timestamptz NOT NULL,
      title        text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
      subtitle     text CHECK (char_length(subtitle) <= 300),
      description  text CHECK (char_length(description) <= 4000),
      category     text CHECK (char_length(category) <= 100),
      rating       text CHECK (char_length(rating) <= 20),
      CHECK (ends_at > starts_at),
      UNIQUE (channel_id, starts_at)
    )
  `.execute(db);
  await sql`CREATE INDEX channel_programs_ends_idx ON channel_programs (ends_at)`.execute(db);

  await sql`
    CREATE TABLE profile_favorite_channels (
      profile_id  uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      channel_id  uuid NOT NULL REFERENCES live_channels (id) ON DELETE CASCADE,
      added_at    timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (profile_id, channel_id)
    )
  `.execute(db);

  // Licença: de um título ou de um canal (exatamente um).
  await sql`ALTER TABLE licenses ALTER COLUMN title_id DROP NOT NULL`.execute(db);
  await sql`
    ALTER TABLE licenses
      ADD COLUMN channel_id uuid REFERENCES live_channels (id) ON DELETE RESTRICT,
      ADD CONSTRAINT licenses_subject_check CHECK (num_nonnulls(title_id, channel_id) = 1)
  `.execute(db);
  await sql`CREATE INDEX licenses_channel_idx ON licenses (channel_id, status) WHERE channel_id IS NOT NULL`.execute(
    db,
  );

  // Sessão de reprodução: de um vídeo (título) ou de um canal.
  await sql`
    ALTER TABLE playback_sessions
      ALTER COLUMN media_asset_id DROP NOT NULL,
      ALTER COLUMN title_id DROP NOT NULL,
      ADD COLUMN channel_id uuid REFERENCES live_channels (id) ON DELETE CASCADE,
      ADD CONSTRAINT playback_sessions_subject_check CHECK (
        (channel_id IS NULL AND media_asset_id IS NOT NULL AND title_id IS NOT NULL)
        OR (channel_id IS NOT NULL AND media_asset_id IS NULL AND title_id IS NULL)
      )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Sessões e licenças de canais não cabem no modelo anterior: são apagadas antes de restaurar.
  await sql`DELETE FROM playback_sessions WHERE channel_id IS NOT NULL`.execute(db);
  await sql`
    ALTER TABLE playback_sessions
      DROP CONSTRAINT playback_sessions_subject_check,
      DROP COLUMN channel_id,
      ALTER COLUMN media_asset_id SET NOT NULL,
      ALTER COLUMN title_id SET NOT NULL
  `.execute(db);
  await sql`DELETE FROM license_documents WHERE license_id IN (SELECT id FROM licenses WHERE channel_id IS NOT NULL)`.execute(
    db,
  );
  await sql`DELETE FROM licenses WHERE channel_id IS NOT NULL`.execute(db);
  await sql`
    ALTER TABLE licenses DROP CONSTRAINT licenses_subject_check, DROP COLUMN channel_id,
      ALTER COLUMN title_id SET NOT NULL
  `.execute(db);
  await sql`DROP TABLE IF EXISTS profile_favorite_channels`.execute(db);
  await sql`DROP TABLE IF EXISTS channel_programs`.execute(db);
  await sql`DROP TABLE IF EXISTS live_health_checks`.execute(db);
  await sql`DROP TABLE IF EXISTS live_channels`.execute(db);
  await sql`DROP TYPE IF EXISTS live_health`.execute(db);
  await sql`DROP TYPE IF EXISTS live_source_kind`.execute(db);
  await sql`DROP TYPE IF EXISTS live_channel_status`.execute(db);
  await sql`DELETE FROM permissions WHERE key IN ('live.read', 'live.manage')`.execute(db);
  // Logotipos no S3 (prefixo channels/) não são apagados pela migration.
}
