import { sql, type Kysely } from 'kysely';

/**
 * Fase 2: catálogo (títulos, temporadas, episódios, pessoas, onde assistir), identificadores externos,
 * fila de tarefas, execuções de sincronização, revisão de correspondências e perfil ativo na sessão.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`.execute(db);

  // ---------- Perfil ativo na sessão ----------
  await sql`
    ALTER TABLE sessions
      ADD COLUMN active_profile_id uuid REFERENCES profiles (id) ON DELETE SET NULL
  `.execute(db);

  // ---------- Permissões ----------
  await sql`
    INSERT INTO permissions (key, description) VALUES
      ('catalog.read',   'Consultar o catálogo e as sincronizações no painel'),
      ('catalog.manage', 'Importar, ocultar e revisar títulos do catálogo')
  `.execute(db);
  await sql`
    INSERT INTO role_permissions (role_id, permission_key)
    SELECT r.id, p.key FROM roles r JOIN permissions p
      ON (r.key = 'admin' AND p.key IN ('catalog.read', 'catalog.manage'))
      OR (r.key = 'support' AND p.key = 'catalog.read')
  `.execute(db);

  // ---------- Fila de tarefas ----------
  await sql`CREATE TYPE job_status AS ENUM ('queued', 'running', 'succeeded', 'failed')`.execute(
    db,
  );
  await sql`
    CREATE TABLE jobs (
      id            uuid PRIMARY KEY DEFAULT uuidv7(),
      type          text NOT NULL CHECK (type ~ '^[a-z0-9_.-]+$'),
      payload       jsonb NOT NULL DEFAULT '{}',
      status        job_status NOT NULL DEFAULT 'queued',
      dedupe_key    text,
      run_at        timestamptz NOT NULL DEFAULT now(),
      locked_until  timestamptz,
      attempts      smallint NOT NULL DEFAULT 0,
      max_attempts  smallint NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
      last_error    text,
      created_at    timestamptz NOT NULL DEFAULT now(),
      finished_at   timestamptz
    )
  `.execute(db);
  await sql`CREATE UNIQUE INDEX jobs_dedupe_key ON jobs (dedupe_key)`.execute(db);
  await sql`CREATE INDEX jobs_ready_idx ON jobs (run_at) WHERE status = 'queued'`.execute(db);
  await sql`CREATE INDEX jobs_running_idx ON jobs (locked_until) WHERE status = 'running'`.execute(
    db,
  );
  await sql`CREATE INDEX jobs_finished_idx ON jobs (finished_at) WHERE finished_at IS NOT NULL`.execute(
    db,
  );

  // ---------- Catálogo ----------
  await sql`CREATE TYPE title_kind AS ENUM ('movie', 'series')`.execute(db);
  await sql`CREATE TYPE title_status AS ENUM ('published', 'hidden')`.execute(db);

  await sql`
    CREATE TABLE genres (
      id    integer PRIMARY KEY,
      name  text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80)
    )
  `.execute(db);

  await sql`
    CREATE TABLE titles (
      id                  uuid PRIMARY KEY DEFAULT uuidv7(),
      kind                title_kind NOT NULL,
      status              title_status NOT NULL DEFAULT 'published',
      hidden_reason       text CHECK (char_length(hidden_reason) <= 500),
      original_title      text NOT NULL CHECK (char_length(original_title) BETWEEN 1 AND 500),
      normalized_title    text NOT NULL,
      original_language   text CHECK (original_language ~ '^[a-z]{2,3}$'),
      release_date        date,
      -- Ano separado da data: acervos como o Internet Archive costumam informar só o ano.
      release_year        smallint CHECK (release_year BETWEEN 1870 AND 2100),
      end_date            date,
      runtime_minutes     smallint CHECK (runtime_minutes BETWEEN 0 AND 2000),
      maturity_rating_id  text REFERENCES maturity_ratings (id),
      series_status       text,
      season_count        smallint,
      episode_count       integer,
      popularity          real NOT NULL DEFAULT 0,
      vote_average        numeric(3, 1),
      vote_count          integer,
      poster_ref          text,
      backdrop_ref        text,
      last_synced_at      timestamptz,
      wikidata_checked_at timestamptz,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT titles_hidden_reason CHECK (status = 'hidden' OR hidden_reason IS NULL)
    )
  `.execute(db);
  await sql`CREATE INDEX titles_popularity_idx ON titles (popularity DESC) WHERE status = 'published'`.execute(
    db,
  );
  await sql`CREATE INDEX titles_release_idx ON titles (release_date DESC NULLS LAST) WHERE status = 'published'`.execute(
    db,
  );
  await sql`CREATE INDEX titles_normalized_trgm ON titles USING gin (normalized_title gin_trgm_ops)`.execute(
    db,
  );
  await sql`CREATE TRIGGER titles_updated_at BEFORE UPDATE ON titles FOR EACH ROW EXECUTE FUNCTION set_updated_at()`.execute(
    db,
  );

  await sql`
    CREATE TABLE title_localizations (
      title_id          uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      locale            text NOT NULL CHECK (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
      title             text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 500),
      normalized_title  text NOT NULL,
      overview          text CHECK (char_length(overview) <= 5000),
      tagline           text CHECK (char_length(tagline) <= 500),
      PRIMARY KEY (title_id, locale)
    )
  `.execute(db);
  await sql`CREATE INDEX title_localizations_trgm ON title_localizations USING gin (normalized_title gin_trgm_ops)`.execute(
    db,
  );

  await sql`
    CREATE TABLE title_external_ids (
      source       text NOT NULL CHECK (source IN ('tmdb', 'imdb', 'wikidata', 'internet_archive')),
      external_id  text NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 200),
      title_id     uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      metadata     jsonb NOT NULL DEFAULT '{}',
      created_at   timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (source, external_id)
    )
  `.execute(db);
  await sql`CREATE INDEX title_external_ids_title_idx ON title_external_ids (title_id)`.execute(db);

  await sql`
    CREATE TABLE title_genres (
      title_id  uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      genre_id  integer NOT NULL REFERENCES genres (id),
      PRIMARY KEY (title_id, genre_id)
    )
  `.execute(db);
  await sql`CREATE INDEX title_genres_genre_idx ON title_genres (genre_id)`.execute(db);

  await sql`
    CREATE TABLE seasons (
      id             uuid PRIMARY KEY DEFAULT uuidv7(),
      title_id       uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      season_number  smallint NOT NULL CHECK (season_number BETWEEN 0 AND 500),
      name           text,
      overview       text CHECK (char_length(overview) <= 5000),
      air_date       date,
      episode_count  smallint,
      poster_ref     text,
      UNIQUE (title_id, season_number)
    )
  `.execute(db);

  await sql`
    CREATE TABLE episodes (
      id               uuid PRIMARY KEY DEFAULT uuidv7(),
      season_id        uuid NOT NULL REFERENCES seasons (id) ON DELETE CASCADE,
      episode_number   smallint NOT NULL CHECK (episode_number BETWEEN 0 AND 5000),
      name             text,
      overview         text CHECK (char_length(overview) <= 5000),
      air_date         date,
      runtime_minutes  smallint CHECK (runtime_minutes BETWEEN 0 AND 2000),
      still_ref        text,
      UNIQUE (season_id, episode_number)
    )
  `.execute(db);

  await sql`
    CREATE TABLE people (
      id                    uuid PRIMARY KEY DEFAULT uuidv7(),
      tmdb_id               integer UNIQUE,
      name                  text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 300),
      known_for_department  text,
      profile_ref           text,
      updated_at            timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE TRIGGER people_updated_at BEFORE UPDATE ON people FOR EACH ROW EXECUTE FUNCTION set_updated_at()`.execute(
    db,
  );

  await sql`CREATE TYPE credit_kind AS ENUM ('cast', 'crew')`.execute(db);
  await sql`
    CREATE TABLE title_credits (
      id          uuid PRIMARY KEY DEFAULT uuidv7(),
      title_id    uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      person_id   uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      kind        credit_kind NOT NULL,
      character   text CHECK (char_length(character) <= 500),
      job         text CHECK (char_length(job) <= 100),
      sort_order  smallint NOT NULL DEFAULT 0
    )
  `.execute(db);
  await sql`CREATE INDEX title_credits_title_idx ON title_credits (title_id, kind, sort_order)`.execute(
    db,
  );
  await sql`CREATE INDEX title_credits_person_idx ON title_credits (person_id)`.execute(db);

  // ---------- Onde assistir ----------
  await sql`
    CREATE TABLE watch_providers (
      id                text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),
      name              text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
      logo_ref          text,
      display_priority  integer NOT NULL DEFAULT 1000
    )
  `.execute(db);
  await sql`
    INSERT INTO watch_providers (id, name, display_priority)
    VALUES ('internet-archive', 'Internet Archive', 0)
  `.execute(db);

  await sql`CREATE TYPE offer_type AS ENUM ('flatrate', 'free', 'ads', 'rent', 'buy')`.execute(db);
  await sql`
    CREATE TABLE title_offers (
      title_id     uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      provider_id  text NOT NULL REFERENCES watch_providers (id) ON UPDATE CASCADE,
      region       char(2) NOT NULL CHECK (region ~ '^[A-Z]{2}$'),
      type         offer_type NOT NULL,
      link         text NOT NULL CHECK (link ~ '^https://'),
      source       text NOT NULL CHECK (source IN ('tmdb', 'internet_archive')),
      external_ref text NOT NULL DEFAULT '',
      updated_at   timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (title_id, provider_id, region, type, external_ref)
    )
  `.execute(db);
  await sql`CREATE INDEX title_offers_provider_idx ON title_offers (provider_id, region)`.execute(
    db,
  );

  // ---------- Sincronização e revisão ----------
  await sql`CREATE TYPE sync_run_status AS ENUM ('running', 'succeeded', 'failed')`.execute(db);
  await sql`
    CREATE TABLE sync_runs (
      id            uuid PRIMARY KEY DEFAULT uuidv7(),
      kind          text NOT NULL,
      status        sync_run_status NOT NULL DEFAULT 'running',
      triggered_by  uuid REFERENCES users (id) ON DELETE SET NULL,
      started_at    timestamptz NOT NULL DEFAULT now(),
      finished_at   timestamptz,
      stats         jsonb NOT NULL DEFAULT '{}',
      error         text
    )
  `.execute(db);
  await sql`CREATE INDEX sync_runs_started_idx ON sync_runs (started_at DESC)`.execute(db);

  await sql`CREATE TYPE match_status AS ENUM ('pending', 'accepted', 'rejected', 'created')`.execute(
    db,
  );
  await sql`
    CREATE TABLE match_candidates (
      id                  uuid PRIMARY KEY DEFAULT uuidv7(),
      source              text NOT NULL CHECK (source IN ('internet_archive')),
      external_id         text NOT NULL,
      source_data         jsonb NOT NULL,
      suggested_title_id  uuid REFERENCES titles (id) ON DELETE SET NULL,
      score               real,
      status              match_status NOT NULL DEFAULT 'pending',
      resolved_title_id   uuid REFERENCES titles (id) ON DELETE SET NULL,
      reviewed_by         uuid REFERENCES users (id) ON DELETE SET NULL,
      reviewed_at         timestamptz,
      created_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (source, external_id)
    )
  `.execute(db);
  await sql`CREATE INDEX match_candidates_pending_idx ON match_candidates (created_at) WHERE status = 'pending'`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS match_candidates`.execute(db);
  await sql`DROP TYPE IF EXISTS match_status`.execute(db);
  await sql`DROP TABLE IF EXISTS sync_runs`.execute(db);
  await sql`DROP TYPE IF EXISTS sync_run_status`.execute(db);
  await sql`DROP TABLE IF EXISTS title_offers`.execute(db);
  await sql`DROP TYPE IF EXISTS offer_type`.execute(db);
  await sql`DROP TABLE IF EXISTS watch_providers`.execute(db);
  await sql`DROP TABLE IF EXISTS title_credits`.execute(db);
  await sql`DROP TYPE IF EXISTS credit_kind`.execute(db);
  await sql`DROP TABLE IF EXISTS people`.execute(db);
  await sql`DROP TABLE IF EXISTS episodes`.execute(db);
  await sql`DROP TABLE IF EXISTS seasons`.execute(db);
  await sql`DROP TABLE IF EXISTS title_genres`.execute(db);
  await sql`DROP TABLE IF EXISTS title_external_ids`.execute(db);
  await sql`DROP TABLE IF EXISTS title_localizations`.execute(db);
  await sql`DROP TABLE IF EXISTS titles`.execute(db);
  await sql`DROP TABLE IF EXISTS genres`.execute(db);
  await sql`DROP TYPE IF EXISTS title_status`.execute(db);
  await sql`DROP TYPE IF EXISTS title_kind`.execute(db);
  await sql`DROP TABLE IF EXISTS jobs`.execute(db);
  await sql`DROP TYPE IF EXISTS job_status`.execute(db);
  await sql`DELETE FROM permissions WHERE key IN ('catalog.read', 'catalog.manage')`.execute(db);
  await sql`ALTER TABLE sessions DROP COLUMN IF EXISTS active_profile_id`.execute(db);
  // pg_trgm permanece: outras bases podem depender da extensão.
}
