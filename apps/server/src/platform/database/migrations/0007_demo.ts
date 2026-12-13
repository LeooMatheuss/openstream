import { sql, type Kysely } from 'kysely';

/**
 * Fase 9: marca dos dados de demonstração (ADR 0033). `demo:seed` registra aqui cada conta, título e
 * canal que cria; `demo:clean` remove exatamente esses registros, nunca por nome ou e-mail. Sem chave
 * estrangeira: a marca pode sobreviver a um registro apagado pelo painel, e a limpeza a ignora.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE demo_records (
      entity_type text NOT NULL CHECK (entity_type IN ('user', 'title', 'channel')),
      entity_id   uuid NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (entity_type, entity_id)
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE demo_records`.execute(db);
}
