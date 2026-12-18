import { sql, type Kysely } from 'kysely';

/**
 * Fase 11 (P1): catálogo ampliado (ADR 0035). Anime e formato nos títulos, coleções do TMDB,
 * produtoras, países, idiomas, palavras-chave, tags, trailers, relações entre títulos e franquias com
 * três ordens.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // ---------- Coleções (sagas de filmes do TMDB) ----------
  await sql`
    CREATE TABLE collections (
      id            uuid PRIMARY KEY DEFAULT uuidv7(),
      tmdb_id       integer UNIQUE,
      poster_ref    text,
      backdrop_ref  text,
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE TRIGGER collections_updated_at BEFORE UPDATE ON collections FOR EACH ROW EXECUTE FUNCTION set_updated_at()`.execute(
    db,
  );
  await sql`
    CREATE TABLE collection_localizations (
      collection_id  uuid NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
      locale         text NOT NULL CHECK (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
      name           text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 300),
      overview       text CHECK (char_length(overview) <= 5000),
      PRIMARY KEY (collection_id, locale)
    )
  `.execute(db);

  // ---------- Títulos: anime, formato, coleção e palavras-chave ----------
  // O tipo (movie/series) continua dizendo a estrutura; anime e formato são atributos (ADR 0035).
  await sql`
    ALTER TABLE titles
      ADD COLUMN is_anime boolean NOT NULL DEFAULT false,
      ADD COLUMN format text,
      ADD COLUMN collection_id uuid REFERENCES collections (id) ON DELETE SET NULL,
      ADD COLUMN keywords text[] NOT NULL DEFAULT '{}',
      ADD CONSTRAINT titles_format_check CHECK (
        format IS NULL
        OR (kind = 'series' AND format IN ('tv', 'tv_short', 'ova', 'ona', 'special'))
        OR (kind = 'movie' AND format IN ('movie', 'short', 'ova', 'ona', 'special'))
      ),
      ADD CONSTRAINT titles_keywords_check CHECK (cardinality(keywords) <= 100)
  `.execute(db);
  await sql`CREATE INDEX titles_collection_idx ON titles (collection_id) WHERE collection_id IS NOT NULL`.execute(
    db,
  );
  await sql`CREATE INDEX titles_anime_idx ON titles (popularity DESC) WHERE is_anime AND status = 'published'`.execute(
    db,
  );

  // ---------- Empresas, países e idiomas ----------
  await sql`
    CREATE TABLE companies (
      id              uuid PRIMARY KEY DEFAULT uuidv7(),
      tmdb_id         integer UNIQUE,
      name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 300),
      logo_ref        text,
      origin_country  char(2) CHECK (origin_country ~ '^[A-Z]{2}$'),
      updated_at      timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE TRIGGER companies_updated_at BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION set_updated_at()`.execute(
    db,
  );
  await sql`
    CREATE TABLE title_companies (
      title_id    uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      company_id  uuid NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
      role        text NOT NULL CHECK (role IN ('production', 'animation_studio')),
      sort_order  smallint NOT NULL DEFAULT 0,
      PRIMARY KEY (title_id, company_id, role)
    )
  `.execute(db);
  await sql`CREATE INDEX title_companies_company_idx ON title_companies (company_id)`.execute(db);

  await sql`
    CREATE TABLE title_countries (
      title_id  uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      country   char(2) NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
      role      text NOT NULL CHECK (role IN ('production', 'origin')),
      PRIMARY KEY (title_id, country, role)
    )
  `.execute(db);
  await sql`CREATE INDEX title_countries_country_idx ON title_countries (country)`.execute(db);

  // Idiomas falados na obra; o idioma original continua em titles.original_language.
  await sql`
    CREATE TABLE title_languages (
      title_id  uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      language  text NOT NULL CHECK (language ~ '^[a-z]{2,3}$'),
      PRIMARY KEY (title_id, language)
    )
  `.execute(db);
  await sql`CREATE INDEX title_languages_language_idx ON title_languages (language)`.execute(db);

  // ---------- Tags ----------
  await sql`
    CREATE TABLE tags (
      id          uuid PRIMARY KEY DEFAULT uuidv7(),
      slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
      kind        text NOT NULL CHECK (kind IN ('theme', 'demographic', 'editorial')),
      created_at  timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`
    CREATE TABLE tag_localizations (
      tag_id  uuid NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
      locale  text NOT NULL CHECK (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
      name    text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
      PRIMARY KEY (tag_id, locale)
    )
  `.execute(db);
  await sql`
    CREATE TABLE title_tags (
      title_id    uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      tag_id      uuid NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
      source      text NOT NULL CHECK (source IN ('admin', 'anilist')),
      created_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (title_id, tag_id)
    )
  `.execute(db);
  await sql`CREATE INDEX title_tags_tag_idx ON title_tags (tag_id)`.execute(db);

  // ---------- Trailers (ADR 0036) ----------
  await sql`
    CREATE TABLE title_videos (
      id            uuid PRIMARY KEY DEFAULT uuidv7(),
      title_id      uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      site          text NOT NULL CHECK (site IN ('youtube', 'vimeo')),
      video_key     text NOT NULL CHECK (video_key ~ '^[A-Za-z0-9_-]{1,64}$'),
      type          text NOT NULL CHECK (type IN ('trailer', 'teaser')),
      name          text CHECK (char_length(name) <= 300),
      language      text CHECK (language ~ '^[a-z]{2,3}$'),
      published_at  timestamptz,
      sort_order    smallint NOT NULL DEFAULT 0,
      UNIQUE (title_id, site, video_key)
    )
  `.execute(db);
  await sql`CREATE INDEX title_videos_title_idx ON title_videos (title_id, sort_order)`.execute(db);

  // ---------- Relações entre títulos ----------
  // Uma linha (A, B, r) diz "B é r de A". Só as direções canônicas são gravadas; a inversa
  // (prequela, história principal, obra completa) é derivada na leitura. Um par tem uma relação só.
  await sql`
    CREATE TABLE title_relations (
      from_title_id  uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      to_title_id    uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      relation       text NOT NULL
        CHECK (relation IN ('sequel', 'spin_off', 'side_story', 'summary', 'alternative_version')),
      source         text NOT NULL CHECK (source IN ('admin', 'anilist')),
      created_by     uuid REFERENCES users (id) ON DELETE SET NULL,
      created_at     timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (from_title_id, to_title_id),
      CHECK (from_title_id <> to_title_id)
    )
  `.execute(db);
  await sql`
    CREATE UNIQUE INDEX title_relations_pair_unique
      ON title_relations (LEAST(from_title_id, to_title_id), GREATEST(from_title_id, to_title_id))
  `.execute(db);
  await sql`CREATE INDEX title_relations_to_idx ON title_relations (to_title_id)`.execute(db);

  // ---------- Franquias ----------
  await sql`
    CREATE TABLE franchises (
      id          uuid PRIMARY KEY DEFAULT uuidv7(),
      slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 120),
      name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
      overview    text CHECK (char_length(overview) <= 5000),
      created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE TRIGGER franchises_updated_at BEFORE UPDATE ON franchises FOR EACH ROW EXECUTE FUNCTION set_updated_at()`.execute(
    db,
  );
  // A lista de uma franquia é sempre regravada inteira, então as posições podem ser únicas sem
  // restrição adiável.
  await sql`
    CREATE TABLE franchise_titles (
      franchise_id         uuid NOT NULL REFERENCES franchises (id) ON DELETE CASCADE,
      title_id             uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      release_order        smallint NOT NULL CHECK (release_order >= 1),
      chronological_order  smallint NOT NULL CHECK (chronological_order >= 1),
      recommended_order    smallint CHECK (recommended_order >= 1),
      note                 text CHECK (char_length(note) <= 300),
      PRIMARY KEY (franchise_id, title_id),
      UNIQUE (franchise_id, release_order),
      UNIQUE (franchise_id, chronological_order),
      UNIQUE (franchise_id, recommended_order)
    )
  `.execute(db);
  await sql`CREATE INDEX franchise_titles_title_idx ON franchise_titles (title_id)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE franchise_titles, franchises`.execute(db);
  await sql`DROP TABLE title_relations`.execute(db);
  await sql`DROP TABLE title_videos`.execute(db);
  await sql`DROP TABLE title_tags, tag_localizations, tags`.execute(db);
  await sql`DROP TABLE title_languages, title_countries, title_companies, companies`.execute(db);
  await sql`DROP INDEX titles_anime_idx, titles_collection_idx`.execute(db);
  await sql`
    ALTER TABLE titles
      DROP CONSTRAINT titles_keywords_check,
      DROP CONSTRAINT titles_format_check,
      DROP COLUMN keywords,
      DROP COLUMN collection_id,
      DROP COLUMN format,
      DROP COLUMN is_anime
  `.execute(db);
  await sql`DROP TABLE collection_localizations, collections`.execute(db);
}
