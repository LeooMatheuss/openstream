import { sql, type Kysely } from 'kysely';

/**
 * Fase 12 (P2): animes com o AniList (ADR 0037). Liga títulos do catálogo a obras do AniList
 * (uma série do TMDB pode ter várias, uma por temporada), guarda temporada de lançamento, nomes
 * alternativos, estúdios, personagens com as vozes e as relações vistas no AniList. Os ids do
 * MyAnimeList e do Kitsu ficam só como ids externos.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // ---------- Ids externos e revisão ----------
  await sql`
    ALTER TABLE title_external_ids
      DROP CONSTRAINT title_external_ids_source_check,
      ADD CONSTRAINT title_external_ids_source_check
        CHECK (source IN ('tmdb', 'imdb', 'wikidata', 'internet_archive', 'anilist', 'mal', 'kitsu'))
  `.execute(db);
  await sql`
    ALTER TABLE match_candidates
      DROP CONSTRAINT match_candidates_source_check,
      ADD CONSTRAINT match_candidates_source_check
        CHECK (source IN ('internet_archive', 'anilist'))
  `.execute(db);

  // ---------- Títulos ----------
  await sql`
    ALTER TABLE titles
      ADD COLUMN anime_season        text CHECK (anime_season IN ('winter', 'spring', 'summer', 'fall')),
      ADD COLUMN anime_season_year   smallint CHECK (anime_season_year BETWEEN 1900 AND 2100),
      ADD COLUMN alternative_titles  text[] NOT NULL DEFAULT '{}',
      ADD COLUMN anilist_checked_at  timestamptz,
      ADD COLUMN attributes_curated  boolean NOT NULL DEFAULT false,
      ADD COLUMN tags_curated        boolean NOT NULL DEFAULT false,
      ADD CONSTRAINT titles_anime_season_pair_check
        CHECK ((anime_season IS NULL) = (anime_season_year IS NULL)),
      ADD CONSTRAINT titles_alternative_titles_check
        CHECK (cardinality(alternative_titles) <= 50)
  `.execute(db);
  // Títulos de anime ainda sem verificação no AniList (a tarefa de ligação percorre estes).
  await sql`CREATE INDEX titles_anilist_pending_idx ON titles (popularity DESC) WHERE is_anime AND anilist_checked_at IS NULL`.execute(
    db,
  );

  await sql`ALTER TABLE companies ADD COLUMN anilist_id integer UNIQUE CHECK (anilist_id > 0)`.execute(
    db,
  );
  await sql`ALTER TABLE people ADD COLUMN anilist_id integer UNIQUE CHECK (anilist_id > 0)`.execute(
    db,
  );

  // ---------- Obras do AniList ligadas a títulos ----------
  await sql`
    CREATE TABLE anime_media (
      anilist_id     integer PRIMARY KEY CHECK (anilist_id > 0),
      title_id       uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      season_number  smallint CHECK (season_number BETWEEN 0 AND 500),
      is_main        boolean NOT NULL DEFAULT false,
      mal_id         integer CHECK (mal_id > 0),
      format         text NOT NULL
                     CHECK (format IN ('TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC')),
      status         text CHECK (status IN ('FINISHED', 'RELEASING', 'NOT_YET_RELEASED', 'CANCELLED', 'HIATUS')),
      season         text CHECK (season IN ('winter', 'spring', 'summer', 'fall')),
      season_year    smallint CHECK (season_year BETWEEN 1900 AND 2100),
      start_date     date,
      episodes       smallint CHECK (episodes BETWEEN 0 AND 5000),
      title_romaji   text CHECK (char_length(title_romaji) <= 500),
      title_english  text CHECK (char_length(title_english) <= 500),
      title_native   text CHECK (char_length(title_native) <= 500),
      link_method    text NOT NULL CHECK (link_method IN ('admin', 'wikidata', 'search', 'sequel')),
      score          real,
      linked_by      uuid REFERENCES users (id) ON DELETE SET NULL,
      linked_at      timestamptz NOT NULL DEFAULT now(),
      fetched_at     timestamptz
    )
  `.execute(db);
  await sql`CREATE INDEX anime_media_title_idx ON anime_media (title_id, season_number)`.execute(
    db,
  );
  await sql`CREATE UNIQUE INDEX anime_media_main_unique ON anime_media (title_id) WHERE is_main`.execute(
    db,
  );
  await sql`CREATE INDEX anime_media_fetched_idx ON anime_media (fetched_at NULLS FIRST)`.execute(
    db,
  );

  // Relações vistas no AniList (só entre animes). Servem para relacionar títulos do catálogo e
  // para mostrar no painel as obras que ainda não estão em nenhum título.
  await sql`
    CREATE TABLE anime_media_relations (
      anilist_id          integer NOT NULL REFERENCES anime_media (anilist_id) ON DELETE CASCADE,
      related_anilist_id  integer NOT NULL CHECK (related_anilist_id > 0),
      relation            text NOT NULL CHECK (relation IN ('SEQUEL', 'PREQUEL', 'SIDE_STORY', 'PARENT', 'SPIN_OFF', 'SUMMARY', 'ALTERNATIVE', 'COMPILATION')),
      related_format      text NOT NULL
                          CHECK (related_format IN ('TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC')),
      related_title       text NOT NULL CHECK (char_length(related_title) BETWEEN 1 AND 500),
      related_year        smallint,
      PRIMARY KEY (anilist_id, related_anilist_id),
      CHECK (anilist_id <> related_anilist_id)
    )
  `.execute(db);
  await sql`CREATE INDEX anime_media_relations_related_idx ON anime_media_relations (related_anilist_id)`.execute(
    db,
  );

  // ---------- Vozes (personagens e dubladores) ----------
  await sql`
    CREATE TABLE title_voice_credits (
      id                uuid PRIMARY KEY DEFAULT uuidv7(),
      title_id          uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      person_id         uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      language          text NOT NULL CHECK (language IN ('ja', 'pt')),
      character_name    text NOT NULL CHECK (char_length(character_name) BETWEEN 1 AND 300),
      character_native  text CHECK (char_length(character_native) <= 300),
      character_role    text NOT NULL CHECK (character_role IN ('main', 'supporting', 'background')),
      sort_order        smallint NOT NULL DEFAULT 0,
      UNIQUE (title_id, person_id, language, character_name)
    )
  `.execute(db);
  await sql`CREATE INDEX title_voice_credits_title_idx ON title_voice_credits (title_id, sort_order)`.execute(
    db,
  );
  await sql`CREATE INDEX title_voice_credits_person_idx ON title_voice_credits (person_id)`.execute(
    db,
  );

  // ---------- Relações removidas pela curadoria ----------
  // Uma relação removida no painel não volta na próxima atualização do AniList (ADR 0037).
  await sql`
    CREATE TABLE title_relation_dismissals (
      title_a       uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      title_b       uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      dismissed_by  uuid REFERENCES users (id) ON DELETE SET NULL,
      created_at    timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (title_a, title_b),
      CHECK (title_a < title_b)
    )
  `.execute(db);
  await sql`CREATE INDEX title_relation_dismissals_b_idx ON title_relation_dismissals (title_b)`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE title_relation_dismissals, title_voice_credits, anime_media_relations, anime_media`.execute(
    db,
  );
  await sql`ALTER TABLE people DROP COLUMN anilist_id`.execute(db);
  await sql`ALTER TABLE companies DROP COLUMN anilist_id`.execute(db);
  await sql`DROP INDEX titles_anilist_pending_idx`.execute(db);
  await sql`
    ALTER TABLE titles
      DROP CONSTRAINT titles_alternative_titles_check,
      DROP CONSTRAINT titles_anime_season_pair_check,
      DROP COLUMN tags_curated,
      DROP COLUMN attributes_curated,
      DROP COLUMN anilist_checked_at,
      DROP COLUMN alternative_titles,
      DROP COLUMN anime_season_year,
      DROP COLUMN anime_season
  `.execute(db);
  // Revisões e ids que só existem com o AniList saem antes de as restrições voltarem.
  await sql`DELETE FROM match_candidates WHERE source = 'anilist'`.execute(db);
  await sql`
    ALTER TABLE match_candidates
      DROP CONSTRAINT match_candidates_source_check,
      ADD CONSTRAINT match_candidates_source_check CHECK (source IN ('internet_archive'))
  `.execute(db);
  await sql`DELETE FROM title_external_ids WHERE source IN ('anilist', 'mal', 'kitsu')`.execute(db);
  await sql`
    ALTER TABLE title_external_ids
      DROP CONSTRAINT title_external_ids_source_check,
      ADD CONSTRAINT title_external_ids_source_check
        CHECK (source IN ('tmdb', 'imdb', 'wikidata', 'internet_archive'))
  `.execute(db);
}
