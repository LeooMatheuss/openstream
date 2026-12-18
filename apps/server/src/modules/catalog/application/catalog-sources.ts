import { Inject, Injectable, Optional } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';
import type { ImageBases } from '../domain/images.js';
import { AnilistClient } from '../sources/anilist.client.js';
import { InternetArchiveClient } from '../sources/internet-archive.client.js';
import { TmdbClient } from '../sources/tmdb.client.js';
import { WikidataClient } from '../sources/wikidata.client.js';

/** Implementação de `fetch` para as fontes externas. Testes e o seed de fixtures a substituem. */
export const CATALOG_FETCH = Symbol('CATALOG_FETCH');

/** Clientes das fontes externas, criados a partir da configuração. */
@Injectable()
export class CatalogSources {
  readonly tmdb: TmdbClient;
  readonly archive: InternetArchiveClient;
  readonly wikidata: WikidataClient;
  readonly anilist: AnilistClient;
  /** A fonte de animes está ligada (ANILIST_ENABLED). */
  readonly anilistEnabled: boolean;
  readonly images: ImageBases;
  readonly region: string;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    @Optional() @Inject(CATALOG_FETCH) fetchImpl?: typeof fetch | null,
  ) {
    const custom = fetchImpl ?? undefined;
    this.region = config.CATALOG_REGION;
    this.tmdb = new TmdbClient({
      token: config.TMDB_API_TOKEN,
      baseUrl: config.TMDB_API_URL,
      language: config.CATALOG_LANGUAGE,
      region: config.CATALOG_REGION,
      userAgent: config.CATALOG_USER_AGENT,
      ...(custom ? { fetch: custom } : {}),
    });
    this.archive = new InternetArchiveClient(
      config.INTERNET_ARCHIVE_URL,
      config.CATALOG_USER_AGENT,
      custom,
    );
    this.wikidata = new WikidataClient(
      config.WIKIDATA_SPARQL_URL,
      config.CATALOG_USER_AGENT,
      custom,
    );
    this.anilist = new AnilistClient(config.ANILIST_API_URL, config.CATALOG_USER_AGENT, custom);
    this.anilistEnabled = config.ANILIST_ENABLED;
    this.images = { tmdb: config.TMDB_IMAGE_URL, internetArchive: config.INTERNET_ARCHIVE_URL };
  }
}
