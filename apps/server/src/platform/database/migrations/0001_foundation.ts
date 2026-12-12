import { sql, type Kysely } from 'kysely';

/**
 * Fase 1: identidade, perfis, RBAC, configurações, auditoria e outbox.
 * Requer PostgreSQL 18 (função nativa uuidv7()).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE EXTENSION IF NOT EXISTS citext`.execute(db);

  await sql`
    CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      NEW.updated_at = now();
      RETURN NEW;
    END $$
  `.execute(db);

  // ---------- Usuários ----------
  await sql`CREATE TYPE user_status AS ENUM ('active', 'blocked', 'deleted')`.execute(db);
  await sql`
    CREATE TABLE users (
      id                  uuid PRIMARY KEY DEFAULT uuidv7(),
      email               citext NOT NULL CHECK (char_length(email) <= 254),
      email_verified_at   timestamptz,
      password_hash       text,
      display_name        text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
      locale              text NOT NULL DEFAULT 'pt-BR' CHECK (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
      status              user_status NOT NULL DEFAULT 'active',
      blocked_reason      text CHECK (char_length(blocked_reason) <= 500),
      last_login_at       timestamptz,
      password_changed_at timestamptz,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      deleted_at          timestamptz,
      CONSTRAINT users_deleted_consistency CHECK ((status = 'deleted') = (deleted_at IS NOT NULL)),
      CONSTRAINT users_password_required CHECK (status = 'deleted' OR password_hash IS NOT NULL)
    )
  `.execute(db);
  await sql`CREATE UNIQUE INDEX users_email_key ON users (email)`.execute(db);
  await sql`CREATE INDEX users_created_at_idx ON users (created_at DESC)`.execute(db);
  await sql`CREATE TRIGGER users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at()`.execute(
    db,
  );

  // ---------- Classificação indicativa ----------
  await sql`
    CREATE TABLE maturity_ratings (
      id         text PRIMARY KEY,
      system     text NOT NULL,
      code       text NOT NULL,
      min_age    smallint NOT NULL CHECK (min_age BETWEEN 0 AND 21),
      label      text NOT NULL,
      sort_order smallint NOT NULL,
      UNIQUE (system, code)
    )
  `.execute(db);
  await sql`
    INSERT INTO maturity_ratings (id, system, code, min_age, label, sort_order) VALUES
      ('BR-L',  'BR-CLASSIND', 'L',  0,  'Livre para todos os públicos', 0),
      ('BR-10', 'BR-CLASSIND', '10', 10, 'Não recomendado para menores de 10 anos', 10),
      ('BR-12', 'BR-CLASSIND', '12', 12, 'Não recomendado para menores de 12 anos', 12),
      ('BR-14', 'BR-CLASSIND', '14', 14, 'Não recomendado para menores de 14 anos', 14),
      ('BR-16', 'BR-CLASSIND', '16', 16, 'Não recomendado para menores de 16 anos', 16),
      ('BR-18', 'BR-CLASSIND', '18', 18, 'Não recomendado para menores de 18 anos', 18)
  `.execute(db);

  // ---------- Perfis ----------
  await sql`
    CREATE TABLE profiles (
      id                      uuid PRIMARY KEY DEFAULT uuidv7(),
      user_id                 uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      name                    text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
      avatar                  text NOT NULL DEFAULT 'avatar-01' CHECK (avatar ~ '^avatar-[0-9]{2}$'),
      is_kids                 boolean NOT NULL DEFAULT false,
      max_maturity_rating_id  text REFERENCES maturity_ratings (id),
      preferred_locale        text CHECK (preferred_locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
      pin_hash                text,
      created_at              timestamptz NOT NULL DEFAULT now(),
      updated_at              timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT profiles_kids_need_rating CHECK (NOT is_kids OR max_maturity_rating_id IS NOT NULL)
    )
  `.execute(db);
  await sql`CREATE UNIQUE INDEX profiles_user_name_key ON profiles (user_id, lower(name))`.execute(
    db,
  );
  await sql`CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at()`.execute(
    db,
  );

  // ---------- Dispositivos, sessões e tokens ----------
  await sql`
    CREATE TABLE devices (
      id           uuid PRIMARY KEY DEFAULT uuidv7(),
      user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
      platform     text NOT NULL CHECK (platform IN ('web','android','android_tv','ios','desktop','smart_tv','other')),
      user_agent   text CHECK (char_length(user_agent) <= 512),
      last_ip      inet,
      last_seen_at timestamptz NOT NULL DEFAULT now(),
      created_at   timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE INDEX devices_user_idx ON devices (user_id)`.execute(db);

  await sql`
    CREATE TABLE sessions (
      id             uuid PRIMARY KEY DEFAULT uuidv7(),
      user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      device_id      uuid NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
      ip             inet,
      user_agent     text CHECK (char_length(user_agent) <= 512),
      created_at     timestamptz NOT NULL DEFAULT now(),
      last_used_at   timestamptz NOT NULL DEFAULT now(),
      expires_at     timestamptz NOT NULL,
      revoked_at     timestamptz,
      revoked_reason text,
      CHECK (expires_at > created_at)
    )
  `.execute(db);
  await sql`CREATE INDEX sessions_user_active_idx ON sessions (user_id, last_used_at DESC) WHERE revoked_at IS NULL`.execute(
    db,
  );
  await sql`CREATE INDEX sessions_device_idx ON sessions (device_id)`.execute(db);
  await sql`CREATE INDEX sessions_expires_idx ON sessions (expires_at)`.execute(db);

  // Somente o hash SHA-256 do token é armazenado; o valor original existe apenas no cliente.
  await sql`
    CREATE TABLE refresh_tokens (
      id         uuid PRIMARY KEY DEFAULT uuidv7(),
      session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
      token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
      expires_at timestamptz NOT NULL,
      used_at    timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE INDEX refresh_tokens_session_idx ON refresh_tokens (session_id)`.execute(db);

  await sql`CREATE TYPE user_token_purpose AS ENUM ('email_verification', 'password_reset')`.execute(
    db,
  );
  await sql`
    CREATE TABLE user_tokens (
      id         uuid PRIMARY KEY DEFAULT uuidv7(),
      user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      purpose    user_token_purpose NOT NULL,
      token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
      expires_at timestamptz NOT NULL,
      used_at    timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE INDEX user_tokens_user_purpose_idx ON user_tokens (user_id, purpose)`.execute(
    db,
  );

  // ---------- RBAC ----------
  await sql`
    CREATE TABLE roles (
      id          uuid PRIMARY KEY DEFAULT uuidv7(),
      key         text NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
      name        text NOT NULL,
      description text,
      is_system   boolean NOT NULL DEFAULT false,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`CREATE TRIGGER roles_updated_at BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION set_updated_at()`.execute(
    db,
  );
  await sql`
    CREATE TABLE permissions (
      key         text PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$'),
      description text NOT NULL
    )
  `.execute(db);
  await sql`
    CREATE TABLE role_permissions (
      role_id        uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
      permission_key text NOT NULL REFERENCES permissions (key) ON DELETE CASCADE ON UPDATE CASCADE,
      PRIMARY KEY (role_id, permission_key)
    )
  `.execute(db);
  await sql`
    CREATE TABLE user_roles (
      user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      role_id    uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
      granted_by uuid REFERENCES users (id) ON DELETE SET NULL,
      granted_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, role_id)
    )
  `.execute(db);
  await sql`CREATE INDEX user_roles_role_idx ON user_roles (role_id)`.execute(db);

  await sql`
    INSERT INTO permissions (key, description) VALUES
      ('admin.access',    'Acessar o painel administrativo'),
      ('users.read',      'Consultar contas de usuários'),
      ('users.manage',    'Bloquear, desbloquear e encerrar sessões de usuários'),
      ('roles.manage',    'Atribuir e remover funções de usuários'),
      ('audit.read',      'Consultar a trilha de auditoria'),
      ('settings.manage', 'Alterar configurações do sistema')
  `.execute(db);
  await sql`
    INSERT INTO roles (key, name, description, is_system) VALUES
      ('viewer',  'Espectador',    'Conta padrão de quem assiste', true),
      ('support', 'Suporte',       'Atendimento: consulta contas e auditoria', true),
      ('admin',   'Administrador', 'Acesso total à administração', true)
  `.execute(db);
  await sql`
    INSERT INTO role_permissions (role_id, permission_key)
    SELECT r.id, p.key FROM roles r CROSS JOIN permissions p WHERE r.key = 'admin'
    UNION ALL
    SELECT r.id, p.key FROM roles r JOIN permissions p
      ON p.key IN ('admin.access', 'users.read', 'audit.read') WHERE r.key = 'support'
  `.execute(db);

  // ---------- Configurações ----------
  await sql`
    CREATE TABLE system_settings (
      key         text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]+$'),
      value       jsonb NOT NULL,
      description text,
      updated_by  uuid REFERENCES users (id) ON DELETE SET NULL,
      updated_at  timestamptz NOT NULL DEFAULT now()
    )
  `.execute(db);
  await sql`
    INSERT INTO system_settings (key, value, description) VALUES
      ('auth.registration_enabled', 'true', 'Permite o cadastro de novas contas'),
      ('auth.max_sessions_per_user', '10', 'Sessões simultâneas por conta; a mais antiga é encerrada ao exceder'),
      ('profiles.max_per_account', '5', 'Quantidade máxima de perfis por conta')
  `.execute(db);

  // ---------- Auditoria (particionada por mês) ----------
  await sql`
    CREATE TABLE audit_logs (
      id            uuid NOT NULL DEFAULT uuidv7(),
      occurred_at   timestamptz NOT NULL DEFAULT now(),
      actor_user_id uuid,
      action        text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
      entity_type   text NOT NULL,
      entity_id     text,
      ip            inet,
      user_agent    text,
      request_id    text,
      metadata      jsonb NOT NULL DEFAULT '{}',
      PRIMARY KEY (id, occurred_at)
    ) PARTITION BY RANGE (occurred_at)
  `.execute(db);
  await sql`CREATE TABLE audit_logs_default PARTITION OF audit_logs DEFAULT`.execute(db);
  await sql`CREATE INDEX audit_logs_occurred_idx ON audit_logs (occurred_at DESC)`.execute(db);
  await sql`CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_user_id, occurred_at DESC)`.execute(
    db,
  );
  await sql`CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, occurred_at DESC)`.execute(
    db,
  );
  // Cria a partição do mês que contém "month" (idempotente). Chamada pelo worker de manutenção.
  await sql`
    CREATE FUNCTION ensure_audit_partition(month date) RETURNS void LANGUAGE plpgsql AS $$
    DECLARE
      start_date date := date_trunc('month', month)::date;
      end_date   date := (date_trunc('month', month) + interval '1 month')::date;
      part_name  text := format('audit_logs_y%sm%s', to_char(start_date, 'YYYY'), to_char(start_date, 'MM'));
    BEGIN
      EXECUTE format(
        'CREATE TABLE IF NOT EXISTS %I PARTITION OF audit_logs FOR VALUES FROM (%L) TO (%L)',
        part_name, start_date, end_date
      );
    END $$
  `.execute(db);
  await sql`SELECT ensure_audit_partition(now()::date)`.execute(db);
  await sql`SELECT ensure_audit_partition((now() + interval '1 month')::date)`.execute(db);

  // ---------- Outbox transacional ----------
  await sql`
    CREATE TABLE outbox_events (
      id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      type         text NOT NULL,
      payload      jsonb NOT NULL,
      created_at   timestamptz NOT NULL DEFAULT now(),
      available_at timestamptz NOT NULL DEFAULT now(),
      attempts     integer NOT NULL DEFAULT 0,
      last_error   text,
      processed_at timestamptz,
      failed_at    timestamptz
    )
  `.execute(db);
  await sql`CREATE INDEX outbox_events_pending_idx ON outbox_events (available_at) WHERE processed_at IS NULL AND failed_at IS NULL`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS outbox_events`.execute(db);
  await sql`DROP FUNCTION IF EXISTS ensure_audit_partition(date)`.execute(db);
  await sql`DROP TABLE IF EXISTS audit_logs`.execute(db);
  await sql`DROP TABLE IF EXISTS system_settings`.execute(db);
  await sql`DROP TABLE IF EXISTS user_roles`.execute(db);
  await sql`DROP TABLE IF EXISTS role_permissions`.execute(db);
  await sql`DROP TABLE IF EXISTS permissions`.execute(db);
  await sql`DROP TABLE IF EXISTS roles`.execute(db);
  await sql`DROP TABLE IF EXISTS user_tokens`.execute(db);
  await sql`DROP TYPE IF EXISTS user_token_purpose`.execute(db);
  await sql`DROP TABLE IF EXISTS refresh_tokens`.execute(db);
  await sql`DROP TABLE IF EXISTS sessions`.execute(db);
  await sql`DROP TABLE IF EXISTS devices`.execute(db);
  await sql`DROP TABLE IF EXISTS profiles`.execute(db);
  await sql`DROP TABLE IF EXISTS maturity_ratings`.execute(db);
  await sql`DROP TABLE IF EXISTS users`.execute(db);
  await sql`DROP TYPE IF EXISTS user_status`.execute(db);
  await sql`DROP FUNCTION IF EXISTS set_updated_at()`.execute(db);
}
