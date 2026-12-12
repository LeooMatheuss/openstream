import type { Migration } from 'kysely/migration';
import * as m0001 from './0001_foundation.js';
import * as m0002 from './0002_catalog.js';

/**
 * Registro explícito das migrations, em ordem. Toda migration deve exportar `up` e `down`.
 * Nomes nunca mudam depois de publicados.
 */
export const migrations: Record<string, Migration> = {
  '0001_foundation': m0001,
  '0002_catalog': m0002,
};
