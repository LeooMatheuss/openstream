import type { Migration } from 'kysely/migration';
import * as m0001 from './0001_foundation.js';
import * as m0002 from './0002_catalog.js';
import * as m0003 from './0003_playback.js';
import * as m0004 from './0004_experience.js';
import * as m0005 from './0005_live.js';
import * as m0006 from './0006_administration.js';
import * as m0007 from './0007_demo.js';
import * as m0008 from './0008_archived_media.js';
import * as m0009 from './0009_remove_live.js';
import * as m0010 from './0010_catalog_enrichment.js';
import * as m0011 from './0011_anime_sources.js';
import * as m0012 from './0012_availability.js';
import * as m0013 from './0013_player.js';
import * as m0014 from './0014_recommendations.js';

/**
 * Registro explícito das migrations, em ordem. Toda migration deve exportar `up` e `down`.
 * Nomes nunca mudam depois de publicados.
 */
export const migrations: Record<string, Migration> = {
  '0001_foundation': m0001,
  '0002_catalog': m0002,
  '0003_playback': m0003,
  '0004_experience': m0004,
  '0005_live': m0005,
  '0006_administration': m0006,
  '0007_demo': m0007,
  '0008_archived_media': m0008,
  '0009_remove_live': m0009,
  '0010_catalog_enrichment': m0010,
  '0011_anime_sources': m0011,
  '0012_availability': m0012,
  '0013_player': m0013,
  '0014_recommendations': m0014,
};
