import { sql, type Kysely } from 'kysely';

/**
 * Fase 6: administração. Licenças com o modelo completo do briefing (estado suspenso, permissões de
 * hospedagem, redistribuição, exibição pública e uso comercial, territórios excluídos, restrições e
 * data de revisão — ADR 0024), denúncias e pedidos de retirada (ADR 0023), métricas de qualidade nas
 * sessões de reprodução e agregados diários sem dados pessoais (ADR 0025), e a função Moderação.
 *
 * `ALTER TYPE ... ADD VALUE` não pode ser usado na mesma transação em que é criado: nada aqui grava
 * `suspended`. O `down` recria o tipo antigo (licenças suspensas voltam a aprovadas: a suspensão é
 * reversível por definição).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // ---------- Permissões e função Moderação ----------
  await sql`
    INSERT INTO permissions (key, description) VALUES
      ('moderation.read',   'Consultar denúncias e pedidos de retirada'),
      ('moderation.manage', 'Analisar denúncias, aplicar e desfazer retiradas'),
      ('reports.read',      'Consultar estatísticas, qualidade de reprodução e relatórios')
  `.execute(db);
  await sql`
    INSERT INTO roles (key, name, description, is_system) VALUES
      ('moderator', 'Moderação', 'Analisa denúncias e pedidos de retirada; retira conteúdo do ar', true)
  `.execute(db);
  await sql`
    INSERT INTO role_permissions (role_id, permission_key)
    SELECT r.id, p.key FROM roles r JOIN permissions p
      ON (r.key = 'admin' AND p.key IN ('moderation.read', 'moderation.manage', 'reports.read'))
      OR (r.key = 'support' AND p.key IN ('moderation.read', 'reports.read'))
      OR (r.key = 'moderator' AND p.key IN (
            'admin.access', 'moderation.read', 'moderation.manage', 'catalog.read', 'licenses.read', 'live.read'))
  `.execute(db);

  // ---------- Licenças ----------
  await sql`ALTER TYPE license_status ADD VALUE 'suspended' AFTER 'approved'`.execute(db);
  await sql`
    ALTER TABLE licenses
      -- Licenças já aprovadas foram analisadas para hospedar e transmitir: continuam valendo.
      ADD COLUMN allows_hosting            boolean NOT NULL DEFAULT true,
      ADD COLUMN allows_redistribution     boolean NOT NULL DEFAULT false,
      ADD COLUMN allows_public_performance boolean NOT NULL DEFAULT false,
      ADD COLUMN allows_commercial_use     boolean NOT NULL DEFAULT false,
      ADD COLUMN excluded_territories      text[] NOT NULL DEFAULT '{}'
        CHECK (array_position(excluded_territories, 'WW') IS NULL),
      ADD COLUMN restrictions              text CHECK (char_length(restrictions) <= 2000),
      ADD COLUMN review_due_on             date,
      ADD COLUMN suspended_by              uuid REFERENCES users (id) ON DELETE SET NULL,
      ADD COLUMN suspended_at              timestamptz,
      ADD COLUMN suspend_reason            text CHECK (char_length(suspend_reason) <= 2000),
      ADD COLUMN documents_purged_at       timestamptz
  `.execute(db);
  await sql`CREATE INDEX licenses_review_due_idx ON licenses (review_due_on) WHERE review_due_on IS NOT NULL`.execute(
    db,
  );
  await sql`CREATE INDEX licenses_valid_until_idx ON licenses (valid_until) WHERE valid_until IS NOT NULL`.execute(
    db,
  );

  // ---------- Denúncias e pedidos de retirada ----------
  await sql`CREATE TYPE moderation_kind AS ENUM ('report', 'takedown')`.execute(db);
  await sql`
    CREATE TYPE moderation_reason AS ENUM ('copyright', 'inappropriate', 'wrong_rating', 'broken', 'other')
  `.execute(db);
  await sql`
    CREATE TYPE moderation_status AS ENUM ('unconfirmed', 'open', 'in_review', 'upheld', 'dismissed')
  `.execute(db);
  await sql`
    CREATE TABLE moderation_reports (
      id                   uuid PRIMARY KEY DEFAULT uuidv7(),
      kind                 moderation_kind NOT NULL,
      reason               moderation_reason NOT NULL,
      status               moderation_status NOT NULL,
      title_id             uuid REFERENCES titles (id) ON DELETE CASCADE,
      channel_id           uuid REFERENCES live_channels (id) ON DELETE CASCADE,
      details              text CHECK (char_length(details) <= 4000),
      reporter_user_id     uuid REFERENCES users (id) ON DELETE SET NULL,
      claimant_name        text CHECK (char_length(claimant_name) BETWEEN 1 AND 200),
      claimant_email       text CHECK (char_length(claimant_email) <= 320),
      claimant_organization text CHECK (char_length(claimant_organization) <= 200),
      work_description     text CHECK (char_length(work_description) <= 2000),
      evidence_url         text CHECK (evidence_url ~ '^https?://' AND char_length(evidence_url) <= 2000),
      confirm_token_hash   bytea CHECK (octet_length(confirm_token_hash) = 32),
      confirmed_at         timestamptz,
      due_at               timestamptz,
      assigned_to          uuid REFERENCES users (id) ON DELETE SET NULL,
      action               text CHECK (action IN ('title_hidden', 'channel_suspended', 'license_suspended')),
      action_license_id    uuid REFERENCES licenses (id) ON DELETE SET NULL,
      interim              boolean NOT NULL DEFAULT false,
      resolution_note      text CHECK (char_length(resolution_note) <= 4000),
      resolved_by          uuid REFERENCES users (id) ON DELETE SET NULL,
      resolved_at          timestamptz,
      created_at           timestamptz NOT NULL DEFAULT now(),
      updated_at           timestamptz NOT NULL DEFAULT now(),
      CHECK (num_nonnulls(title_id, channel_id) = 1),
      -- Pedido de retirada vem de um titular identificado (sem conta); denúncia, de uma conta.
      CHECK (kind <> 'takedown' OR (reason = 'copyright' AND claimant_name IS NOT NULL
             AND claimant_email IS NOT NULL AND work_description IS NOT NULL)),
      CHECK ((status IN ('upheld', 'dismissed')) = (resolved_at IS NOT NULL))
    )
  `.execute(db);
  await sql`CREATE INDEX moderation_reports_queue_idx ON moderation_reports (status, due_at)`.execute(
    db,
  );
  await sql`CREATE INDEX moderation_reports_title_idx ON moderation_reports (title_id) WHERE title_id IS NOT NULL`.execute(
    db,
  );
  await sql`
    CREATE INDEX moderation_reports_channel_idx ON moderation_reports (channel_id) WHERE channel_id IS NOT NULL
  `.execute(db);
  // Uma denúncia em aberto por conta e conteúdo: denunciar de novo não cria outra.
  await sql`
    CREATE UNIQUE INDEX moderation_reports_open_unique ON moderation_reports
      (reporter_user_id, (coalesce(title_id, channel_id)))
      WHERE kind = 'report' AND status IN ('open', 'in_review')
  `.execute(db);
  await sql`
    CREATE TRIGGER moderation_reports_set_updated_at BEFORE UPDATE ON moderation_reports
    FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  `.execute(db);
  await sql`
    CREATE TABLE moderation_events (
      id         uuid PRIMARY KEY DEFAULT uuidv7(),
      report_id  uuid NOT NULL REFERENCES moderation_reports (id) ON DELETE CASCADE,
      actor_id   uuid REFERENCES users (id) ON DELETE SET NULL,
      kind       text NOT NULL CHECK (kind IN ('created', 'confirmed', 'note', 'assigned', 'status', 'action', 'action_lifted')),
      body       text CHECK (char_length(body) <= 4000),
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE INDEX moderation_events_report_idx ON moderation_events (report_id, created_at)`.execute(
    db,
  );

  // ---------- Qualidade da reprodução e agregados ----------
  await sql`
    ALTER TABLE playback_sessions
      ADD COLUMN startup_ms      integer CHECK (startup_ms BETWEEN 0 AND 600000),
      ADD COLUMN rebuffer_count  integer NOT NULL DEFAULT 0 CHECK (rebuffer_count >= 0),
      ADD COLUMN rebuffer_ms     integer NOT NULL DEFAULT 0 CHECK (rebuffer_ms >= 0),
      ADD COLUMN bitrate_kbps    integer CHECK (bitrate_kbps BETWEEN 0 AND 1000000),
      ADD COLUMN height          smallint CHECK (height BETWEEN 0 AND 4320),
      ADD COLUMN error_code      text CHECK (char_length(error_code) <= 40)
  `.execute(db);
  await sql`CREATE INDEX playback_sessions_started_idx ON playback_sessions (started_at)`.execute(
    db,
  );
  await sql`
    CREATE TABLE playback_daily_stats (
      day             date NOT NULL,
      subject_kind    text NOT NULL CHECK (subject_kind IN ('title', 'channel')),
      subject_id      uuid NOT NULL,
      plays           integer NOT NULL,
      profiles        integer NOT NULL,
      watch_seconds   bigint NOT NULL,
      avg_startup_ms  integer,
      rebuffer_plays  integer NOT NULL,
      error_plays     integer NOT NULL,
      PRIMARY KEY (day, subject_kind, subject_id)
    )
  `.execute(db);
  await sql`CREATE INDEX playback_daily_stats_subject_idx ON playback_daily_stats (subject_kind, subject_id, day)`.execute(
    db,
  );
  await sql`
    CREATE TABLE daily_activity (
      day             date PRIMARY KEY,
      new_users       integer NOT NULL,
      active_users    integer NOT NULL,
      active_profiles integer NOT NULL,
      plays           integer NOT NULL,
      watch_seconds   bigint NOT NULL
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE daily_activity, playback_daily_stats`.execute(db);
  await sql`DROP INDEX playback_sessions_started_idx`.execute(db);
  await sql`
    ALTER TABLE playback_sessions
      DROP COLUMN startup_ms, DROP COLUMN rebuffer_count, DROP COLUMN rebuffer_ms,
      DROP COLUMN bitrate_kbps, DROP COLUMN height, DROP COLUMN error_code
  `.execute(db);

  await sql`DROP TABLE moderation_events, moderation_reports`.execute(db);
  await sql`DROP TYPE moderation_status, moderation_reason, moderation_kind`.execute(db);

  await sql`DROP INDEX licenses_review_due_idx, licenses_valid_until_idx`.execute(db);
  await sql`
    ALTER TABLE licenses
      DROP COLUMN allows_hosting, DROP COLUMN allows_redistribution, DROP COLUMN allows_public_performance,
      DROP COLUMN allows_commercial_use, DROP COLUMN excluded_territories, DROP COLUMN restrictions,
      DROP COLUMN review_due_on, DROP COLUMN suspended_by, DROP COLUMN suspended_at,
      DROP COLUMN suspend_reason, DROP COLUMN documents_purged_at
  `.execute(db);
  await sql`UPDATE licenses SET status = 'approved' WHERE status = 'suspended'`.execute(db);
  // As regras de 0003 comparam o estado com literais do tipo: saem e voltam com o tipo novo.
  await sql`ALTER TABLE licenses DROP CONSTRAINT licenses_check2, DROP CONSTRAINT licenses_check3`.execute(
    db,
  );
  await sql`ALTER TYPE license_status RENAME TO license_status_old`.execute(db);
  await sql`
    CREATE TYPE license_status AS ENUM ('draft', 'in_review', 'approved', 'rejected', 'revoked')
  `.execute(db);
  await sql`
    ALTER TABLE licenses
      ALTER COLUMN status DROP DEFAULT,
      ALTER COLUMN status TYPE license_status USING status::text::license_status,
      ALTER COLUMN status SET DEFAULT 'draft'
  `.execute(db);
  await sql`DROP TYPE license_status_old`.execute(db);
  await sql`
    ALTER TABLE licenses
      ADD CONSTRAINT licenses_check2
        CHECK (status <> 'revoked' OR (revoked_at IS NOT NULL AND revoke_reason IS NOT NULL)),
      ADD CONSTRAINT licenses_check3
        CHECK (status NOT IN ('approved', 'rejected') OR reviewed_at IS NOT NULL)
  `.execute(db);

  await sql`DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE key = 'moderator')`.execute(
    db,
  );
  await sql`DELETE FROM roles WHERE key = 'moderator'`.execute(db);
  await sql`
    DELETE FROM permissions WHERE key IN ('moderation.read', 'moderation.manage', 'reports.read')
  `.execute(db);
}
