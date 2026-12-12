import { sql, type Kysely } from 'kysely';

/**
 * Fase 4: lista, avaliações e buscas recentes por perfil; progresso pode ser tirado de
 * "Continuar assistindo" sem sair do histórico. Tudo é apagado com o perfil ou a conta.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE profile_list_items (
      profile_id  uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      title_id    uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      added_at    timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (profile_id, title_id)
    )
  `.execute(db);
  await sql`CREATE INDEX profile_list_items_recent_idx ON profile_list_items (profile_id, added_at DESC)`.execute(
    db,
  );

  await sql`
    CREATE TABLE title_ratings (
      profile_id  uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      title_id    uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      rating      smallint NOT NULL CHECK (rating IN (-1, 1)),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (profile_id, title_id)
    )
  `.execute(db);

  await sql`
    CREATE TABLE search_history (
      id           uuid PRIMARY KEY DEFAULT uuidv7(),
      profile_id   uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      query        text NOT NULL CHECK (char_length(query) BETWEEN 1 AND 200),
      normalized   text NOT NULL,
      searched_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (profile_id, normalized)
    )
  `.execute(db);
  await sql`CREATE INDEX search_history_recent_idx ON search_history (profile_id, searched_at DESC)`.execute(
    db,
  );
  await sql`CREATE INDEX search_history_age_idx ON search_history (searched_at)`.execute(db);

  await sql`ALTER TABLE playback_progress ADD COLUMN dismissed_at timestamptz`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE playback_progress DROP COLUMN IF EXISTS dismissed_at`.execute(db);
  await sql`DROP TABLE IF EXISTS search_history`.execute(db);
  await sql`DROP TABLE IF EXISTS title_ratings`.execute(db);
  await sql`DROP TABLE IF EXISTS profile_list_items`.execute(db);
}
