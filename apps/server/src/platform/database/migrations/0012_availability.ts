import { sql, type Kysely } from 'kysely';

/**
 * Fase 13 (P3): disponibilidade e navegação (ADR 0038). As ofertas de "onde assistir" deixam de ser
 * apagadas a cada importação: ganham estado (disponível ou indisponível), data da última verificação
 * e o momento da última mudança, e cada entrada ou saída fica no histórico (2 anos). O título guarda
 * quando as ofertas foram verificadas (base da reverificação). Os provedores ganham exibição
 * ligada/desligada e ordem decidida no painel.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE watch_providers
      ADD COLUMN enabled boolean NOT NULL DEFAULT true,
      ADD COLUMN priority_curated boolean NOT NULL DEFAULT false
  `.execute(db);

  await sql`CREATE TYPE offer_status AS ENUM ('available', 'unavailable')`.execute(db);
  await sql`
    ALTER TABLE title_offers
      ADD COLUMN status offer_status NOT NULL DEFAULT 'available',
      ADD COLUMN checked_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN status_changed_at timestamptz NOT NULL DEFAULT now()
  `.execute(db);
  // Ofertas existentes: verificadas e vigentes desde a última gravação.
  await sql`UPDATE title_offers SET checked_at = updated_at, status_changed_at = updated_at`.execute(
    db,
  );
  await sql`
    CREATE INDEX title_offers_status_idx ON title_offers (region, status, checked_at)
  `.execute(db);

  await sql`ALTER TABLE titles ADD COLUMN offers_checked_at timestamptz`.execute(db);
  await sql`
    UPDATE titles t SET offers_checked_at = t.last_synced_at
    WHERE EXISTS (
      SELECT 1 FROM title_external_ids e WHERE e.title_id = t.id AND e.source = 'tmdb'
    )
  `.execute(db);
  await sql`
    CREATE INDEX titles_offers_checked_idx ON titles (offers_checked_at NULLS FIRST)
    WHERE status = 'published'
  `.execute(db);

  await sql`
    CREATE TABLE title_offer_history (
      id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      title_id     uuid NOT NULL REFERENCES titles (id) ON DELETE CASCADE,
      provider_id  text NOT NULL REFERENCES watch_providers (id) ON UPDATE CASCADE ON DELETE CASCADE,
      region       char(2) NOT NULL CHECK (region ~ '^[A-Z]{2}$'),
      type         offer_type NOT NULL,
      change       text NOT NULL CHECK (change IN ('added', 'removed')),
      at           timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`
    CREATE INDEX title_offer_history_title_idx ON title_offer_history (title_id, at DESC)
  `.execute(db);
  await sql`CREATE INDEX title_offer_history_at_idx ON title_offer_history (at)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS title_offer_history`.execute(db);
  await sql`DROP INDEX IF EXISTS titles_offers_checked_idx`.execute(db);
  await sql`ALTER TABLE titles DROP COLUMN IF EXISTS offers_checked_at`.execute(db);
  // Antes desta fase, uma oferta que saiu do provedor era apagada.
  await sql`DELETE FROM title_offers WHERE status = 'unavailable'`.execute(db);
  await sql`DROP INDEX IF EXISTS title_offers_status_idx`.execute(db);
  await sql`
    ALTER TABLE title_offers
      DROP COLUMN IF EXISTS status,
      DROP COLUMN IF EXISTS checked_at,
      DROP COLUMN IF EXISTS status_changed_at
  `.execute(db);
  await sql`DROP TYPE IF EXISTS offer_status`.execute(db);
  await sql`
    ALTER TABLE watch_providers
      DROP COLUMN IF EXISTS enabled,
      DROP COLUMN IF EXISTS priority_curated
  `.execute(db);
}
