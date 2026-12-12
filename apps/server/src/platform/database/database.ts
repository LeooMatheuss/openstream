import { Kysely, PostgresDialect, type Transaction } from 'kysely';
import pg from 'pg';
import type { Database } from './schema.js';

export const KYSELY = Symbol('KYSELY');

export type Db = Kysely<Database>;
/** Executor aceito pelos serviços: a conexão principal ou uma transação em andamento. */
export type DbExecutor = Kysely<Database> | Transaction<Database>;

export function createDatabase(connectionString: string, max = 10): Db {
  return new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString, max, application_name: 'openstream' }),
    }),
  });
}
