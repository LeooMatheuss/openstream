import type { TitleKind } from '../../../platform/database/schema.js';
import { HttpJsonClient } from './http-client.js';

export interface WikidataTitle {
  qid: string;
  /** Situação de direitos autorais (P6216). Pode haver mais de uma, por jurisdição. */
  copyrightStatus: { id: string; label: string }[];
  /** Ids de anime (ADR 0037): AniList (P8729), MyAnimeList (P4086) e Kitsu (P11495). */
  anilistIds: number[];
  malIds: number[];
  kitsuIds: number[];
}

interface SparqlResponse {
  results: { bindings: Record<string, { value: string } | undefined>[] };
}

/** Propriedades do Wikidata com o id do TMDB: P4947 (filme) e P4983 (série). */
const TMDB_PROPERTY: Record<TitleKind, string> = { movie: 'P4947', series: 'P4983' };

const entityId = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);

export function parseWikidataBindings(data: SparqlResponse): Map<string, WikidataTitle> {
  const result = new Map<string, WikidataTitle>();
  for (const binding of data.results.bindings) {
    const tmdb = binding.tmdb?.value;
    const item = binding.item?.value;
    if (!tmdb || !item) continue;
    const entry = result.get(tmdb) ?? {
      qid: entityId(item),
      copyrightStatus: [],
      anilistIds: [],
      malIds: [],
      kitsuIds: [],
    };
    for (const [key, list] of [
      ['anilist', entry.anilistIds],
      ['mal', entry.malIds],
      ['kitsu', entry.kitsuIds],
    ] as const) {
      const id = Number(binding[key]?.value);
      if (Number.isSafeInteger(id) && id > 0 && !list.includes(id)) list.push(id);
    }
    const status = binding.status?.value;
    if (status && !entry.copyrightStatus.some((s) => s.id === entityId(status))) {
      entry.copyrightStatus.push({
        id: entityId(status),
        label: binding.statusLabel?.value ?? entityId(status),
      });
    }
    result.set(tmdb, entry);
  }
  return result;
}

/** Consulta o Wikidata (licença CC0) para ligar títulos do TMDB a itens e situação de direitos. */
export class WikidataClient {
  private readonly http: HttpJsonClient;

  constructor(
    private readonly endpoint: string,
    userAgent: string,
    fetchImpl?: typeof fetch,
  ) {
    this.http = new HttpJsonClient({
      service: 'Wikidata',
      userAgent,
      minIntervalMs: 2000,
      timeoutMs: 60_000,
      // O serviço de consultas pode pedir espera longa (Retry-After) quando está sobrecarregado.
      maxRetryDelayMs: 90_000,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    });
  }

  /** Busca até ~200 títulos por consulta, pelo id numérico do TMDB. */
  async byTmdbIds(kind: TitleKind, tmdbIds: number[]): Promise<Map<string, WikidataTitle>> {
    if (!tmdbIds.length) return new Map();
    const values = tmdbIds.map((id) => `"${Math.trunc(id)}"`).join(' ');
    const query = `SELECT ?item ?tmdb ?status ?statusLabel ?anilist ?mal ?kitsu WHERE {
  VALUES ?tmdb { ${values} }
  ?item wdt:${TMDB_PROPERTY[kind]} ?tmdb .
  OPTIONAL { ?item wdt:P6216 ?status . }
  OPTIONAL { ?item wdt:P8729 ?anilist . }
  OPTIONAL { ?item wdt:P4086 ?mal . }
  OPTIONAL { ?item wdt:P11495 ?kitsu . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "pt-br,pt,en". }
}`;
    const url = new URL(this.endpoint);
    url.searchParams.set('query', query);
    url.searchParams.set('format', 'json');
    const data = await this.http.get<SparqlResponse>(url, {
      accept: 'application/sparql-results+json',
    });
    return parseWikidataBindings(data);
  }
}
