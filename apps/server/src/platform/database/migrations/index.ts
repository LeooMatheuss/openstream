import type { Migration } from 'kysely/migration';
import * as m0001 from './0001_foundation.js';

/**
 * Registro explícito das migrations, em ordem. Toda migration deve exportar `up` e `down`.
 * Nomes nunca mudam depois de publicados.
 */
export const migrations: Record<string, Migration> = {
  '0001_foundation': m0001,
};
