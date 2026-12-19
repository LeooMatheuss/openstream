import { sql, type Kysely } from 'kysely';

/**
 * Fase 15 (P5): recomendações v2 (ADR 0040).
 * - Consentimento por perfil para usar sinais de navegação (desligado por padrão; nunca em perfil
 *   infantil) e os próprios sinais, agregados por dia e guardados por 90 dias.
 * - Avaliação "amei" (2) e "não me interessa" (tira o título das recomendações sem ser "não gostei").
 * - Recomendações pré-calculadas por perfil, com o motivo, e a marcação de "desatualizada".
 * - Títulos excluídos das recomendações pelo painel; pesos editáveis (configuração).
 * - Origem da reprodução (fileira da home), só para totais agregados.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE profiles
      ADD COLUMN browse_signals_enabled boolean NOT NULL DEFAULT false,
      ADD COLUMN browse_signals_consent_at timestamptz,
      ADD COLUMN recs_stale_at timestamptz,
      ADD COLUMN recs_computed_at timestamptz,
      ADD CONSTRAINT profiles_kids_no_browse_signals
        CHECK (NOT (is_kids AND browse_signals_enabled))
  `.execute(db);
  await sql`CREATE INDEX profiles_recs_stale_idx ON profiles (recs_stale_at) WHERE recs_stale_at IS NOT NULL`.execute(
    db,
  );

  await sql`CREATE TYPE browse_signal_kind AS ENUM ('view', 'trailer', 'search_click')`.execute(db);
  await sql`
    CREATE TABLE profile_browse_signals (
      profile_id  uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      title_id    uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      kind        browse_signal_kind NOT NULL,
      day         date NOT NULL DEFAULT current_date,
      count       smallint NOT NULL DEFAULT 1 CHECK (count BETWEEN 1 AND 100),
      last_at     timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (profile_id, title_id, kind, day)
    )
  `.execute(db);
  await sql`CREATE INDEX profile_browse_signals_day_idx ON profile_browse_signals (day)`.execute(
    db,
  );

  await sql`ALTER TABLE title_ratings DROP CONSTRAINT title_ratings_rating_check`.execute(db);
  await sql`
    ALTER TABLE title_ratings ADD CONSTRAINT title_ratings_rating_check CHECK (rating IN (-1, 1, 2))
  `.execute(db);

  await sql`
    CREATE TABLE profile_not_interested (
      profile_id  uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      title_id    uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      created_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (profile_id, title_id)
    )
  `.execute(db);

  await sql`
    CREATE TYPE recommendation_reason AS ENUM (
      'loved', 'liked', 'watched', 'listed', 'viewed', 'person', 'studio', 'franchise', 'collection'
    )
  `.execute(db);
  await sql`
    CREATE TABLE profile_recommendations (
      profile_id   uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
      title_id     uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      rank         smallint NOT NULL CHECK (rank >= 1),
      score        real NOT NULL,
      is_new       boolean NOT NULL DEFAULT false,
      reason_kind  recommendation_reason,
      reason_ref   text,
      computed_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (profile_id, title_id),
      UNIQUE (profile_id, rank),
      CHECK ((reason_kind IS NULL) = (reason_ref IS NULL))
    )
  `.execute(db);

  await sql`
    CREATE TABLE recommendation_exclusions (
      title_id    uuid PRIMARY KEY REFERENCES titles (id) ON DELETE CASCADE,
      reason      text CHECK (char_length(reason) <= 300),
      created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);

  await sql`
    ALTER TABLE playback_sessions
      ADD COLUMN origin text CHECK (origin ~ '^[a-z0-9_-]{1,40}$')
  `.execute(db);

  await sql`
    INSERT INTO permissions (key, description) VALUES
      ('recommendations.manage', 'Ajustar pesos e exclusões das recomendações e exportar dados de treino')
  `.execute(db);
  await sql`
    INSERT INTO role_permissions (role_id, permission_key)
    SELECT r.id, 'recommendations.manage' FROM roles r WHERE r.key = 'admin'
  `.execute(db);
  await sql`
    INSERT INTO system_settings (key, value, description) VALUES
      ('recommendations.weights', '{}',
       'Pesos das recomendações; o que faltar usa o valor padrão (ADR 0040)')
  `.execute(db);

  // Perfis com sinais já existentes ficam para o próximo cálculo noturno ou para a home.
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DELETE FROM system_settings WHERE key = 'recommendations.weights'`.execute(db);
  await sql`DELETE FROM permissions WHERE key = 'recommendations.manage'`.execute(db);
  await sql`ALTER TABLE playback_sessions DROP COLUMN IF EXISTS origin`.execute(db);
  await sql`DROP TABLE IF EXISTS recommendation_exclusions`.execute(db);
  await sql`DROP TABLE IF EXISTS profile_recommendations`.execute(db);
  await sql`DROP TYPE IF EXISTS recommendation_reason`.execute(db);
  await sql`DROP TABLE IF EXISTS profile_not_interested`.execute(db);
  // "Amei" volta a ser "gostei".
  await sql`ALTER TABLE title_ratings DROP CONSTRAINT title_ratings_rating_check`.execute(db);
  await sql`UPDATE title_ratings SET rating = 1 WHERE rating = 2`.execute(db);
  await sql`
    ALTER TABLE title_ratings ADD CONSTRAINT title_ratings_rating_check CHECK (rating IN (-1, 1))
  `.execute(db);
  await sql`DROP TABLE IF EXISTS profile_browse_signals`.execute(db);
  await sql`DROP TYPE IF EXISTS browse_signal_kind`.execute(db);
  await sql`DROP INDEX IF EXISTS profiles_recs_stale_idx`.execute(db);
  await sql`
    ALTER TABLE profiles
      DROP CONSTRAINT IF EXISTS profiles_kids_no_browse_signals,
      DROP COLUMN IF EXISTS recs_computed_at,
      DROP COLUMN IF EXISTS recs_stale_at,
      DROP COLUMN IF EXISTS browse_signals_consent_at,
      DROP COLUMN IF EXISTS browse_signals_enabled
  `.execute(db);
}
