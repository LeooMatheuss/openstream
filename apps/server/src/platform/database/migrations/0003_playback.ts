import { sql, type Kysely } from 'kysely';

/**
 * Fase 3: licenças (com documentos e revisão), mídia (envio, processamento e pacotes de streaming),
 * sessões de reprodução e progresso por perfil.
 *
 * Episódios são identificados por (título, temporada, episódio), e não pelo id da linha em `episodes`:
 * a numeração é estável entre sincronizações com as fontes.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // ---------- Permissões e configurações ----------
  await sql`
    INSERT INTO permissions (key, description) VALUES
      ('licenses.read',    'Consultar licenças e seus documentos'),
      ('licenses.manage',  'Cadastrar licenças, anexar documentos e enviar para revisão'),
      ('licenses.approve', 'Aprovar, recusar e revogar licenças'),
      ('media.manage',     'Enviar, importar e remover vídeos e legendas')
  `.execute(db);
  await sql`
    INSERT INTO role_permissions (role_id, permission_key)
    SELECT r.id, p.key FROM roles r JOIN permissions p
      ON (r.key = 'admin' AND p.key IN ('licenses.read', 'licenses.manage', 'licenses.approve', 'media.manage'))
      OR (r.key = 'support' AND p.key = 'licenses.read')
  `.execute(db);
  await sql`
    INSERT INTO system_settings (key, value, description) VALUES
      ('licenses.require_second_reviewer', 'true',
       'Exige que a licença seja aprovada por uma pessoa diferente de quem a cadastrou e enviou'),
      ('playback.max_concurrent_streams', '3',
       'Reproduções simultâneas por conta')
  `.execute(db);

  // ---------- Licenças ----------
  await sql`
    CREATE TYPE license_kind AS ENUM ('public_domain', 'creative_commons', 'contract', 'own_production')
  `.execute(db);
  await sql`
    CREATE TYPE license_status AS ENUM ('draft', 'in_review', 'approved', 'rejected', 'revoked')
  `.execute(db);
  await sql`
    CREATE TABLE licenses (
      id                uuid PRIMARY KEY DEFAULT uuidv7(),
      title_id          uuid NOT NULL REFERENCES titles (id) ON DELETE RESTRICT,
      kind              license_kind NOT NULL,
      cc_variant        text CHECK (cc_variant IN ('cc0', 'by', 'by-sa', 'by-nd', 'by-nc', 'by-nc-sa', 'by-nc-nd')),
      licensor          text NOT NULL CHECK (char_length(licensor) BETWEEN 1 AND 200),
      territories       text[] NOT NULL
                        CHECK (array_to_string(territories, ',') ~ '^(WW|[A-Z]{2})(,(WW|[A-Z]{2}))*$'),
      valid_from        date NOT NULL,
      valid_until       date CHECK (valid_until >= valid_from),
      allows_streaming  boolean NOT NULL DEFAULT true,
      attribution       text CHECK (char_length(attribution) <= 1000),
      source_url        text CHECK (source_url ~ '^https://' AND char_length(source_url) <= 2000),
      notes             text CHECK (char_length(notes) <= 5000),
      status            license_status NOT NULL DEFAULT 'draft',
      created_by        uuid REFERENCES users (id) ON DELETE SET NULL,
      submitted_by      uuid REFERENCES users (id) ON DELETE SET NULL,
      submitted_at      timestamptz,
      reviewed_by       uuid REFERENCES users (id) ON DELETE SET NULL,
      reviewed_at       timestamptz,
      review_note       text CHECK (char_length(review_note) <= 2000),
      revoked_by        uuid REFERENCES users (id) ON DELETE SET NULL,
      revoked_at        timestamptz,
      revoke_reason     text CHECK (char_length(revoke_reason) <= 2000),
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      CHECK ((kind = 'creative_commons') = (cc_variant IS NOT NULL)),
      CHECK (status <> 'revoked' OR (revoked_at IS NOT NULL AND revoke_reason IS NOT NULL)),
      CHECK (status NOT IN ('approved', 'rejected') OR reviewed_at IS NOT NULL)
    )
  `.execute(db);
  await sql`CREATE INDEX licenses_title_idx ON licenses (title_id, status)`.execute(db);
  await sql`
    CREATE TRIGGER licenses_set_updated_at BEFORE UPDATE ON licenses
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);

  await sql`
    CREATE TABLE license_documents (
      id            uuid PRIMARY KEY DEFAULT uuidv7(),
      license_id    uuid NOT NULL REFERENCES licenses (id) ON DELETE RESTRICT,
      storage_key   text NOT NULL UNIQUE,
      file_name     text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
      content_type  text NOT NULL,
      size_bytes    integer NOT NULL CHECK (size_bytes > 0),
      sha256        bytea NOT NULL CHECK (octet_length(sha256) = 32),
      uploaded_by   uuid REFERENCES users (id) ON DELETE SET NULL,
      created_at    timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE INDEX license_documents_license_idx ON license_documents (license_id)`.execute(
    db,
  );

  // ---------- Mídia ----------
  await sql`
    CREATE TYPE media_status AS ENUM ('uploading', 'queued', 'processing', 'ready', 'failed', 'archived')
  `.execute(db);
  await sql`
    CREATE TABLE media_assets (
      id                uuid PRIMARY KEY DEFAULT uuidv7(),
      title_id          uuid NOT NULL REFERENCES titles (id) ON DELETE RESTRICT,
      season_number     smallint CHECK (season_number BETWEEN 0 AND 500),
      episode_number    smallint CHECK (episode_number BETWEEN 0 AND 5000),
      status            media_status NOT NULL DEFAULT 'uploading',
      source            text NOT NULL CHECK (source IN ('upload', 'internet_archive')),
      source_ref        text CHECK (char_length(source_ref) <= 500),
      original_filename text CHECK (char_length(original_filename) <= 255),
      size_bytes        bigint CHECK (size_bytes > 0),
      sha256            bytea CHECK (octet_length(sha256) = 32),
      master_key        text NOT NULL UNIQUE,
      upload_id         text,
      duration_seconds  numeric(10, 3),
      width             integer,
      height            integer,
      has_audio         boolean,
      renditions        jsonb NOT NULL DEFAULT '[]',
      package_prefix    text,
      poster_key        text,
      progress          smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
      error             text CHECK (char_length(error) <= 2000),
      created_by        uuid REFERENCES users (id) ON DELETE SET NULL,
      created_at        timestamptz NOT NULL DEFAULT now(),
      updated_at        timestamptz NOT NULL DEFAULT now(),
      ready_at          timestamptz,
      CHECK ((season_number IS NULL) = (episode_number IS NULL)),
      CHECK (status <> 'ready' OR (package_prefix IS NOT NULL AND duration_seconds > 0))
    )
  `.execute(db);
  // Uma única versão pronta por filme ou episódio; a anterior é arquivada ao publicar a nova.
  await sql`
    CREATE UNIQUE INDEX media_assets_one_ready_idx
      ON media_assets (title_id, season_number, episode_number) NULLS NOT DISTINCT
      WHERE status = 'ready'
  `.execute(db);
  await sql`CREATE INDEX media_assets_title_idx ON media_assets (title_id, status)`.execute(db);
  await sql`
    CREATE TRIGGER media_assets_set_updated_at BEFORE UPDATE ON media_assets
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);

  await sql`
    CREATE TABLE media_upload_parts (
      asset_id     uuid NOT NULL REFERENCES media_assets (id) ON DELETE CASCADE,
      part_number  integer NOT NULL CHECK (part_number BETWEEN 1 AND 10000),
      etag         text NOT NULL,
      size_bytes   integer NOT NULL CHECK (size_bytes > 0),
      PRIMARY KEY (asset_id, part_number)
    )
  `.execute(db);

  await sql`
    CREATE TABLE text_tracks (
      id              uuid PRIMARY KEY DEFAULT uuidv7(),
      media_asset_id  uuid NOT NULL REFERENCES media_assets (id) ON DELETE CASCADE,
      language        text NOT NULL CHECK (language ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
      label           text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
      storage_key     text NOT NULL UNIQUE,
      created_by      uuid REFERENCES users (id) ON DELETE SET NULL,
      created_at      timestamptz NOT NULL DEFAULT now(),
      UNIQUE (media_asset_id, language)
    )
  `.execute(db);

  // ---------- Reprodução ----------
  await sql`
    CREATE TABLE playback_sessions (
      id                 uuid PRIMARY KEY DEFAULT uuidv7(),
      user_id            uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      profile_id         uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      auth_session_id    uuid REFERENCES sessions (id) ON DELETE SET NULL,
      media_asset_id     uuid NOT NULL REFERENCES media_assets (id) ON DELETE CASCADE,
      license_id         uuid NOT NULL REFERENCES licenses (id) ON DELETE RESTRICT,
      title_id           uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      season_number      smallint,
      episode_number     smallint,
      started_at         timestamptz NOT NULL DEFAULT now(),
      last_heartbeat_at  timestamptz NOT NULL DEFAULT now(),
      ended_at           timestamptz,
      end_reason         text CHECK (end_reason IN ('stopped', 'expired', 'license_revoked', 'replaced', 'account'))
    )
  `.execute(db);
  await sql`
    CREATE INDEX playback_sessions_active_idx ON playback_sessions (user_id, last_heartbeat_at)
      WHERE ended_at IS NULL
  `.execute(db);
  await sql`
    CREATE INDEX playback_sessions_license_idx ON playback_sessions (license_id) WHERE ended_at IS NULL
  `.execute(db);
  await sql`CREATE INDEX playback_sessions_ended_idx ON playback_sessions (ended_at)`.execute(db);

  await sql`
    CREATE TABLE playback_progress (
      id                uuid PRIMARY KEY DEFAULT uuidv7(),
      profile_id        uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      title_id          uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      season_number     smallint,
      episode_number    smallint,
      position_seconds  numeric(10, 3) NOT NULL CHECK (position_seconds >= 0),
      duration_seconds  numeric(10, 3) NOT NULL CHECK (duration_seconds > 0),
      completed         boolean NOT NULL DEFAULT false,
      updated_at        timestamptz NOT NULL DEFAULT now(),
      UNIQUE NULLS NOT DISTINCT (profile_id, title_id, season_number, episode_number)
    )
  `.execute(db);
  await sql`
    CREATE INDEX playback_progress_recent_idx ON playback_progress (profile_id, updated_at DESC)
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS playback_progress`.execute(db);
  await sql`DROP TABLE IF EXISTS playback_sessions`.execute(db);
  await sql`DROP TABLE IF EXISTS text_tracks`.execute(db);
  await sql`DROP TABLE IF EXISTS media_upload_parts`.execute(db);
  await sql`DROP TABLE IF EXISTS media_assets`.execute(db);
  await sql`DROP TYPE IF EXISTS media_status`.execute(db);
  await sql`DROP TABLE IF EXISTS license_documents`.execute(db);
  await sql`DROP TABLE IF EXISTS licenses`.execute(db);
  await sql`DROP TYPE IF EXISTS license_status`.execute(db);
  await sql`DROP TYPE IF EXISTS license_kind`.execute(db);
  await sql`
    DELETE FROM system_settings
    WHERE key IN ('licenses.require_second_reviewer', 'playback.max_concurrent_streams')
  `.execute(db);
  await sql`
    DELETE FROM permissions
    WHERE key IN ('licenses.read', 'licenses.manage', 'licenses.approve', 'media.manage')
  `.execute(db);
  // Objetos no S3 não são apagados pela migration: remova o bucket manualmente, se for o caso.
}
