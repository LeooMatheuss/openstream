import { sql, type Kysely } from 'kysely';

/**
 * Fase 14 (P4): player avançado (ADR 0039).
 * - Faixas de áudio de cada vídeo (até 8, as que vêm no arquivo enviado), com idioma e rótulo.
 * - Marcações de abertura, recapitulação e créditos por vídeo (definidas no painel).
 * - Preferências do perfil: áudio (idioma original ou um idioma), legenda (desligada, automática ou
 *   sempre num idioma) e reprodução automática do próximo episódio.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE media_audio_tracks (
      id              uuid PRIMARY KEY DEFAULT uuidv7(),
      media_asset_id  uuid NOT NULL REFERENCES media_assets (id) ON DELETE CASCADE,
      position        smallint NOT NULL CHECK (position BETWEEN 0 AND 7),
      language        text NOT NULL CHECK (language ~ '^([a-z]{2,3}(-[A-Z]{2})?|und)$'),
      label           text CHECK (char_length(label) BETWEEN 1 AND 60),
      channels        smallint,
      is_default      boolean NOT NULL DEFAULT false,
      updated_at      timestamptz NOT NULL DEFAULT now(),
      UNIQUE (media_asset_id, position)
    )
  `.execute(db);
  // Vídeos já processados têm uma faixa: a do idioma original do título, quando ele é conhecido.
  await sql`
    INSERT INTO media_audio_tracks (media_asset_id, position, language, is_default)
    SELECT a.id, 0,
           CASE WHEN t.original_language ~ '^[a-z]{2,3}$' THEN t.original_language ELSE 'und' END,
           true
    FROM media_assets a JOIN titles t ON t.id = a.title_id
    WHERE a.has_audio IS TRUE
  `.execute(db);

  // Reprocessar cria uma versão nova que usa o mesmo original: a chave deixa de ser única.
  await sql`ALTER TABLE media_assets DROP CONSTRAINT media_assets_master_key_key`.execute(db);
  await sql`CREATE INDEX media_assets_master_key_idx ON media_assets (master_key)`.execute(db);

  await sql`CREATE TYPE media_marker_kind AS ENUM ('intro', 'recap', 'credits')`.execute(db);
  await sql`
    CREATE TABLE media_markers (
      media_asset_id  uuid NOT NULL REFERENCES media_assets (id) ON DELETE CASCADE,
      kind            media_marker_kind NOT NULL,
      start_seconds   numeric(9, 3) NOT NULL CHECK (start_seconds >= 0),
      end_seconds     numeric(9, 3) NOT NULL,
      updated_by      uuid REFERENCES users (id) ON DELETE SET NULL,
      updated_at      timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (media_asset_id, kind),
      CHECK (end_seconds > start_seconds)
    )
  `.execute(db);

  await sql`CREATE TYPE subtitle_mode AS ENUM ('off', 'auto', 'always')`.execute(db);
  await sql`
    ALTER TABLE profiles
      ADD COLUMN audio_language text CHECK (audio_language ~ '^[a-z]{2,3}$'),
      ADD COLUMN subtitle_mode subtitle_mode NOT NULL DEFAULT 'auto',
      ADD COLUMN subtitle_language text CHECK (subtitle_language ~ '^[a-z]{2,3}$'),
      ADD COLUMN autoplay_next boolean NOT NULL DEFAULT true
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE profiles
      DROP COLUMN IF EXISTS autoplay_next,
      DROP COLUMN IF EXISTS subtitle_language,
      DROP COLUMN IF EXISTS subtitle_mode,
      DROP COLUMN IF EXISTS audio_language
  `.execute(db);
  await sql`DROP TYPE IF EXISTS subtitle_mode`.execute(db);
  await sql`DROP TABLE IF EXISTS media_markers`.execute(db);
  await sql`DROP TYPE IF EXISTS media_marker_kind`.execute(db);
  await sql`DROP TABLE IF EXISTS media_audio_tracks`.execute(db);
  // Versões que dividem o original: só a mais recente fica com a chave; as outras ganham um sufixo
  // (a limpeza delas não apaga o original da que continua em uso).
  await sql`
    UPDATE media_assets a SET master_key = a.master_key || '#' || a.id
    WHERE EXISTS (
      SELECT 1 FROM media_assets b
      WHERE b.master_key = a.master_key AND (b.created_at, b.id) > (a.created_at, a.id)
    )
  `.execute(db);
  await sql`DROP INDEX IF EXISTS media_assets_master_key_idx`.execute(db);
  await sql`ALTER TABLE media_assets ADD CONSTRAINT media_assets_master_key_key UNIQUE (master_key)`.execute(
    db,
  );
}
