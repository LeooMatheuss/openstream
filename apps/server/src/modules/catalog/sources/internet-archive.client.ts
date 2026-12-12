import { HttpJsonClient } from './http-client.js';

export interface ArchiveItem {
  identifier: string;
  title: string;
  year: number | null;
  licenseUrl: string;
  description: string | null;
  runtimeMinutes: number | null;
  language: string | null;
}

interface AdvancedSearchResponse {
  response: {
    numFound: number;
    docs: {
      identifier: string;
      title?: string | string[];
      year?: number | string;
      date?: string;
      licenseurl?: string | string[];
      description?: string | string[];
      runtime?: string | string[];
      language?: string | string[];
    }[];
  };
}

const first = <T>(value: T | T[] | undefined): T | undefined =>
  Array.isArray(value) ? value[0] : value;

/** Licenças aceitas como "abertas": marca de domínio público, CC0 e licenças Creative Commons. */
export function isOpenLicense(url: string): boolean {
  return /^https?:\/\/creativecommons\.org\/(publicdomain|licenses)\//i.test(url);
}

/** Converte "1:17:26", "20:33", "77 min" ou "77" em minutos. */
export function parseRuntime(value: string | undefined): number | null {
  if (!value) return null;
  const clock = value.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (clock) {
    const hours = Number(clock[1] ?? 0);
    const minutes = Number(clock[2]);
    return Math.max(1, Math.round(hours * 60 + minutes + Number(clock[3]) / 60));
  }
  const minutes = value.match(/^(\d{1,4})\s*(min|minutes|m)?\.?$/i);
  return minutes ? Number(minutes[1]) : null;
}

export function mapArchiveDoc(doc: AdvancedSearchResponse['response']['docs'][number]) {
  const license = first(doc.licenseurl);
  const title = first(doc.title);
  if (!license || !isOpenLicense(license) || !title) return null;
  // Sem ano nos metadados, tenta o título (ex.: "Night of the Living Dead (1968) - restored").
  const yearValue = Number(
    first(doc.year) ?? doc.date?.slice(0, 4) ?? title.match(/\b(18[89]\d|19\d{2}|20\d{2})\b/)?.[1],
  );
  const description = first(doc.description);
  return {
    identifier: doc.identifier,
    title: title.trim(),
    year: Number.isInteger(yearValue) && yearValue > 1870 && yearValue < 2100 ? yearValue : null,
    licenseUrl: license,
    description: description
      ? description
          .replace(/<[^>]+>/g, ' ')
          .trim()
          .slice(0, 2000)
      : null,
    runtimeMinutes: parseRuntime(first(doc.runtime)),
    language: first(doc.language) ?? null,
  } satisfies ArchiveItem;
}

/**
 * Busca no acervo de longas-metragens do Internet Archive (coleção `feature_films`) apenas itens com
 * licença declarada. A licença declarada é uma pista: a revisão de direitos é humana (Fase 3).
 */
export class InternetArchiveClient {
  private readonly http: HttpJsonClient;

  constructor(
    private readonly baseUrl: string,
    userAgent: string,
    fetchImpl?: typeof fetch,
  ) {
    this.http = new HttpJsonClient({
      service: 'Internet Archive',
      userAgent,
      minIntervalMs: 1000,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    });
  }

  async searchFeatureFilms(
    page: number,
    rows = 100,
  ): Promise<{ total: number; items: ArchiveItem[] }> {
    const url = new URL(`${this.baseUrl}/advancedsearch.php`);
    url.searchParams.set('q', 'collection:feature_films AND mediatype:movies AND licenseurl:*');
    for (const field of [
      'identifier',
      'title',
      'year',
      'date',
      'licenseurl',
      'description',
      'runtime',
      'language',
    ]) {
      url.searchParams.append('fl[]', field);
    }
    url.searchParams.append('sort[]', 'downloads desc');
    url.searchParams.set('rows', String(rows));
    url.searchParams.set('page', String(page));
    url.searchParams.set('output', 'json');
    const data = await this.http.get<AdvancedSearchResponse>(url);
    return {
      total: data.response.numFound,
      items: data.response.docs.map(mapArchiveDoc).filter((item) => item !== null),
    };
  }

  detailsUrl(identifier: string): string {
    return `${this.baseUrl}/details/${encodeURIComponent(identifier)}`;
  }
}
